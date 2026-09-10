import { NextRequest } from "next/server";
import { getDeploymentById } from "@/features/deployments/queries/get-deployments";
import { requireApiPermission } from "@/lib/api-auth";
import { Permissions } from "@/lib/rbac";
import { db } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(
	req: NextRequest,
	{ params }: { params: Promise<{ id: string }> },
) {
	const { id } = await params;

	const { error: authError } = await requireApiPermission(Permissions.DEPLOYMENT_VIEW);
	if (authError) return authError;

	const [deploymentCheck] = await db.sql<{ project_id: string }>`SELECT project_id FROM deployments WHERE id = ${id}::uuid`;
	if (!deploymentCheck?.project_id) return new Response(JSON.stringify({ error: "Deployment not found" }), { status: 404 });

	const { error: projError } = await requireApiPermission(Permissions.DEPLOYMENT_VIEW, deploymentCheck.project_id);
	if (projError) return projError;

	const encoder = new TextEncoder();

	let closed = false;
	let pollTimeout: NodeJS.Timeout | null = null;
	let pingInterval: NodeJS.Timeout | null = null;

	const cleanup = () => {
		if (closed) return;

		closed = true;

		if (pollTimeout) {
			clearTimeout(pollTimeout);
			pollTimeout = null;
		}

		if (pingInterval) {
			clearInterval(pingInterval);
			pingInterval = null;
		}
	};

	const stream = new ReadableStream({
		async start(controller) {
			const enqueue = (data: string) => {
				if (closed) return;

				try {
					controller.enqueue(encoder.encode(data));
				} catch {
					cleanup();
				}
			};

			const close = () => {
				if (closed) return;

				cleanup();

				try {
					controller.close();
				} catch {
					// Already closed
				}
			};

			const sendEvent = (event: string, data: unknown) => {
				enqueue(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
			};

			const sendLogs = async (): Promise<boolean> => {
				if (closed) return false;

				try {
					const deployment = await getDeploymentById(id);

					if (closed) return false;

					if (!deployment) {
						sendEvent("error", {
							message: "Deployment not found",
						});

						close();
						return false;
					}

					sendEvent("logs", deployment.buildLogs ?? "");

					if (["READY", "FAILED", "VALIDATION_FAILED", "CANCELLED"].includes(deployment.status)) {
						sendEvent("complete", {
							status: deployment.status,
						});

						close();
						return false;
					}

					return true;
				} catch (error) {
					console.error(`[SSE] Failed to fetch deployment ${id}:`, error);

					if (!closed) {
						sendEvent("error", {
							message: "Failed to fetch deployment logs",
						});
					}

					close();
					return false;
				}
			};

			const poll = async () => {
				if (closed) return;

				const shouldContinue = await sendLogs();

				if (shouldContinue && !closed) {
					pollTimeout = setTimeout(poll, 1500);
				}
			};

			req.signal.addEventListener("abort", cleanup);

			// Initial request
			await poll();

			// Keep Cloudflare/proxies aware that the connection is alive.
			pingInterval = setInterval(() => {
				if (closed) {
					cleanup();
					return;
				}

				enqueue(": ping\n\n");
			}, 15000);
		},

		cancel() {
			cleanup();
		},
	});

	return new Response(stream, {
		headers: {
			"Content-Type": "text/event-stream; charset=utf-8",
			"Cache-Control": "no-cache, no-transform",
			Connection: "keep-alive",
			"X-Accel-Buffering": "no",
		},
	});
}
