import { db } from "@/lib/prisma"
import type { CrawlItem, CrawlLog, CrawlRequest, CrawlRun, CrawlStat, CreateRunInput, RunFilters } from "../types"
import type { RunStatus } from "@/lib/status"
import { ZyteScrapyCloudClient } from "@/lib/zyte/client"
import { notifyRunEvent } from "@/lib/notifications/dispatcher"
import type { NotificationEvent } from "@/lib/notifications/types"

const zyteSyncTimestamps = new Map<string, number>()

export interface RunsSummary {
  totalCrawls: number
  activeRunsCount: number
  succeededCount: number
  failedCount: number
  totalItems: number
}

export async function getRunsSummary(): Promise<RunsSummary> {
  try {
    const rows = await db.sql<{
      total_crawls: string | number
      active_runs: string | number
      succeeded_runs: string | number
      failed_runs: string | number
      total_items: string | number
    }>`
      SELECT
        COUNT(*) as total_crawls,
        COUNT(*) FILTER (WHERE status IN ('QUEUED', 'STARTING', 'RUNNING')) as active_runs,
        COUNT(*) FILTER (WHERE status = 'SUCCEEDED') as succeeded_runs,
        COUNT(*) FILTER (WHERE status IN ('FAILED', 'TIMEOUT', 'LOST', 'STARTUP_FAILED')) as failed_runs,
        CASE
          WHEN COALESCE(SUM(item_count), 0) > 0 THEN SUM(item_count)
          ELSE (SELECT COUNT(*) FROM crawl_items)
        END as total_items
      FROM crawl_runs
    `
    const row = rows[0]
    return {
      totalCrawls: Number(row?.total_crawls || 0),
      activeRunsCount: Number(row?.active_runs || 0),
      succeededCount: Number(row?.succeeded_runs || 0),
      failedCount: Number(row?.failed_runs || 0),
      totalItems: Number(row?.total_items || 0),
    }
  } catch (error) {
    console.error("Error in getRunsSummary:", error)
    return { totalCrawls: 0, activeRunsCount: 0, succeededCount: 0, failedCount: 0, totalItems: 0 }
  }
}

/**
 * Sync Zyte Scrapy Cloud run statuses into the local database.
 * Called by cron job and optionally when viewing runs for a Zyte project.
 */
