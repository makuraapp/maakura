import { NextRequest, NextResponse } from "next/server"
import { requireApiPermission } from "@/lib/api-auth"
import { Permissions } from "@/lib/rbac"
import { db } from "@/lib/prisma"
import {
  createExportJob,
  getExportJobsByRun,
  getReadyExportByRunAndFormat,
  getInProgressExportByRunAndFormat,
  updateExportJobStatus,
  getExportJob,
} from "@/features/exports/queries/exports"
import { processExport } from "@/features/exports/service"
import type { ExportFormat } from "@/features/exports/types"

interface RouteParams {
  params: Promise<{ id: string }>
}

export async function GET(req: NextRequest, { params }: RouteParams) {
  try {
    const { id: runId } = await params
    const { error: authError } = await requireApiPermission(Permissions.EXPORT_VIEW)
    if (authError) return authError

    const [run] = await db.sql<{ project_id: string }>`SELECT project_id FROM crawl_runs WHERE id = ${runId}::uuid`
    if (!run?.project_id) return NextResponse.json({ error: { code: "NOT_FOUND", message: "Run not found" } }, { status: 404 })

    const { error: projError } = await requireApiPermission(Permissions.EXPORT_VIEW, run.project_id)
    if (projError) return projError

    const exports = await getExportJobsByRun(runId)
    return NextResponse.json({ data: exports })
  } catch (error: any) {
    return NextResponse.json({ error: { code: "SERVER_ERROR", message: error.message } }, { status: 500 })
  }
}

export async function POST(req: NextRequest, { params }: RouteParams) {
  try {
    const { id: runId } = await params
    const { error: authError } = await requireApiPermission(Permissions.EXPORT_CREATE)
    if (authError) return authError

    const [run] = await db.sql<{ project_id: string; status: string }>`
      SELECT project_id, status FROM crawl_runs WHERE id = ${runId}::uuid
    `
    if (!run?.project_id) return NextResponse.json({ error: { code: "NOT_FOUND", message: "Run not found" } }, { status: 404 })

    const { error: projError } = await requireApiPermission(Permissions.EXPORT_CREATE, run.project_id)
    if (projError) return projError

    const body = await req.json()
    const format = body.format as ExportFormat
    if (!["csv", "json", "jsonl"].includes(format)) {
      return NextResponse.json({ error: { code: "VALIDATION_ERROR", message: "Invalid format" } }, { status: 400 })
    }

    const inProgress = await getInProgressExportByRunAndFormat(runId, format)
    if (inProgress) return NextResponse.json({ data: inProgress })

    const session = await (await import("@/auth")).auth()
    const job = await createExportJob(runId, run.project_id, format, session?.user?.id)

    try {
      await updateExportJobStatus(job.id, "PROCESSING", { workerId: "inline" })
      const result = await processExport(job.id, runId, format)
      await updateExportJobStatus(job.id, "READY", {
        filePath: result.filePath,
        fileSize: result.fileSize,
        itemCount: result.itemCount,
      })

      const { generateExportToken } = await import("@/features/exports/tokens")
      const { createExportLink } = await import("@/features/exports/queries/exports")
      const token = generateExportToken()
      await createExportLink(job.id, token, session?.user?.id)
    } catch (error: any) {
      await updateExportJobStatus(job.id, "FAILED", { errorMessage: error.message })
      return NextResponse.json({ error: { code: "EXPORT_FAILED", message: error.message } }, { status: 500 })
    }

    const updated = await getExportJob(job.id)
    return NextResponse.json({ data: updated }, { status: 201 })
  } catch (error: any) {
    return NextResponse.json({ error: { code: "SERVER_ERROR", message: error.message } }, { status: 500 })
  }
}
