import { db } from "@/lib/prisma"
import type { ExportJob, ExportLink, ExportFormat, ExportStatus } from "../types"

interface ExportJobRow {
  id: string
  run_id: string
  project_id: string
  format: string
  status: string
  file_path: string | null
  file_size: number | null
  item_count: number | null
  error_message: string | null
  worker_id: string | null
  is_auto: boolean | null
  created_by: string | null
  created_at: string
  started_at: string | null
  completed_at: string | null
  expires_at: string | null
}

interface ExportLinkRow {
  id: string
  export_id: string
  token: string
  created_by: string | null
  max_downloads: number | null
  download_count: number
  created_at: string
  expires_at: string | null
  revoked_at: string | null
}

function mapJob(row: ExportJobRow & { share_token?: string | null }): ExportJob {
  const base = process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || ""
  return {
    id: row.id,
    runId: row.run_id,
    projectId: row.project_id,
    format: row.format as ExportFormat,
    status: row.status as ExportStatus,
    filePath: row.file_path,
    fileSize: row.file_size ? Number(row.file_size) : null,
    itemCount: row.item_count ? Number(row.item_count) : null,
    errorMessage: row.error_message,
    workerId: row.worker_id,
    isAuto: Boolean(row.is_auto),
    createdBy: row.created_by,
    createdAt: row.created_at,
    startedAt: row.started_at,
    completedAt: row.completed_at,
    expiresAt: row.expires_at,
    shareToken: row.share_token || null,
    shareUrl: row.share_token ? `${base}/share/${row.share_token}` : null,
  }
}

function mapLink(row: any): ExportLink {
  return {
    id: row.id,
    exportJobId: row.export_id || row.export_job_id,
    token: row.token,
    createdBy: row.created_by,
    maxDownloads: row.max_downloads ? Number(row.max_downloads) : null,
    downloadCount: Number(row.download_count),
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    revokedAt: row.revoked_at,
  }
}

// ── Export Queries ──

export async function createExportJob(
  runId: string,
  projectId: string,
  format: ExportFormat,
  createdBy?: string,
  expiresInHours?: number,
  isAuto = false
): Promise<ExportJob> {
  const hours = expiresInHours || 24 * 7 // Default 7 days
  const rows = await db.query<ExportJobRow>(
    `INSERT INTO exports (run_id, project_id, format, status, is_auto, created_by, expires_at)
     VALUES ($1, $2, $3, 'QUEUED', $4, $5, NOW() + INTERVAL '1 hour' * $6)
     RETURNING *`,
    [runId, projectId, format, isAuto, createdBy || null, hours]
  )
  return mapJob(rows[0])
}

export async function getExportJob(id: string): Promise<ExportJob | null> {
  const rows = await db.sql<ExportJobRow & { share_token: string | null }>`
    SELECT e.*, l.token as share_token
    FROM exports e
    LEFT JOIN LATERAL (
      SELECT token FROM export_links
      WHERE export_id = e.id AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > NOW())
      ORDER BY created_at DESC
      LIMIT 1
    ) l ON true
    WHERE e.id = ${id}
  `
  return rows[0] ? mapJob(rows[0]) : null
}

export async function getExportJobsByRun(runId: string): Promise<ExportJob[]> {
  const rows = await db.sql<ExportJobRow & { share_token: string | null }>`
    SELECT e.*, l.token as share_token
    FROM exports e
    LEFT JOIN LATERAL (
      SELECT token FROM export_links
      WHERE export_id = e.id AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > NOW())
      ORDER BY created_at DESC
      LIMIT 1
    ) l ON true
    WHERE e.run_id = ${runId}
    ORDER BY e.created_at DESC
  `
  return rows.map(mapJob)
}

export async function getReadyExportByRunAndFormat(
  runId: string,
  format: ExportFormat
): Promise<ExportJob | null> {
  const rows = await db.sql<ExportJobRow & { share_token: string | null }>`
    SELECT e.*, l.token as share_token
    FROM exports e
    LEFT JOIN LATERAL (
      SELECT token FROM export_links
      WHERE export_id = e.id AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > NOW())
      ORDER BY created_at DESC
      LIMIT 1
    ) l ON true
    WHERE e.run_id = ${runId} AND e.format = ${format} AND e.status = 'READY'
    AND (e.expires_at IS NULL OR e.expires_at > NOW())
    ORDER BY e.created_at DESC LIMIT 1
  `
  return rows[0] ? mapJob(rows[0]) : null
}

export async function getInProgressExportByRunAndFormat(
  runId: string,
  format: ExportFormat
): Promise<ExportJob | null> {
  const rows = await db.sql<ExportJobRow>`
    SELECT * FROM exports
    WHERE run_id = ${runId} AND format = ${format} AND status IN ('QUEUED', 'PROCESSING')
    ORDER BY created_at DESC LIMIT 1
  `
  return rows[0] ? mapJob(rows[0]) : null
}

export async function getActiveExportByRunAndFormat(
  runId: string,
  format: ExportFormat
): Promise<ExportJob | null> {
  const rows = await db.sql<ExportJobRow & { share_token: string | null }>`
    SELECT e.*, l.token as share_token
    FROM exports e
    LEFT JOIN LATERAL (
      SELECT token FROM export_links
      WHERE export_id = e.id AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > NOW())
      ORDER BY created_at DESC
      LIMIT 1
    ) l ON true
    WHERE e.run_id = ${runId} AND e.format = ${format} AND e.status IN ('READY', 'PROCESSING', 'QUEUED')
    AND (e.expires_at IS NULL OR e.expires_at > NOW())
    ORDER BY e.created_at DESC LIMIT 1
  `
  return rows[0] ? mapJob(rows[0]) : null
}