export async function syncZyteRunsForProject(projectId: string): Promise<{ synced: number; notifications: number }> {
  let synced = 0
  let notifications = 0

  try {
    const proj = (await db.sql<{ id: string; name: string; provider: string; zyte_project_id: string | null }>`
      SELECT id, name, provider, zyte_project_id FROM projects WHERE id = ${projectId}::uuid LIMIT 1
    `)[0]

    if (!proj || proj.provider !== "zyte" || !proj.zyte_project_id) {
      return { synced: 0, notifications: 0 }
    }

    const zyteSummary = await ZyteScrapyCloudClient.getJobqSummary(proj.zyte_project_id, "all", 50)
    for (const grp of zyteSummary) {
      for (const zr of grp.runs) {
        const st: RunStatus =
          zr.state === "running"
            ? "RUNNING"
            : zr.state === "pending"
            ? "QUEUED"
            : zr.state === "deleted"
            ? "CANCELLED"
            : zr.errors && zr.errors > 0
            ? "FAILED"
            : "SUCCEEDED"

        const startedAt = zr.running_time ? new Date(zr.running_time).toISOString() : null
        const finishedAt = zr.finished_time ? new Date(zr.finished_time).toISOString() : null
        const pendingAt = zr.pending_time ? new Date(zr.pending_time).toISOString() : new Date().toISOString()
        const itemCount = zr.items || 0
        const spiderArgsJson = JSON.stringify(zr.spider_args || {})
        const exitCode = zr.errors && zr.errors > 0 ? 1 : 0
        const errorMsg = zr.errors && zr.errors > 0 ? `${zr.errors} error(s) reported by Scrapy` : null

        const existing = await db.sql<{ id: string }>`
          SELECT id FROM crawl_runs WHERE project_id = ${proj.id}::uuid AND external_job_id = ${zr.key} LIMIT 1
        `

        if (existing.length > 0) {
          const prev = await db.sql<{ status: string }>`
            SELECT status FROM crawl_runs WHERE id = ${existing[0].id}::uuid LIMIT 1
          `
          const prevStatus = prev[0]?.status

          await db.sql`
            UPDATE crawl_runs
            SET
              status = ${st},
              started_at = ${startedAt ? startedAt : null},
              finished_at = ${finishedAt ? finishedAt : null},
              exit_code = ${exitCode},
              error = ${errorMsg},
              item_count = ${itemCount},
              updated_at = NOW()
            WHERE id = ${existing[0].id}::uuid
          `
          synced++

          if (prevStatus && prevStatus !== st) {
            const eventMap: Record<string, NotificationEvent> = {
              RUNNING: "run_started",
              SUCCEEDED: "run_finished",
              FAILED: "run_failed",
              TIMEOUT: "run_timeout",
              CANCELLED: "run_cancelled",
            }
            const event = eventMap[st]
            if (event) {
              await notifyRunEvent(existing[0].id, event)
              notifications++
            }
          }
        } else {
          const newId = crypto.randomUUID()
          await db.sql`
            INSERT INTO crawl_runs (
              id, project_id, spider_name, provider, external_job_id,
              status, started_at, finished_at, exit_code, error,
              item_count, trigger_type, spider_args, resource_limits,
              retry_count, max_retries, timeout_seconds, created_at, updated_at
            )
            VALUES (
              ${newId}::uuid, ${proj.id}::uuid, ${zr.spider || "spider"}, 'zyte', ${zr.key},
              ${st}, ${startedAt ? startedAt : null}, ${finishedAt ? finishedAt : null}, ${exitCode}, ${errorMsg},
              ${itemCount}, ${zr.spider_type === "periodic" ? "SCHEDULE" : "MANUAL"}, ${spiderArgsJson}::jsonb, '{}'::jsonb,
              0, 0, NULL, ${pendingAt}, NOW()
            )
          `
          synced++

          // Notify for new runs that are already in a terminal or active state
          const eventMap: Record<string, NotificationEvent> = {
            RUNNING: "run_started",
            SUCCEEDED: "run_finished",
            FAILED: "run_failed",
            TIMEOUT: "run_timeout",
            CANCELLED: "run_cancelled",
          }
          const event = eventMap[st]
          if (event) {
            await notifyRunEvent(newId, event)
            notifications++
          }
        }
      }
    }
  } catch (err) {
    console.warn("[ZyteSync] Error syncing runs:", err)
  }

  return { synced, notifications }
}

/**
 * Sync all Zyte projects (used by cron job).
 */
export async function syncAllZyteRuns(): Promise<{ projects: number; synced: number; notifications: number }> {
  let totalSynced = 0
  let totalNotifications = 0
  let projectCount = 0

  try {
    const zyteProjects = await db.sql<{ id: string }>`
      SELECT id FROM projects WHERE provider = 'zyte' AND zyte_project_id IS NOT NULL
    `

    for (const proj of zyteProjects) {
      const result = await syncZyteRunsForProject(proj.id)
      totalSynced += result.synced
      totalNotifications += result.notifications
      projectCount++
    }
  } catch (err) {
    console.warn("[ZyteSync] Error in syncAllZyteRuns:", err)
  }

  return { projects: projectCount, synced: totalSynced, notifications: totalNotifications }
}

