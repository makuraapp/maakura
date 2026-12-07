import { NextRequest, NextResponse } from "next/server"
import { getRuns } from "@/features/runs/queries/get-runs"
import { runSpiderSchema } from "@/features/runs/schemas/run-schema"
import { db } from "@/lib/prisma"
import { requireApiPermission } from "@/lib/api-auth"
import { Permissions } from "@/lib/rbac"
import { resolveProxyConfigForRun } from "@/features/proxies/queries/get-proxies"

export async function GET(req: NextRequest) {
  try {
    const projectId = req.nextUrl.searchParams.get("projectId") || undefined
    const { error } = await requireApiPermission(Permissions.RUN_VIEW, projectId)
    if (error) return error

    const { searchParams } = new URL(req.url)
    const deploymentId = searchParams.get("deploymentId") || undefined
    const status = searchParams.get("status") || undefined
    const spiderName = searchParams.get("spiderName") || undefined
    const limit = parseInt(searchParams.get("limit") || "50", 10)
    const offset = parseInt(searchParams.get("offset") || "0", 10)

    const result = await getRuns({
      projectId,
      deploymentId,
      status,
      spiderName,
      limit,
      offset,
    })

    return NextResponse.json({ data: result.runs, total: result.total })
  } catch (error: any) {
    return NextResponse.json(
      { error: { code: "SERVER_ERROR", message: error.message } },
      { status: 500 }
    )
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const validated = runSpiderSchema.parse(body)

    const { error } = await requireApiPermission(Permissions.RUN_CREATE, validated.projectId)
    if (error) return error

    const resourceLimits: Record<string, any> = {}
    if (validated.cpuLimit) resourceLimits.cpu = validated.cpuLimit
    if (validated.memoryLimit) resourceLimits.memory = validated.memoryLimit

    const { proxyProfileId, proxyConfig } = await resolveProxyConfigForRun({
      proxyProfileId: validated.proxyProfileId,
      proxyUrl: validated.proxyUrl,
      proxyUrls: validated.proxyUrls,
      rotationStrategy: validated.proxyRotationStrategy,
    })

    const id = crypto.randomUUID()
    const inserted = await db.sql<{
      id: string
      project_id: string
      deployment_id: string
      spider_name: string
      status: string
      created_at: string
    }>`
      INSERT INTO crawl_runs (
        id,
        project_id,
        deployment_id,
        trigger_type,
        provider,
        spider_name,
        status,
        retry_count,
        max_retries,
        resource_limits,
        proxy_profile_id,
        proxy_config,
        spider_args,
        timeout_seconds,
        item_count,
        created_at,
        updated_at
      )
      VALUES (
        ${id}::uuid,
        ${validated.projectId}::uuid,
        ${validated.deploymentId}::uuid,
        'API',
        'docker',
        ${validated.spiderName},
        'QUEUED',
        0,
        3,
        ${JSON.stringify(resourceLimits)}::jsonb,
        ${proxyProfileId}::uuid,
        ${proxyConfig ? JSON.stringify(proxyConfig) : null}::jsonb,
        ${JSON.stringify(validated.spiderArgs)}::jsonb,
        ${validated.timeoutSeconds ?? null},
        0,
        NOW(),
        NOW()
      )
      RETURNING id, project_id, deployment_id, spider_name, status, created_at
    `

    return NextResponse.json({ data: inserted[0] }, { status: 201 })
  } catch (error: any) {
    return NextResponse.json(
      { error: { code: "VALIDATION_ERROR", message: error.message } },
      { status: 400 }
    )
  }
}
