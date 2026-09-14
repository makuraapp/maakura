import { db } from "@/lib/prisma"
import { SettingsService } from "@/lib/settings"
import { markStaleExportsExpired, deleteExpiredExports } from "@/features/exports/queries/exports"
import { cleanupExportFile } from "@/features/exports/service"
import { DockerImageService } from "@/lib/services/docker-image-service"

export interface CleanupResult {
  logsDeleted: number
  itemsDeleted: number
  runsDeleted: number
  exportsDeleted: number
  imagesPruned?: boolean
}

/**
 * Delete logs and items for runs older than the configured retention period.
 * Returns counts of deleted rows. Called by the cleanup API endpoint and
 * can also be triggered manually from the settings UI.
 */
export async function runCleanup(): Promise<CleanupResult> {
  const [logRetention, itemRetention] = await Promise.all([
    SettingsService.getLogRetentionDays(),
    SettingsService.getItemRetentionDays(),
  ])

  const result: CleanupResult = { logsDeleted: 0, itemsDeleted: 0, runsDeleted: 0, exportsDeleted: 0 }

  // Clean up logs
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
    result.logsDeleted = logRows.length
  }

  // Clean up items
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