export async function getRuns(filters: RunFilters = {}): Promise<{ runs: CrawlRun[]; total: number }> {
  try {
    const limit = filters.limit || 50
    const offset = filters.offset || 0

    // Build query with optional filters
    const rows = await db.sql<{
      id: string
      project_id: string
      project_name: string
      deployment_id: string | null
      deployment_image: string | null
      storage_id: string | null
      storage_name: string | null
      storage_type: string | null
      schedule_id: string | null
      trigger_type: string
      provider: string
      external_job_id: string | null
      spider_name: string
      status: string
      container_id: string | null
      worker_id: string | null
      started_at: string | null
      finished_at: string | null
      exit_code: number | null
      error: string | null
      retry_count: number
      max_retries: number
      timeout_seconds: number | null
      output_format: string | null
      output_location: string | null
      output_size_bytes: string | number | null
      item_count: number
      resource_limits: any
      proxy_config: any
      spider_args: any
      qa_status: string | null
      has_export: boolean
      created_at: string
      updated_at: string
      items_count: string | number
      total_count: string | number
    }>`
      WITH paged_runs AS (
        SELECT
          r.id,
          r.project_id,
          r.deployment_id,
          r.storage_id,
          r.schedule_id,
          r.trigger_type,
          r.provider,
          r.external_job_id,
          r.spider_name,
          r.status,
          r.container_id,
          r.worker_id,
          r.started_at,
          r.finished_at,
          r.exit_code,
          r.error,
          r.retry_count,
          r.max_retries,
          r.timeout_seconds,
          r.output_format,
          r.output_location,
          r.output_size_bytes,
          r.item_count,
          r.resource_limits,
          r.proxy_config,
          r.spider_args,
          r.qa_status,
          r.created_at,
          r.updated_at,
          COUNT(*) OVER() as total_count
        FROM crawl_runs r
        WHERE (
          (${filters.projectId || null}::uuid IS NULL OR r.project_id = ${filters.projectId || null}::uuid)
          AND (${filters.deploymentId || null}::uuid IS NULL OR r.deployment_id = ${filters.deploymentId || null}::uuid)
          AND (${filters.status || null}::text IS NULL OR r.status = ${filters.status || null}::text)
          AND (${filters.spiderName || null}::text IS NULL OR r.spider_name = ${filters.spiderName || null}::text)
        )
        ORDER BY r.created_at DESC
        LIMIT ${limit}
        OFFSET ${offset}
      )
      SELECT
        r.id,
        r.project_id,
        p.name as project_name,
        r.deployment_id,
        d.image as deployment_image,
        r.storage_id,
        s.name as storage_name,
        s.type as storage_type,
        r.schedule_id,
        r.trigger_type,
        r.provider,
        r.external_job_id,
        r.spider_name,
        r.status,
        r.container_id,
        r.worker_id,
        r.started_at,
        r.finished_at,
        r.exit_code,
        r.error,
        r.retry_count,
        r.max_retries,
        r.timeout_seconds,
        r.output_format,
        r.output_location,
        r.output_size_bytes,
        r.item_count,
        r.resource_limits,
        r.proxy_config,
        r.spider_args,
        r.qa_status,
        EXISTS(SELECT 1 FROM exports e WHERE e.run_id = r.id AND e.status = 'READY') as has_export,
        r.created_at,
        r.updated_at,
        CASE
          WHEN r.item_count > 0 THEN r.item_count
          ELSE (SELECT COUNT(*) FROM crawl_items i WHERE i.run_id = r.id)
        END as items_count,
        r.total_count
      FROM paged_runs r
      JOIN projects p ON p.id = r.project_id
      LEFT JOIN deployments d ON d.id = r.deployment_id
      LEFT JOIN storages s ON s.id = r.storage_id
      ORDER BY r.created_at DESC
    `

    const total = rows.length > 0 ? Number(rows[0].total_count) : 0
    let runs: CrawlRun[] = rows.map((r) => {
      const itemsCountVal = r.item_count > 0 ? r.item_count : Number(r.items_count || 0)
      return {
        id: r.id,
        projectId: r.project_id,
        projectName: r.project_name,
        deploymentId: r.deployment_id || "",
        deploymentImage: r.deployment_image || undefined,
        storageId: r.storage_id,
        storageName: r.storage_name,
        storageType: r.storage_type,
        scheduleId: r.schedule_id,
        triggerType: r.trigger_type as any,
        provider: r.provider || "docker",
        externalJobId: r.external_job_id,
        spiderName: r.spider_name,
        status: r.status as RunStatus,
        containerId: r.container_id,
        workerId: r.worker_id,
        startedAt: r.started_at,
        finishedAt: r.finished_at,
        exitCode: r.exit_code,
        error: r.error,
        retryCount: r.retry_count,
        maxRetries: r.max_retries,
        timeoutSeconds: r.timeout_seconds,
        outputFormat: r.output_format,
        outputLocation: r.output_location,
        outputSizeBytes: r.output_size_bytes ? Number(r.output_size_bytes) : null,
        itemCount: r.item_count,
        resourceLimits: typeof r.resource_limits === "string" ? JSON.parse(r.resource_limits) : r.resource_limits || {},
        proxyConfig: typeof r.proxy_config === "string" ? JSON.parse(r.proxy_config) : r.proxy_config || null,
        spiderArgs: typeof r.spider_args === "string" ? JSON.parse(r.spider_args) : r.spider_args || {},
        qaStatus: r.qa_status,
        hasExport: Boolean(r.has_export),
        exported: Boolean(r.has_export),
        createdAt: r.created_at,
        updatedAt: r.updated_at,
        itemsCount: itemsCountVal,
      }
    })

    // Trigger background Zyte sync (non-blocking, throttled) so page renders never stall on external API calls
    if (filters.projectId) {
      const now = Date.now()
      const lastSync = zyteSyncTimestamps.get(filters.projectId) || 0
      if (now - lastSync > 60_000) {
        zyteSyncTimestamps.set(filters.projectId, now)
        void syncZyteRunsForProject(filters.projectId).catch((syncErr) => {
          console.warn("Error syncing Zyte runs:", syncErr)
        })
      }
    }

    return { runs, total }
  } catch (error) {
    console.error("Error in getRuns:", error)
    return { runs: [], total: 0 }
  }
}

