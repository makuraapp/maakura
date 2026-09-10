import { NextRequest, NextResponse } from "next/server"
import { createReadStream, existsSync, statSync } from "fs"
import { requireApiPermission } from "@/lib/api-auth"
import { Permissions } from "@/lib/rbac"
import { db } from "@/lib/prisma"
import { getExportJob } from "@/features/exports/queries/exports"
import { EXPORT_FORMATS } from "@/features/exports/types"

interface RouteParams {
  params: Promise<{ id: string; exportId: string }>
}

export async function GET(req: NextRequest, { params }: RouteParams) {
  try {
    const { id: runId, exportId } = await params
    const { error: authError } = await requireApiPermission(Permissions.EXPORT_DOWNLOAD)
    if (authError) return authError

    const [run] = await db.sql<{ project_id: string; spider_name: string }>`
      SELECT project_id, spider_name FROM crawl_runs WHERE id = ${runId}::uuid
    `
    if (!run?.project_id) return NextResponse.json({ error: { code: "NOT_FOUND", message: "Run not found" } }, { status: 404 })

    const { error: projError } = await requireApiPermission(Permissions.EXPORT_DOWNLOAD, run.project_id)
    if (projError) return projError

    const job = await getExportJob(exportId)
    if (!job || job.runId !== runId) {
      return NextResponse.json({ error: { code: "NOT_FOUND", message: "Export not found" } }, { status: 404 })
    }

    if (job.status !== "READY") {
      return NextResponse.json({ error: { code: "NOT_READY", message: "Export is not ready" } }, { status: 400 })
    }

    if (job.expiresAt && new Date(job.expiresAt) < new Date()) {
      return NextResponse.json({ error: { code: "EXPIRED", message: "Export has expired" } }, { status: 410 })
    }

    if (!job.filePath || !existsSync(job.filePath)) {
      return NextResponse.json({ error: { code: "NOT_FOUND", message: "Export file not found" } }, { status: 404 })
    }

    const formatInfo = EXPORT_FORMATS.find((f) => f.value === job.format)
    const filename = `${run.spider_name}-run-${runId.slice(0, 8)}.${formatInfo?.ext || job.format}`
    const stats = statSync(job.filePath)
    const stream = createReadStream(job.filePath)

    const webStream = new ReadableStream({
      start(controller) {
        stream.on("data", (chunk) => {
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
          controller.enqueue(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength))
        })
        stream.on("end", () => controller.close())
        stream.on("error", (err) => controller.error(err))
      },
    })

    return new Response(webStream, {
      headers: {
        "Content-Type": formatInfo?.mime || "application/octet-stream",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Content-Length": String(stats.size),
      },
    })
  } catch (error: any) {
    return NextResponse.json({ error: { code: "SERVER_ERROR", message: error.message } }, { status: 500 })
  }
}
