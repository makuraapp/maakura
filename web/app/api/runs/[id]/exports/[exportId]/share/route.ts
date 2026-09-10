import { NextRequest, NextResponse } from "next/server"
import { requireApiPermission } from "@/lib/api-auth"
import { Permissions } from "@/lib/rbac"
import { db } from "@/lib/prisma"
import { getExportJob, createExportLink, getExportLinksByJob } from "@/features/exports/queries/exports"
import { generateExportToken } from "@/features/exports/tokens"

interface RouteParams {
  params: Promise<{ id: string; exportId: string }>
}

export async function POST(req: NextRequest, { params }: RouteParams) {
  try {
    const { id: runId, exportId } = await params
    const { error: authError } = await requireApiPermission(Permissions.EXPORT_SHARE)
    if (authError) return authError

    const [run] = await db.sql<{ project_id: string }>`SELECT project_id FROM crawl_runs WHERE id = ${runId}::uuid`
    if (!run?.project_id) return NextResponse.json({ error: { code: "NOT_FOUND", message: "Run not found" } }, { status: 404 })

    const { error: projError } = await requireApiPermission(Permissions.EXPORT_SHARE, run.project_id)
    if (projError) return projError

    const job = await getExportJob(exportId)
    if (!job || job.runId !== runId) {
      return NextResponse.json({ error: { code: "NOT_FOUND", message: "Export not found" } }, { status: 404 })
    }

    if (job.status !== "READY") {
      return NextResponse.json({ error: { code: "NOT_READY", message: "Export is not ready" } }, { status: 400 })
    }

    const body = await req.json().catch(() => ({}))
    const session = await (await import("@/auth")).auth()
    const token = generateExportToken()
    const link = await createExportLink(
      exportId,
      token,
      session?.user?.id,
      body.maxDownloads,
      body.expiresInHours
    )

    return NextResponse.json({ data: link }, { status: 201 })
  } catch (error: any) {
    return NextResponse.json({ error: { code: "SERVER_ERROR", message: error.message } }, { status: 500 })
  }
}

export async function GET(req: NextRequest, { params }: RouteParams) {
  try {
    const { exportId } = await params
    const { error: authError } = await requireApiPermission(Permissions.EXPORT_VIEW)
    if (authError) return authError

    const links = await getExportLinksByJob(exportId)
    return NextResponse.json({ data: links })
  } catch (error: any) {
    return NextResponse.json({ error: { code: "SERVER_ERROR", message: error.message } }, { status: 500 })
  }
}