export async function getRunById(runId: string): Promise<CrawlRun | null> {
  try {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(runId)
    if (!isUuid) return null

    const rows = await db.sql<{
      id: string
      project_id: string
      project_name: string
      deployment_id: string
      deployment_image: string
      storage_id: string | null
      storage_name: string | null
      storage_type: string | null
      storage_config: any
      schedule_id: string | null
      trigger_type: string
      provider: string
      external_job_id: string | null
      spider_name: string
      status: string
      container_id: string | null
      worker_id: string | null
      started_at: string | null
      finished_at: string | null
      exit_code: number | null
      error: string | null
      retry_count: number
      max_retries: number
      timeout_seconds: number | null
      output_format: string | null
      output_location: string | null
      output_size_bytes: string | number | null
      item_count: number
      resource_limits: any
      proxy_config: any
      spider_args: any
      qa_status: string | null
      has_export: boolean
      created_at: string
      updated_at: string
      items_count: string | number
    }>`
      SELECT
        r.id,
        r.project_id,
        p.name as project_name,
        r.deployment_id,
        d.image as deployment_image,
        r.storage_id,
        s.name as storage_name,
        s.type as storage_type,
        s.config as storage_config,
        r.schedule_id,
        r.trigger_type,
        r.provider,
        r.external_job_id,
        r.spider_name,
        r.status,
        r.container_id,
        r.worker_id,
        r.started_at,
        r.finished_at,
        r.exit_code,
        r.error,
        r.retry_count,
        r.max_retries,
        r.timeout_seconds,
        r.output_format,
        r.output_location,
        r.output_size_bytes,
        r.item_count,
        r.resource_limits,
        r.proxy_config,
        r.spider_args,
        r.qa_status,
        EXISTS(SELECT 1 FROM exports e WHERE e.run_id = r.id AND e.status = 'READY') as has_export,
        r.created_at,
        r.updated_at,
        CASE
          WHEN r.item_count > 0 THEN r.item_count
          ELSE (SELECT COUNT(*) FROM crawl_items i WHERE i.run_id = r.id)
        END as items_count
      FROM crawl_runs r
      JOIN projects p ON p.id = r.project_id
      LEFT JOIN deployments d ON d.id = r.deployment_id
      LEFT JOIN storages s ON s.id = r.storage_id
      WHERE r.id = ${runId}::uuid
      LIMIT 1
    `

    if (!rows || rows.length === 0) return null
    const r = rows[0]
    const itemsCountVal = r.item_count > 0 ? r.item_count : Number(r.items_count || 0)

    return {
      id: r.id,
      projectId: r.project_id,
      projectName: r.project_name,
      deploymentId: r.deployment_id || "",
      deploymentImage: r.deployment_image || (r.provider === "zyte" ? "zyte/scrapy-cloud" : undefined),
      storageId: r.storage_id,
      storageName: r.storage_name,
      storageType: r.storage_type,
      scheduleId: r.schedule_id,
      triggerType: r.trigger_type as any,
      provider: r.provider || "docker",
      externalJobId: r.external_job_id,
      storage: r.storage_id
        ? {
            id: r.storage_id,
            name: r.storage_name || "",
            type: r.storage_type || "postgres",
            config:
              typeof r.storage_config === "string"
                ? JSON.parse(r.storage_config)
                : r.storage_config || {},
          }
        : null,
      spiderName: r.spider_name,
      status: r.status as RunStatus,
      containerId: r.container_id,
      workerId: r.worker_id,
      startedAt: r.started_at,
      finishedAt: r.finished_at,
      exitCode: r.exit_code,
      error: r.error,
      retryCount: r.retry_count,
      maxRetries: r.max_retries,
      timeoutSeconds: r.timeout_seconds,
      outputFormat: r.output_format,
      outputLocation: r.output_location,
      outputSizeBytes: r.output_size_bytes ? Number(r.output_size_bytes) : null,
      itemCount: r.item_count,
      resourceLimits: typeof r.resource_limits === "string" ? JSON.parse(r.resource_limits) : r.resource_limits || {},
      proxyConfig: typeof r.proxy_config === "string" ? JSON.parse(r.proxy_config) : r.proxy_config || null,
      spiderArgs: typeof r.spider_args === "string" ? JSON.parse(r.spider_args) : r.spider_args || {},
      qaStatus: r.qa_status,
      hasExport: Boolean(r.has_export),
      exported: Boolean(r.has_export),
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      itemsCount: itemsCountVal,
    }
  } catch (error) {
    console.error(`Error in getRunById(${runId}):`, error)
    return null
  }
}

