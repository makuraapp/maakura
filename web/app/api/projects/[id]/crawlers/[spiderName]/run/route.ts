import { NextRequest, NextResponse } from "next/server"
import { createRunAction } from "@/features/runs/actions/run-actions"
import { requireApiPermission } from "@/lib/api-auth"
import { Permissions } from "@/lib/rbac"

interface RouteParams {
  params: Promise<{ id: string; spiderName: string }>
}

export async function POST(req: NextRequest, { params }: RouteParams) {
  try {
    const { id: projectId, spiderName } = await params
    const { error } = await requireApiPermission(Permissions.RUN_CREATE, projectId)
    if (error) return error
    let body: any = {}
    try {
      body = await req.json()
    } catch {}

    const res = await createRunAction({
      projectId,
      spiderName,
      deploymentId: body.deploymentId || undefined,
      storageId: body.storageId || undefined,
      spiderArgs: body.spiderArgs || {},
      cpuLimit: body.cpuLimit,
      memoryLimit: body.memoryLimit,
      timeoutSeconds: body.timeoutSeconds,
      proxyUrl: body.proxyUrl,
      outputFormat: body.outputFormat,
      triggerType: body.triggerType || "API",
    })

    if (!res.success) {
      return NextResponse.json(
        { error: (res as any).error || "Failed to trigger spider run" },
        { status: 400 }
      )
    }

    return NextResponse.json({ success: true, runId: res.runId, run: res.data }, { status: 201 })
  } catch (error: any) {
    console.error("Error in crawler run route:", error)
    return NextResponse.json(
      { error: error.message || "Internal server error" },
      { status: 500 }
    )
  }
}
