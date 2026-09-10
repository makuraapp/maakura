import { NextResponse } from "next/server"
import { createReadStream, existsSync, statSync } from "fs"
import { db } from "@/lib/prisma"
import { getExportJob, getExportLinkByToken, incrementLinkDownloadCount } from "./queries/exports"
import { EXPORT_FORMATS } from "./types"

export async function serveSharedExport(token: string): Promise<Response> {
  try {
    const link = await getExportLinkByToken(token)
    if (!link) {
      return NextResponse.json({ error: { code: "INVALID_TOKEN", message: "Invalid or expired link" } }, { status: 404 })
    }

    if (link.revokedAt) {
      return NextResponse.json({ error: { code: "REVOKED", message: "This link has been revoked" } }, { status: 410 })
    }

    if (link.expiresAt && new Date(link.expiresAt) < new Date()) {
      return NextResponse.json({ error: { code: "EXPIRED", message: "This link has expired" } }, { status: 410 })
    }

    if (link.maxDownloads && link.downloadCount >= link.maxDownloads) {
      return NextResponse.json({ error: { code: "LIMIT_REACHED", message: "Download limit reached" } }, { status: 410 })
    }

    const job = await getExportJob(link.exportJobId)
    if (!job || job.status !== "READY") {
      return NextResponse.json({ error: { code: "NOT_READY", message: "Export not available" } }, { status: 404 })
    }

    if (job.expiresAt && new Date(job.expiresAt) < new Date()) {
      return NextResponse.json({ error: { code: "EXPIRED", message: "Export has expired" } }, { status: 410 })
    }

    if (!job.filePath || !existsSync(job.filePath)) {
      return NextResponse.json({ error: { code: "FILE_MISSING", message: "Export file not found" } }, { status: 404 })
    }

    const formatInfo = EXPORT_FORMATS.find((f) => f.value === job.format)
    const [run] = await db.sql<{ spider_name: string }>`
      SELECT spider_name FROM crawl_runs WHERE id = ${job.runId}
    `
    const spiderName = run?.spider_name || "export"
    const filename = `${spiderName}-run-${job.runId.slice(0, 8)}.${formatInfo?.ext || job.format}`

    await incrementLinkDownloadCount(link.id)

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
