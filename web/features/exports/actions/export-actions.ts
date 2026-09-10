"use server"

import { Permissions } from "@/lib/rbac"
import { requireActionPermission } from "@/lib/action-auth"
import { db } from "@/lib/prisma"
import {
  createExportJob,
  getExportJob,
  getExportJobsByRun,
  getReadyExportByRunAndFormat,
  getActiveExportByRunAndFormat,
  getInProgressExportByRunAndFormat,
  hasAnyExportForRun,
  hasAutoExportForRun,
  updateExportJobStatus,
  createExportLink,
  getActiveExportLinkByJob,
  getExportLinksByJob,
  revokeExportLink,
} from "../queries/exports"
import { processExport } from "../service"
import { generateExportToken } from "../tokens"
import type { ExportFormat } from "../types"

export async function createExportAction(runId: string, format: ExportFormat) {
  const auth = await requireActionPermission(Permissions.EXPORT_CREATE)
  if (auth.error) return { success: false, error: auth.error }

  const runRows = await db.sql<{ id: string; project_id: string; status: string }>`
    SELECT id, project_id, status FROM crawl_runs WHERE id = ${runId}
  `
  if (!runRows[0]) return { success: false, error: "Run not found" }

  const run = runRows[0]
  const { error: projError } = await requireActionPermission(Permissions.EXPORT_CREATE, run.project_id)
  if (projError) return { success: false, error: projError }

  // Check if an export is currently in progress for this run and format
  const inProgress = await getInProgressExportByRunAndFormat(runId, format)
  if (inProgress) {
    return { success: true, data: inProgress }
  }

  const job = await createExportJob(runId, run.project_id, format, auth.session?.user?.id)

  try {
    await updateExportJobStatus(job.id, "PROCESSING", { workerId: "inline" })
    const result = await processExport(job.id, runId, format)
    await updateExportJobStatus(job.id, "READY", {
      filePath: result.filePath,
      fileSize: result.fileSize,
      itemCount: result.itemCount,
    })

    // Automatically create a public share link token so it is immediately shareable
    const token = generateExportToken()
    await createExportLink(job.id, token, auth.session?.user?.id)

    const updated = await getExportJob(job.id)

    // Auto-create a public share link
    const token = generateExportToken()
    const shareLink = await createExportLink(updated!.id, token, auth.session?.user?.id)

    return { success: true, data: updated, shareLink }
  } catch (error: any) {
    await updateExportJobStatus(job.id, "FAILED", { errorMessage: error.message })
    return { success: false, error: "Export failed: " + error.message }
  }
}

export async function autoExportRunAction(runId: string, format?: ExportFormat) {
  const auth = await requireActionPermission(Permissions.EXPORT_CREATE)
  if (auth.error) return { success: false, error: auth.error }

  const runRows = await db.sql<{ id: string; project_id: string; spider_name: string; status: string }>`
    SELECT id, project_id, spider_name, status FROM crawl_runs WHERE id = ${runId}
  `
  if (!runRows[0]) return { success: false, error: "Run not found" }

  const run = runRows[0]
  const { error: projError } = await requireActionPermission(Permissions.EXPORT_CREATE, run.project_id)
  if (projError) return { success: false, error: projError }

  if (run.status !== "SUCCEEDED" && run.status !== "FAILED") {
    return { success: false, error: "Only completed runs can be exported" }
  }

  // Idempotency: skip if already exported or queued/processing
  const alreadyExists = await hasAutoExportForRun(runId)
  if (alreadyExists) {
    return { success: true, skipped: true }
  }

  // Determine export format from spider settings if not explicitly provided
  let exportFormat = format
  if (!exportFormat) {
    const crawlerRows = await db.sql<{ default_export_format: string }>`
      SELECT default_export_format FROM crawlers
      WHERE project_id = ${run.project_id}::uuid AND spider_name = ${run.spider_name}
      LIMIT 1
    `
    const fmt = crawlerRows[0]?.default_export_format?.toLowerCase()
    exportFormat = (fmt === "csv" || fmt === "jsonl" ? fmt : "json") as ExportFormat
  }

  const job = await createExportJob(runId, run.project_id, exportFormat, auth.session?.user?.id, undefined, true)

  try {
    await updateExportJobStatus(job.id, "PROCESSING", { workerId: "inline" })
    const result = await processExport(job.id, runId, exportFormat)
    await updateExportJobStatus(job.id, "READY", {
      filePath: result.filePath,
      fileSize: result.fileSize,
      itemCount: result.itemCount,
    })

    // Automatically create a public share link token
    const token = generateExportToken()
    await createExportLink(job.id, token, auth.session?.user?.id)

    const updated = await getExportJob(job.id)

    // Auto-create a public share link
    const token = generateExportToken()
    const shareLink = await createExportLink(updated!.id, token, auth.session?.user?.id)

    return { success: true, data: updated, shareLink, created: true }
  } catch (error: any) {
    await updateExportJobStatus(job.id, "FAILED", { errorMessage: error.message })
    return { success: false, error: "Export failed: " + error.message }
  }
}

export async function getExportsAction(runId: string) {
  const auth = await requireActionPermission(Permissions.EXPORT_VIEW)
  if (auth.error) return { success: false, error: auth.error }

  const exports = await getExportJobsByRun(runId)
  return { success: true, data: exports }
}

export async function createShareLinkAction(exportJobId: string, maxDownloads?: number, expiresInHours?: number) {
  const auth = await requireActionPermission(Permissions.EXPORT_SHARE)
  if (auth.error) return { success: false, error: auth.error }

  const job = await getExportJob(exportJobId)
  if (!job) return { success: false, error: "Export not found" }
  if (job.status !== "READY") return { success: false, error: "Export is not ready" }

  const { error: projError } = await requireActionPermission(Permissions.EXPORT_SHARE, job.projectId)
  if (projError) return { success: false, error: projError }

  // Reuse existing active link if available without custom restrictions
  if (!maxDownloads && !expiresInHours) {
    const existing = await getActiveExportLinkByJob(exportJobId)
    if (existing) return { success: true, data: existing }
  }

  const token = generateExportToken()
  const link = await createExportLink(
    exportJobId,
    token,
    auth.session?.user?.id,
    maxDownloads,
    expiresInHours
  )

  return { success: true, data: link }
}

export async function getShareLinksAction(exportJobId: string) {
  const auth = await requireActionPermission(Permissions.EXPORT_VIEW)
  if (auth.error) return { success: false, error: auth.error }

  const links = await getExportLinksByJob(exportJobId)
  return { success: true, data: links }
}

export async function revokeShareLinkAction(linkId: string) {
  const auth = await requireActionPermission(Permissions.EXPORT_SHARE)
  if (auth.error) return { success: false, error: auth.error }

  await revokeExportLink(linkId)
  return { success: true }
}