export async function hasAnyExportForRun(runId: string): Promise<boolean> {
  const rows = await db.sql<{ id: string }>`
    SELECT id FROM exports
    WHERE run_id = ${runId}
    LIMIT 1
  `
  return rows.length > 0
}

export async function hasAutoExportForRun(runId: string): Promise<boolean> {
  const rows = await db.sql<{ id: string }>`
    SELECT id FROM exports
    WHERE run_id = ${runId} AND (is_auto = true OR status = 'READY')
    LIMIT 1
  `
  return rows.length > 0
}

export async function updateExportJobStatus(
  id: string,
  status: ExportStatus,
  data: {
    filePath?: string
    fileSize?: number
    itemCount?: number
    errorMessage?: string
    workerId?: string
  } = {}
): Promise<void> {
  const sets: string[] = ["status = $1"]
  const vals: any[] = [status]
  let idx = 2

  if (status === "PROCESSING") {
    sets.push("started_at = NOW()")
  }
  if (status === "READY" || status === "FAILED") {
    sets.push("completed_at = NOW()")
  }
  if (data.filePath !== undefined) { sets.push(`file_path = $${idx++}`); vals.push(data.filePath) }
  if (data.fileSize !== undefined) { sets.push(`file_size = $${idx++}`); vals.push(data.fileSize) }
  if (data.itemCount !== undefined) { sets.push(`item_count = $${idx++}`); vals.push(data.itemCount) }
  if (data.errorMessage !== undefined) { sets.push(`error_message = $${idx++}`); vals.push(data.errorMessage) }
  if (data.workerId !== undefined) { sets.push(`worker_id = $${idx++}`); vals.push(data.workerId) }

  vals.push(id)
  await db.pool.query(`UPDATE exports SET ${sets.join(", ")} WHERE id = $${idx}`, vals)
}

export async function deleteExportJob(id: string): Promise<void> {
  await db.sql`DELETE FROM exports WHERE id = ${id}`
}

// ── Export Link Queries ──

export async function createExportLink(
  exportJobId: string,
  token: string,
  createdBy?: string,
  maxDownloads?: number,
  expiresInHours?: number
): Promise<ExportLink> {
  const rows = expiresInHours
    ? await db.query<any>(
        `INSERT INTO export_links (export_id, token, created_by, max_downloads, expires_at)
         VALUES ($1, $2, $3, $4, NOW() + INTERVAL '1 hour' * $5)
         RETURNING *`,
        [exportJobId, token, createdBy || null, maxDownloads || null, expiresInHours]
      )
    : await db.query<any>(
        `INSERT INTO export_links (export_id, token, created_by, max_downloads, expires_at)
         VALUES ($1, $2, $3, $4, NULL)
         RETURNING *`,
        [exportJobId, token, createdBy || null, maxDownloads || null]
      )
  return mapLink(rows[0])
}

export async function getExportLinkByToken(token: string): Promise<ExportLink | null> {
  const rows = await db.sql<any>`
    SELECT * FROM export_links WHERE token = ${token}
  `
  return rows[0] ? mapLink(rows[0]) : null
}

export async function getExportLinksByJob(exportJobId: string): Promise<ExportLink[]> {
  const rows = await db.sql<any>`
    SELECT * FROM export_links WHERE (export_id = ${exportJobId} OR export_job_id = ${exportJobId}) ORDER BY created_at DESC
  `
  return rows.map(mapLink)
}

export async function getActiveExportLinkByJob(exportJobId: string): Promise<ExportLink | null> {
  const rows = await db.sql<any>`
    SELECT * FROM export_links
    WHERE (export_id = ${exportJobId} OR export_job_id = ${exportJobId})
      AND revoked_at IS NULL
      AND (expires_at IS NULL OR expires_at > NOW())
    ORDER BY created_at DESC
    LIMIT 1
  `
  return rows[0] ? mapLink(rows[0]) : null
}

export async function incrementLinkDownloadCount(id: string): Promise<void> {
  await db.sql`UPDATE export_links SET download_count = download_count + 1 WHERE id = ${id}`
}

export async function revokeExportLink(id: string): Promise<void> {
  await db.sql`UPDATE export_links SET revoked_at = NOW() WHERE id = ${id}`
}

// ── Cleanup ──

export async function markStaleExportsExpired(): Promise<number> {
  const result = await db.pool.query(
    `UPDATE exports SET status = 'EXPIRED' WHERE status IN ('QUEUED', 'PROCESSING') AND created_at < NOW() - INTERVAL '1 hour' RETURNING id`
  )
  return result.rowCount || 0
}

export async function deleteExpiredExports(): Promise<{ deleted: number; files: string[] }> {
  const rows = await db.pool.query(
    `DELETE FROM exports WHERE status = 'EXPIRED' OR (expires_at IS NOT NULL AND expires_at < NOW()) RETURNING file_path`
  )
  return {
    deleted: rows.rowCount || 0,
    files: rows.rows.map((r: any) => r.file_path).filter(Boolean),
  }
}