export async function getRunLogs(runId: string, limit = 500, afterId?: number): Promise<CrawlLog[]> {
  try {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(runId)
    if (!isUuid) return []

    const runInfo = await db.sql<{ provider: string; external_job_id: string | null }>`
      SELECT provider, external_job_id FROM crawl_runs WHERE id = ${runId}::uuid LIMIT 1
    `

    if (runInfo.length > 0 && runInfo[0].provider === "zyte" && runInfo[0].external_job_id) {
      try {
        const zyteLogs = await ZyteScrapyCloudClient.getLogs(runInfo[0].external_job_id, {
          offset: afterId || 0,
          limit,
        })
        return zyteLogs.logs.map((l: any, idx: number) => {
          let ts = new Date().toISOString()
          if (l.time) {
            if (typeof l.time === "number") {
              const ms = l.time < 1e11 ? l.time * 1000 : l.time
              ts = new Date(ms).toISOString()
            } else if (typeof l.time === "string") {
              ts = l.time
            }
          }
          return {
            id: (afterId || 0) + idx + 1,
            runId,
            stream: l.stream || "stdout",
            message: l.message || (typeof l === "string" ? l : JSON.stringify(l)),
            timestamp: ts,
          }
        })
      } catch (zErr) {
        console.warn(`Failed to fetch Zyte logs for ${runId}:`, zErr)
        return []
      }
    }

    const rows = afterId
      ? await db.sql<{
          id: number
          run_id: string
          stream: string
          message: string
          timestamp: string
        }>`
          SELECT id, run_id, stream, message, timestamp
          FROM crawl_logs
          WHERE run_id = ${runId}::uuid AND id > ${afterId}
          ORDER BY id ASC
          LIMIT ${limit}
        `
      : await db.sql<{
          id: number
          run_id: string
          stream: string
          message: string
          timestamp: string
        }>`
          SELECT id, run_id, stream, message, timestamp
          FROM crawl_logs
          WHERE run_id = ${runId}::uuid
          ORDER BY id ASC
          LIMIT ${limit}
        `
    return rows.map((l) => ({
      id: l.id,
      runId: l.run_id,
      stream: l.stream,
      message: l.message,
      timestamp: l.timestamp,
    }))
  } catch (error) {
    console.error(`Error in getRunLogs(${runId}):`, error)
    return []
  }
}

export async function getRunItems(runId: string, limit = 100, offset = 0): Promise<{ items: CrawlItem[]; total: number }> {
  try {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(runId)
    if (!isUuid) return { items: [], total: 0 }

    const runInfo = await db.sql<{ provider: string; external_job_id: string | null; item_count: number }>`
      SELECT provider, external_job_id, item_count FROM crawl_runs WHERE id = ${runId}::uuid LIMIT 1
    `

    if (runInfo.length > 0 && runInfo[0].provider === "zyte" && runInfo[0].external_job_id) {
      try {
        const zyteItems = await ZyteScrapyCloudClient.getItems(runInfo[0].external_job_id, {
          offset,
          limit,
        })
        const total = runInfo[0].item_count > 0 ? runInfo[0].item_count : zyteItems.totalCount
        return {
          items: zyteItems.items.map((it, idx) => ({
            id: offset + idx + 1,
            runId,
            item: it,
            createdAt: new Date().toISOString(),
          })),
          total,
        }
      } catch (zErr) {
        console.warn(`Failed to fetch Zyte items for ${runId}:`, zErr)
        return { items: [], total: 0 }
      }
    }

    const [items, countResult] = await Promise.all([
      db.sql<{ id: number; run_id: string; item: any; created_at: string }>`
        SELECT id, run_id, item, created_at
        FROM crawl_items
        WHERE run_id = ${runId}::uuid
        ORDER BY id ASC
        LIMIT ${limit}
        OFFSET ${offset}
      `,
      db.sql<{ count: string | number }>`
        SELECT COUNT(*) as count
        FROM crawl_items
        WHERE run_id = ${runId}::uuid
      `,
    ])

    const totalCount = Number(countResult[0]?.count || 0)
    return {
      items: items.map((i) => ({
        id: i.id,
        runId: i.run_id,
        item: typeof i.item === "string" ? JSON.parse(i.item) : i.item,
        createdAt: i.created_at,
      })),
      total: totalCount,
    }
  } catch (error) {
    console.error(`Error in getRunItems(${runId}):`, error)
    return { items: [], total: 0 }
  }
}

