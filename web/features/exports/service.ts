import { db } from "@/lib/prisma"
import { createExporter, type Exporter } from "./exporters"
import { EXPORT_BATCH_SIZE } from "./types"
import type { ExportFormat } from "./types"

const EXPORT_DIR = process.env.EXPORT_DIR || `${process.cwd()}/data/exports`

export function getExportPath(runId: string, exportId: string, format: ExportFormat): string {
  const ext = format === "jsonl" ? "jsonl" : format
  return `${EXPORT_DIR}/${runId}/${exportId}.${ext}`
}

export interface ExportResult {
  filePath: string
  fileSize: number
  itemCount: number
}

export async function processExport(
  exportId: string,
  runId: string,
  format: ExportFormat
): Promise<ExportResult> {
  const filePath = getExportPath(runId, exportId, format)
  const exporter: Exporter = createExporter(format, filePath)

  try {
    await exporter.initialize()

    // Stream items using cursor-based pagination (no OFFSET)
    let lastId = 0
    let totalItems = 0

    while (true) {
      const rows = await db.sql<{ id: number; item: any }>`
        SELECT id, item FROM crawl_items
        WHERE run_id = ${runId} AND id > ${lastId}
        ORDER BY id ASC
        LIMIT ${EXPORT_BATCH_SIZE}
      `

      if (rows.length === 0) break

      const items = rows.map((r) => {
        const item = typeof r.item === "string" ? JSON.parse(r.item) : r.item
        return item || {}
      })

      await exporter.writeBatch(items)
      totalItems += items.length
      lastId = Number(rows[rows.length - 1].id)

      if (rows.length < EXPORT_BATCH_SIZE) break
    }

    return await exporter.finalize()
  } catch (error) {
    await exporter.abort()
    throw error
  }
}

export function cleanupExportFile(filePath: string): void {
  try {
    const fs = require("fs")
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath)
    }
    const dir = filePath.substring(0, filePath.lastIndexOf("/"))
    if (dir && fs.existsSync(dir) && fs.readdirSync(dir).length === 0) {
      fs.rmdirSync(dir)
    }
  } catch {}
}
