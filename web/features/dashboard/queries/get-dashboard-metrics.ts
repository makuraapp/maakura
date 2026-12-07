import { db } from "@/lib/prisma"
import type { CrawlRun } from "@/features/runs/types"
import type { RunStatus } from "@/lib/status"

export interface DashboardMetrics {
  totalProjects: number
  activeRuns: number
  queuedRuns: number
  succeededRuns: number
  failedRuns: number
  totalItems: number
  recentRuns: CrawlRun[]
}

interface SummaryRow {
  total_projects: string | number
  active_runs: string | number
  queued_runs: string | number
  succeeded_runs: string | number
  failed_runs: string | number
  total_items: string | number
}

interface RecentRunRow {
  id: string
  project_id: string
  project_name: string
  deployment_id: string
  deployment_image: string
  spider_name: string
  status: string
  trigger_type: string | null
  qa_status: string | null
  container_id: string | null
  worker_id: string | null
  started_at: string | null
  finished_at: string | null
  exit_code: number | null
  error: string | null
  retry_count: number
  max_retries: number
  timeout_seconds: number | null
  resource_limits: unknown
  proxy_config: unknown
  spider_args: unknown
  created_at: string
  updated_at: string
  items_count: string | number
}

export async function getDashboardMetrics(): Promise<DashboardMetrics> {
  try {
    const summaryPromise = db.sql<SummaryRow>`
      SELECT
        (SELECT COUNT(*) FROM projects) as total_projects,
        COUNT(*) FILTER (WHERE status IN ('QUEUED', 'STARTING', 'RUNNING')) as active_runs,
        COUNT(*) FILTER (WHERE status = 'QUEUED') as queued_runs,
        COUNT(*) FILTER (WHERE status = 'SUCCEEDED') as succeeded_runs,
        COUNT(*) FILTER (WHERE status IN ('FAILED', 'TIMEOUT', 'LOST')) as failed_runs,
        CASE
          WHEN COALESCE(SUM(item_count), 0) > 0 THEN SUM(item_count)
          ELSE (SELECT COUNT(*) FROM crawl_items)
        END as total_items
      FROM crawl_runs
    `

    const recentPromise = db.sql<RecentRunRow>`
      WITH recent_runs AS (
        SELECT
          id, project_id, deployment_id, spider_name, status, trigger_type,
          qa_status, container_id, worker_id, started_at, finished_at,
          exit_code, error, retry_count, max_retries, timeout_seconds,
          item_count, resource_limits, proxy_config, spider_args,
          created_at, updated_at
        FROM crawl_runs
        ORDER BY created_at DESC
        LIMIT 10
      )
      SELECT
        r.id,
        r.project_id,
        p.name as project_name,
        r.deployment_id,
        d.image as deployment_image,
        r.spider_name,
        r.status,
        r.trigger_type,
        r.qa_status,
        r.container_id,
        r.worker_id,
        r.started_at,
        r.finished_at,
        r.exit_code,
        r.error,
        r.retry_count,
        r.max_retries,
        r.timeout_seconds,
        r.resource_limits,
        r.proxy_config,
        r.spider_args,
        r.created_at,
        r.updated_at,
        CASE
          WHEN r.item_count > 0 THEN r.item_count
          ELSE (SELECT COUNT(*) FROM crawl_items i WHERE i.run_id = r.id)
        END as items_count
      FROM recent_runs r
      JOIN projects p ON p.id = r.project_id
      LEFT JOIN deployments d ON d.id = r.deployment_id
      ORDER BY r.created_at DESC
    `

    const [summaryRows, recentRows] = await Promise.all([summaryPromise, recentPromise])

    const summary = summaryRows[0] || {
      total_projects: 0,
      active_runs: 0,
      queued_runs: 0,
      succeeded_runs: 0,
      failed_runs: 0,
      total_items: 0,
    }

    const recentRuns: CrawlRun[] = recentRows.map((r: RecentRunRow) => ({
      id: r.id,
      projectId: r.project_id,
      projectName: r.project_name,
      deploymentId: r.deployment_id,
      deploymentImage: r.deployment_image,
      spiderName: r.spider_name,
      status: r.status as RunStatus,
      triggerType: (r.trigger_type || "MANUAL") as CrawlRun["triggerType"],
      qaStatus: r.qa_status,
      containerId: r.container_id,
      workerId: r.worker_id,
      startedAt: r.started_at,
      finishedAt: r.finished_at,
      exitCode: r.exit_code,
      error: r.error,
      retryCount: r.retry_count,
      maxRetries: r.max_retries,
      timeoutSeconds: r.timeout_seconds,
      resourceLimits: typeof r.resource_limits === "string" ? JSON.parse(r.resource_limits) : (r.resource_limits as Record<string, unknown>) || {},
      proxyConfig: typeof r.proxy_config === "string" ? JSON.parse(r.proxy_config) : (r.proxy_config as Record<string, unknown>) || null,
      spiderArgs: typeof r.spider_args === "string" ? JSON.parse(r.spider_args) : (r.spider_args as Record<string, unknown>) || {},
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      itemsCount: Number(r.items_count || 0),
    }))

    return {
      totalProjects: Number(summary.total_projects || 0),
      activeRuns: Number(summary.active_runs || 0),
      queuedRuns: Number(summary.queued_runs || 0),
      succeededRuns: Number(summary.succeeded_runs || 0),
      failedRuns: Number(summary.failed_runs || 0),
      totalItems: Number(summary.total_items || 0),
      recentRuns,
    }
  } catch (error) {
    console.error("Error in getDashboardMetrics:", error)
    return {
      totalProjects: 0,
      activeRuns: 0,
      queuedRuns: 0,
      succeededRuns: 0,
      failedRuns: 0,
      totalItems: 0,
      recentRuns: [],
    }
  }
}