export async function getRunStats(runId: string): Promise<CrawlStat | null> {
  try {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(runId)
    if (!isUuid) return null

    const runInfo = await db.sql<{ provider: string; external_job_id: string | null }>`
      SELECT provider, external_job_id FROM crawl_runs WHERE id = ${runId}::uuid LIMIT 1
    `

    if (runInfo.length > 0 && runInfo[0].provider === "zyte" && runInfo[0].external_job_id) {
      try {
        const zStats = await ZyteScrapyCloudClient.getStats(runInfo[0].external_job_id)
        if (Object.keys(zStats).length > 0) {
          return {
            id: crypto.randomUUID(),
            runId,
            stats: zStats,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          }
        }
      } catch {}
    }

    const rows = await db.sql<{
      id: string
      run_id: string
      stats: any
      created_at: string
      updated_at: string
    }>`
      SELECT id, run_id, stats, created_at, updated_at
      FROM crawl_stats
      WHERE run_id = ${runId}::uuid
      LIMIT 1
    `
    if (rows && rows.length > 0) {
      return {
        id: rows[0].id,
        runId: rows[0].run_id,
        stats: typeof rows[0].stats === "string" ? JSON.parse(rows[0].stats) : rows[0].stats || {},
        createdAt: rows[0].created_at,
        updatedAt: rows[0].updated_at,
      }
    }

    return null
  } catch (error) {
    console.error(`Error in getRunStats(${runId}):`, error)
    return null
  }
}

