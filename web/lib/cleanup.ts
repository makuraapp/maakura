import { db } from "@/lib/prisma"
import { SettingsService } from "@/lib/settings"
import { markStaleExportsExpired, deleteExpiredExports } from "@/features/exports/queries/exports"
import { cleanupExportFile } from "@/features/exports/service"
import { DockerImageService } from "@/lib/services/docker-image-service"

export interface CleanupResult {
  logsDeleted: number
  itemsDeleted: number
  requestsDeleted: number
  runsDeleted: number
  exportsDeleted: number
  imagesPruned?: boolean
}

/**
 * Delete logs, items, and network requests for runs older than configured retention periods.
 * Honors both per-spider retention overrides and global settings.
 * Returns counts of deleted rows. Called by the cleanup API endpoint and
 * can also be triggered manually from the settings UI.
 */
export async function runCleanup(): Promise<CleanupResult> {
  const [logRetention, itemRetention] = await Promise.all([
    SettingsService.getLogRetentionDays(),
    SettingsService.getItemRetentionDays(),
  ])

  const result: CleanupResult = {
    logsDeleted: 0,
    itemsDeleted: 0,
    requestsDeleted: 0,
    runsDeleted: 0,
    exportsDeleted: 0,
  }

  // 1. Process per-spider retention overrides
  try {
    const customSpiders = await db.sql<{
      project_id: string
      spider_name: string
      retention_days: number
    }>`
      SELECT
        project_id,
        spider_name,
        (telemetry_config->>'retentionDays')::int as retention_days
      FROM crawlers
      WHERE telemetry_config->>'retentionDays' IS NOT NULL
        AND (telemetry_config->>'retentionDays')::int > 0
    `

    for (const spider of customSpiders) {
      const days = spider.retention_days
      // Purge requests for this spider older than its retention policy
      const spiderReqRows = await db.sql<{ deleted: number }>`
        WITH spider_old_runs AS (
          SELECT id FROM crawl_runs
          WHERE project_id = ${spider.project_id}::uuid
            AND spider_name = ${spider.spider_name}
            AND finished_at IS NOT NULL
            AND finished_at < NOW() - (${days} || ' days')::interval
        )
        DELETE FROM crawl_requests
        WHERE run_id IN (SELECT id FROM spider_old_runs)
        RETURNING 1
      `
      result.requestsDeleted += spiderReqRows.length

      // Purge logs for this spider older than its retention policy
      const spiderLogRows = await db.sql<{ deleted: number }>`
        WITH spider_old_runs AS (
          SELECT id FROM crawl_runs
          WHERE project_id = ${spider.project_id}::uuid
            AND spider_name = ${spider.spider_name}
            AND finished_at IS NOT NULL
            AND finished_at < NOW() - (${days} || ' days')::interval
        )
        DELETE FROM crawl_logs
        WHERE run_id IN (SELECT id FROM spider_old_runs)
        RETURNING 1
      `
      result.logsDeleted += spiderLogRows.length
    }
  } catch (err) {
    console.warn("[Cleanup] Spider-specific retention error:", err)
  }

  // 2. Clean up logs globally
  if (logRetention > 0) {
    const logRows = await db.sql<{ deleted: number }>`
      WITH old_runs AS (
        SELECT id FROM crawl_runs
        WHERE finished_at IS NOT NULL
          AND finished_at < NOW() - (${logRetention} || ' days')::interval
      )
      DELETE FROM crawl_logs
      WHERE run_id IN (SELECT id FROM old_runs)
      RETURNING 1
    `
    result.logsDeleted += logRows.length
  }

  // 3. Clean up network telemetry requests globally
  if (logRetention > 0) {
    const reqRows = await db.sql<{ deleted: number }>`
      WITH old_runs AS (
        SELECT id FROM crawl_runs
        WHERE finished_at IS NOT NULL
          AND finished_at < NOW() - (${logRetention} || ' days')::interval
      )
      DELETE FROM crawl_requests
      WHERE run_id IN (SELECT id FROM old_runs)
      RETURNING 1
    `
    result.requestsDeleted += reqRows.length
  }

  // 4. Clean up items
  if (itemRetention > 0) {
    const itemRows = await db.sql<{ deleted: number }>`
      WITH old_runs AS (
        SELECT id FROM crawl_runs
        WHERE finished_at IS NOT NULL
          AND finished_at < NOW() - (${itemRetention} || ' days')::interval
      )
      DELETE FROM crawl_items
      WHERE run_id IN (SELECT id FROM old_runs)
      RETURNING 1
    `
    result.itemsDeleted = itemRows.length
  }

  // Clean up exports
  await markStaleExportsExpired()
  const expiredExports = await deleteExpiredExports()
  result.exportsDeleted = expiredExports.deleted
  for (const filePath of expiredExports.files) {
    cleanupExportFile(filePath)
  }

  // Prune untagged/dangling Docker images
  try {
    const pruneRes = await DockerImageService.pruneDanglingImages()
    result.imagesPruned = pruneRes.success
  } catch {
    result.imagesPruned = false
  }

  return result
}

/**
 * Check if a run's logs/items have been purged based on retention settings.
 */
export async function checkRunDataRetention(
  runId: string
): Promise<{ logsPurged: boolean; itemsPurged: boolean }> {
  const runRows = await db.sql<{ finished_at: string | null }>`
    SELECT finished_at FROM crawl_runs WHERE id = ${runId}::uuid LIMIT 1
  `
  if (runRows.length === 0) return { logsPurged: true, itemsPurged: true }

  const finishedAt = runRows[0]?.finished_at
  if (!finishedAt) return { logsPurged: false, itemsPurged: false }

  const [logRetention, itemRetention] = await Promise.all([
    SettingsService.getLogRetentionDays(),
    SettingsService.getItemRetentionDays(),
  ])

  const finished = new Date(finishedAt).getTime()
  const now = Date.now()

  const logsPurged = logRetention > 0 && (now - finished) > logRetention * 86400000
  const itemsPurged = itemRetention > 0 && (now - finished) > itemRetention * 86400000

  return { logsPurged, itemsPurged }
}