export async function getRunRequests(
  runId: string,
  limit = 500,
  offset = 0,
  search?: string,
  statusFilter?: string,
  methodFilter?: string
): Promise<{
  requests: CrawlRequest[]
  total: number
  summary: { total: number; "2xx": number; "3xx": number; "4xx": number; "5xx": number }
}> {
  try {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(runId)
    if (!isUuid) return { requests: [], total: 0, summary: { total: 0, "2xx": 0, "3xx": 0, "4xx": 0, "5xx": 0 } }

    let allRequests: CrawlRequest[] = []

    // 1. Query crawl_requests table
    try {
      const rows = await db.sql<{
        id: number
        run_id: string
        url: string
        method: string
        status: number | null
        status_text: string | null
        duration_ms: number | null
        request_headers: any
        request_params: any
        request_payload: string | null
        request_cookies: any
        response_headers: any
        response_size: number | null
        response_preview: string | null
        error: string | null
        created_at: string
      }>`
        SELECT id, run_id, url, method, status, status_text, duration_ms,
               request_headers, request_params, request_payload, request_cookies,
               response_headers, response_size, response_preview, error, created_at
        FROM crawl_requests
        WHERE run_id = ${runId}::uuid
        ORDER BY id ASC
        LIMIT ${Math.max(limit + offset, 2000)}
      `

      if (rows && rows.length > 0) {
        allRequests = rows.map((r) => ({
          id: Number(r.id),
          runId: r.run_id,
          url: r.url,
          method: r.method,
          status: r.status,
          statusText: r.status_text,
          durationMs: r.duration_ms,
          requestHeaders: typeof r.request_headers === "string" ? JSON.parse(r.request_headers) : r.request_headers,
          requestParams: typeof r.request_params === "string" ? JSON.parse(r.request_params) : r.request_params,
          requestPayload: r.request_payload,
          requestCookies: typeof r.request_cookies === "string" ? JSON.parse(r.request_cookies) : r.request_cookies,
          responseHeaders: typeof r.response_headers === "string" ? JSON.parse(r.response_headers) : r.response_headers,
          responseSize: r.response_size,
          responsePreview: r.response_preview,
          error: r.error,
          createdAt: r.created_at,
        }))
      }
    } catch {
      // crawl_requests might be empty or fallback needed
    }

    // 2. Fallback: check requests.jsonl on disk if DB had 0 rows
    if (allRequests.length === 0) {
      try {
        const fs = await import("fs")
        const path = await import("path")
        const candidatePaths = [
          path.resolve(process.cwd(), "..", "worker", "data", "runs", runId, "requests.jsonl"),
          path.resolve(process.cwd(), "worker", "data", "runs", runId, "requests.jsonl"),
          path.resolve("D:/Projects/scrapy-platform/worker/data/runs", runId, "requests.jsonl"),
        ]
        for (const cp of candidatePaths) {
          if (fs.existsSync(/*turbopackIgnore: true*/ cp)) {
            const content = fs.readFileSync(/*turbopackIgnore: true*/ cp, "utf-8")
            const lines = content.split(/\r?\n/)
            let idx = 1
            for (const line of lines) {
              const trimmed = line.trim()
              if (!trimmed) continue
              try {
                const parsed = JSON.parse(trimmed)
                if (parsed && parsed.url) {
                  allRequests.push({
                    id: idx++,
                    runId,
                    url: parsed.url,
                    method: parsed.method || "GET",
                    status: parsed.status ?? null,
                    statusText: parsed.status_text ?? null,
                    durationMs: parsed.duration_ms ?? null,
                    requestHeaders: parsed.request_headers || null,
                    requestParams: parsed.request_params || null,
                    requestPayload: parsed.request_payload || null,
                    requestCookies: parsed.request_cookies || null,
                    responseHeaders: parsed.response_headers || null,
                    responseSize: parsed.response_size ?? null,
                    responsePreview: parsed.response_preview || null,
                    error: parsed.error || null,
                    createdAt: parsed.timestamp || new Date().toISOString(),
                  })
                }
              } catch {}
            }
            if (allRequests.length > 0) break
          }
        }
      } catch {}
    }

    // 3. Fallback: Reconstruct from crawl_logs if DB and file both had 0 rows
    if (allRequests.length === 0) {
      try {
        const logs = await getRunLogs(runId, 5000)
        let pseudoId = 1
        for (const log of logs) {
          const msg = log.message || ""
          const crawlMatch = msg.match(/Crawled \((\d+)\)\s*<([A-Z]+)\s+([^>]+)>/i)
          if (crawlMatch) {
            const status = parseInt(crawlMatch[1], 10)
            const method = crawlMatch[2].toUpperCase()
            const rawUrl = crawlMatch[3].trim()
            let parsedParams = null
            try {
              const u = new URL(rawUrl)
              if (u.search) {
                parsedParams = Object.fromEntries(u.searchParams.entries())
              }
            } catch {}

            allRequests.push({
              id: pseudoId++,
              runId,
              url: rawUrl,
              method,
              status,
              statusText: status === 200 ? "OK" : status === 404 ? "Not Found" : `HTTP ${status}`,
              durationMs: null,
              requestHeaders: null,
              requestParams: parsedParams,
              requestPayload: null,
              requestCookies: null,
              responseHeaders: null,
              responseSize: null,
              responsePreview: null,
              error: null,
              createdAt: log.timestamp || new Date().toISOString(),
            })
            continue
          }

          const redirMatch = msg.match(/Redirecting \((\d+)\)\s*to\s*<([A-Z]+)\s+([^>]+)>\s*from\s*<([A-Z]+)\s+([^>]+)>/i)
          if (redirMatch) {
            const status = parseInt(redirMatch[1], 10)
            const method = redirMatch[2].toUpperCase()
            const toUrl = redirMatch[3].trim()
            allRequests.push({
              id: pseudoId++,
              runId,
              url: toUrl,
              method,
              status,
              statusText: "Redirect",
              durationMs: null,
              requestHeaders: null,
              requestParams: null,
              requestPayload: null,
              requestCookies: null,
              responseHeaders: null,
              responseSize: null,
              responsePreview: null,
              error: null,
              createdAt: log.timestamp || new Date().toISOString(),
            })
          }
        }
      } catch {}
    }

    // Compute Summary counts across ALL requests
    const summary = {
      total: allRequests.length,
      "2xx": 0,
      "3xx": 0,
      "4xx": 0,
      "5xx": 0,
    }
    for (const r of allRequests) {
      const s = r.status || 0
      if (s >= 200 && s < 300) summary["2xx"]++
      else if (s >= 300 && s < 400) summary["3xx"]++
      else if (s >= 400 && s < 500) summary["4xx"]++
      else if (s >= 500 && s < 600) summary["5xx"]++
    }

    // Apply filters
    let filtered = allRequests
    if (search && search.trim()) {
      const q = search.trim().toLowerCase()
      filtered = filtered.filter((r) => r.url.toLowerCase().includes(q))
    }

    if (methodFilter && methodFilter !== "ALL") {
      filtered = filtered.filter((r) => r.method.toUpperCase() === methodFilter.toUpperCase())
    }

    if (statusFilter && statusFilter !== "ALL") {
      if (statusFilter === "2xx") filtered = filtered.filter((r) => (r.status || 0) >= 200 && (r.status || 0) < 300)
      else if (statusFilter === "3xx") filtered = filtered.filter((r) => (r.status || 0) >= 300 && (r.status || 0) < 400)
      else if (statusFilter === "4xx") filtered = filtered.filter((r) => (r.status || 0) >= 400 && (r.status || 0) < 500)
      else if (statusFilter === "5xx") filtered = filtered.filter((r) => (r.status || 0) >= 500 && (r.status || 0) < 600)
      else {
        const num = parseInt(statusFilter, 10)
        if (!isNaN(num)) filtered = filtered.filter((r) => r.status === num)
      }
    }

    const total = filtered.length
    const paginated = filtered.slice(offset, offset + limit)

    return {
      requests: paginated,
      total,
      summary,
    }
  } catch (error) {
    console.error(`Error in getRunRequests(${runId}):`, error)
    return { requests: [], total: 0, summary: { total: 0, "2xx": 0, "3xx": 0, "4xx": 0, "5xx": 0 } }
  }
}

export async function createRun(input: CreateRunInput): Promise<CrawlRun> {
  const id = crypto.randomUUID()
  const resourceLimits = input.resourceLimits || {
    cpu: input.cpuLimit || null,
    memory: input.memoryLimit || null,
    pids: 512,
  }

  // Resolve storage: explicitly provided, or resolve project's default storage
  let targetStorageId = input.storageId || null
  let outputFormat = input.outputFormat || "JSONL"

  if (!targetStorageId) {
    const projectRows = await db.sql<{ default_storage_id: string | null }>`
      SELECT default_storage_id FROM projects WHERE id = ${input.projectId}::uuid LIMIT 1
    `
    if (projectRows.length > 0 && projectRows[0].default_storage_id) {
      targetStorageId = projectRows[0].default_storage_id
    }
  }

  if (targetStorageId) {
    const storageRows = await db.sql<{ config: any }>`
      SELECT config FROM storages WHERE id = ${targetStorageId}::uuid LIMIT 1
    `
    if (storageRows.length > 0) {
      const cfg = typeof storageRows[0].config === "string" ? JSON.parse(storageRows[0].config) : storageRows[0].config || {}
      if (cfg.format) outputFormat = cfg.format
    }
  }

  const triggerType = input.triggerType || "MANUAL"

  await db.sql`
    INSERT INTO crawl_runs (
      id,
      project_id,
      deployment_id,
      storage_id,
      schedule_id,
      trigger_type,
      provider,
      spider_name,
      status,
      timeout_seconds,
      resource_limits,
      proxy_config,
      spider_args,
      output_format,
      item_count,
      retry_count,
      max_retries,
      created_at,
      updated_at
    ) VALUES (
      ${id}::uuid,
      ${input.projectId}::uuid,
      ${input.deploymentId}::uuid,
      ${targetStorageId}::uuid,
      ${input.scheduleId || null}::uuid,
      ${triggerType},
      'docker',
      ${input.spiderName},
      'QUEUED',
      ${input.timeoutSeconds || null},
      ${JSON.stringify(resourceLimits)}::jsonb,
      ${input.proxyConfig ? JSON.stringify(input.proxyConfig) : null}::jsonb,
      ${JSON.stringify(input.spiderArgs || {})}::jsonb,
      ${outputFormat},
      0,
      0,
      0,
      NOW(),
      NOW()
    )
  `

  const created = await getRunById(id)
  if (!created) throw new Error("Failed to create crawl run")
  return created
}
