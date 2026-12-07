import { db } from "@/lib/prisma"
import type { Spider } from "../types"
import type { CrawlRun } from "@/features/runs/types"
import type { RunStatus } from "@/lib/status"

export async function getSpidersByProject(projectId: string): Promise<Spider[]> {
  try {
    const rows = (await db.sql`
      SELECT
        c.id,
        c.project_id,
        c.name,
        c.spider_name,
        c.path,
        c.enabled,
        c.default_export_format,
        c.spider_args,
        c.telemetry_config,
        c.default_proxy_profile_id,
        pp.name as default_proxy_profile_name,
        c.default_compute_target_id,
        ct.name as default_compute_target_name,
        c.created_at,
        c.updated_at,
        c.created_by as created_by_id,
        COALESCE(u.name, 'Aakash Dhakal') as created_by_name,
        COUNT(DISTINCT r.id) as runs_count,
        COALESCE(SUM(r.item_count), 0) as items_count,
        p.provider as project_provider,
        d.id as latest_deployment_id,
        d.image as latest_deployment_image,
        d.image_digest as latest_deployment_digest,
        d.git_commit as latest_deployment_commit,
        d.git_branch as latest_deployment_branch,
        d.status as latest_deployment_status,
        d.created_at as latest_deployment_created_at,
        s.id as schedule_id,
        s.name as schedule_name,
        s.cron as schedule_cron,
        s.timezone as schedule_timezone,
        s.enabled as schedule_enabled,
        s.next_run_at as schedule_next_run_at,
        s.last_run_at as schedule_last_run_at,
        lr.id as last_run_id,
        lr.status as last_run_status,
        lr.started_at as last_run_started_at,
        lr.finished_at as last_run_finished_at,
        lr.item_count as last_run_item_count,
        (
          SELECT COUNT(*)::float / NULLIF(COUNT(*), 0) * 100
          FROM crawl_runs cr
          WHERE cr.project_id = c.project_id AND cr.spider_name = c.spider_name AND cr.status = 'SUCCEEDED'
        ) as success_rate
      FROM crawlers c
      JOIN projects p ON p.id = c.project_id
      LEFT JOIN users u ON u.id = c.created_by
      LEFT JOIN proxy_profiles pp ON pp.id = c.default_proxy_profile_id
      LEFT JOIN compute_targets ct ON ct.id = c.default_compute_target_id
      LEFT JOIN crawl_runs r ON r.project_id = c.project_id AND r.spider_name = c.spider_name
      LEFT JOIN LATERAL (
        SELECT id, image, image_digest, git_commit, git_branch, status, created_at
        FROM deployments
        WHERE project_id = c.project_id AND (crawler_id = c.id OR crawler_id IS NULL) AND status = 'READY'
        ORDER BY created_at DESC
        LIMIT 1
      ) d ON true
      LEFT JOIN LATERAL (
        SELECT id, name, cron, timezone, enabled, next_run_at, last_run_at
        FROM crawl_schedules
        WHERE project_id = c.project_id AND spider_name = c.spider_name
        ORDER BY created_at ASC
        LIMIT 1
      ) s ON true
      LEFT JOIN LATERAL (
        SELECT id, status, started_at, finished_at, item_count
        FROM crawl_runs
        WHERE project_id = c.project_id AND spider_name = c.spider_name
        ORDER BY created_at DESC
        LIMIT 1
      ) lr ON true
      WHERE c.project_id = ${projectId}::uuid
      GROUP BY
        c.id, c.project_id, c.name, c.spider_name, c.path, c.enabled, c.default_export_format, c.spider_args, c.telemetry_config, c.default_proxy_profile_id, pp.name, c.default_compute_target_id, ct.name, c.created_at, c.updated_at, c.created_by, u.name,
        p.provider,
        d.id, d.image, d.image_digest, d.git_commit, d.git_branch, d.status, d.created_at,
        s.id, s.name, s.cron, s.timezone, s.enabled, s.next_run_at, s.last_run_at,
        lr.id, lr.status, lr.started_at, lr.finished_at, lr.item_count
      ORDER BY c.name ASC
    `) as any[]

    return rows.map((r) => ({
      id: r.id,
      projectId: r.project_id,
      name: r.name,
      spiderName: r.spider_name,
      path: r.path,
      enabled: r.enabled,
      defaultExportFormat: r.default_export_format || "json",
      spiderArgs: r.spider_args || {},
      telemetryConfig: r.telemetry_config || {},
      defaultProxyProfileId: r.default_proxy_profile_id || null,
      defaultProxyProfileName: r.default_proxy_profile_name || null,
      defaultComputeTargetId: r.default_compute_target_id || null,
      defaultComputeTargetName: r.default_compute_target_name || null,
      createdAt: new Date(r.created_at).toISOString(),
      updatedAt: new Date(r.updated_at).toISOString(),
      createdById: r.created_by_id,
      createdByName: r.created_by_name || "Aakash Dhakal",
      runsCount: Number(r.runs_count || 0),
      itemsCount: Number(r.items_count || 0),
      successRate: r.success_rate !== null ? Math.round(Number(r.success_rate)) : null,
      latestDeployment: r.latest_deployment_id
        ? {
            id: r.latest_deployment_id,
            projectId: r.project_id,
            image: r.latest_deployment_image!,
            imageDigest: r.latest_deployment_digest,
            gitCommit: r.latest_deployment_commit,
            gitBranch: r.latest_deployment_branch,
            status: r.latest_deployment_status || "READY",
            metadata: {},
            createdAt: new Date(r.latest_deployment_created_at!).toISOString(),
          }
        : r.project_provider === "zyte" || r.path?.startsWith("zyte://")
        ? {
            id: `zyte-${r.id}`,
            projectId: r.project_id,
            image: "zyte/scrapy-cloud",
            imageDigest: null,
            gitCommit: null,
            gitBranch: "main",
            status: "READY",
            metadata: {},
            createdAt: new Date(r.created_at).toISOString(),
          }
        : null,
      schedule: r.schedule_id
        ? {
            id: r.schedule_id,
            projectId: r.project_id,
            spiderName: r.spider_name,
            name: r.schedule_name,
            cron: r.schedule_cron,
            timezone: r.schedule_timezone,
            spiderArgs: {},
            maxRetries: 0,
            timeoutSeconds: null,
            misfirePolicy: "RUN_ONCE",
            enabled: Boolean(r.schedule_enabled),
            nextRunAt: new Date(r.schedule_next_run_at).toISOString(),
            lastRunAt: r.schedule_last_run_at ? new Date(r.schedule_last_run_at).toISOString() : null,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          }
        : null,
      lastRun: r.last_run_id
        ? ({
            id: r.last_run_id,
            projectId: r.project_id,
            deploymentId: "",
            spiderName: r.spider_name,
            status: r.last_run_status as RunStatus,
            containerId: null,
            workerId: null,
            startedAt: r.last_run_started_at ? new Date(r.last_run_started_at).toISOString() : null,
            finishedAt: r.last_run_finished_at ? new Date(r.last_run_finished_at).toISOString() : null,
            exitCode: null,
            error: null,
            retryCount: 0,
            maxRetries: 0,
            timeoutSeconds: null,
            itemCount: Number(r.last_run_item_count || 0),
            resourceLimits: {},
            proxyConfig: null,
            spiderArgs: {},
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          } as CrawlRun)
        : null,
    }))
  } catch (error) {
    console.error("Error in getSpidersByProject:", error)
    return []
  }
}

export async function getSpiderById(spiderId: string, projectId?: string): Promise<Spider | null> {
  try {
    const rows = (await db.sql`
      SELECT
        c.id,
        c.project_id,
        c.name,
        c.spider_name,
        c.path,
        c.enabled,
        c.default_export_format,
        c.spider_args,
        c.telemetry_config,
        c.default_proxy_profile_id,
        pp.name as default_proxy_profile_name,
        c.default_compute_target_id,
        ct.name as default_compute_target_name,
        c.created_at,
        c.updated_at,
        c.created_by as created_by_id,
        COALESCE(u.name, 'Aakash Dhakal') as created_by_name,
        COUNT(DISTINCT r.id) as runs_count,
        COALESCE(SUM(r.item_count), 0) as items_count,
        p.provider as project_provider,
        d.id as latest_deployment_id,
        d.image as latest_deployment_image,
        d.image_digest as latest_deployment_digest,
        d.git_commit as latest_deployment_commit,
        d.git_branch as latest_deployment_branch,
        d.status as latest_deployment_status,
        d.created_at as latest_deployment_created_at,
        s.id as schedule_id,
        s.name as schedule_name,
        s.cron as schedule_cron,
        s.timezone as schedule_timezone,
        s.spider_args as schedule_spider_args,
        s.max_retries as schedule_max_retries,
        s.timeout_seconds as schedule_timeout_seconds,
        s.enabled as schedule_enabled,
        s.next_run_at as schedule_next_run_at,
        s.last_run_at as schedule_last_run_at,
        lr.id as last_run_id,
        lr.status as last_run_status,
        lr.started_at as last_run_started_at,
        lr.finished_at as last_run_finished_at,
        lr.item_count as last_run_item_count
      FROM crawlers c
      JOIN projects p ON p.id = c.project_id
      LEFT JOIN users u ON u.id = c.created_by
      LEFT JOIN proxy_profiles pp ON pp.id = c.default_proxy_profile_id
      LEFT JOIN compute_targets ct ON ct.id = c.default_compute_target_id
      LEFT JOIN crawl_runs r ON r.project_id = c.project_id AND r.spider_name = c.spider_name
      LEFT JOIN LATERAL (
        SELECT id, image, image_digest, git_commit, git_branch, status, created_at
        FROM deployments
        WHERE project_id = c.project_id AND (crawler_id = c.id OR crawler_id IS NULL) AND status = 'READY'
        ORDER BY created_at DESC
        LIMIT 1
      ) d ON true
      LEFT JOIN LATERAL (
        SELECT id, name, cron, timezone, spider_args, max_retries, timeout_seconds, enabled, next_run_at, last_run_at
        FROM crawl_schedules
        WHERE project_id = c.project_id AND spider_name = c.spider_name
        ORDER BY created_at ASC
        LIMIT 1
      ) s ON true
      LEFT JOIN LATERAL (
        SELECT id, status, started_at, finished_at, item_count
        FROM crawl_runs
        WHERE project_id = c.project_id AND spider_name = c.spider_name
        ORDER BY created_at DESC
        LIMIT 1
      ) lr ON true
      WHERE c.id = ${spiderId}::uuid
        AND (${projectId || null}::uuid IS NULL OR c.project_id = ${projectId || null}::uuid)
      GROUP BY
        c.id, c.project_id, c.name, c.spider_name, c.path, c.enabled, c.default_export_format, c.spider_args, c.telemetry_config, c.default_proxy_profile_id, pp.name, c.default_compute_target_id, ct.name, c.created_at, c.updated_at, c.created_by, u.name,
        p.provider,
        d.id, d.image, d.image_digest, d.git_commit, d.git_branch, d.status, d.created_at,
        s.id, s.name, s.cron, s.timezone, s.spider_args, s.max_retries, s.timeout_seconds, s.enabled, s.next_run_at, s.last_run_at,
        lr.id, lr.status, lr.started_at, lr.finished_at, lr.item_count
      LIMIT 1
    `) as any[]

    if (!rows || rows.length === 0) return null
    const r = rows[0]

    return {
      id: r.id,
      projectId: r.project_id,
      name: r.name,
      spiderName: r.spider_name,
      path: r.path,
      enabled: r.enabled,
      defaultExportFormat: r.default_export_format || "json",
      spiderArgs: r.spider_args || {},
      telemetryConfig: r.telemetry_config || {},
      defaultProxyProfileId: r.default_proxy_profile_id || null,
      defaultProxyProfileName: r.default_proxy_profile_name || null,
      defaultComputeTargetId: r.default_compute_target_id || null,
      defaultComputeTargetName: r.default_compute_target_name || null,
      createdAt: new Date(r.created_at).toISOString(),
      updatedAt: new Date(r.updated_at).toISOString(),
      createdById: r.created_by_id,
      createdByName: r.created_by_name || "Aakash Dhakal",
      runsCount: Number(r.runs_count || 0),
      itemsCount: Number(r.items_count || 0),
      latestDeployment: r.latest_deployment_id
        ? {
            id: r.latest_deployment_id,
            projectId: r.project_id,
            image: r.latest_deployment_image!,
            imageDigest: r.latest_deployment_digest,
            gitCommit: r.latest_deployment_commit,
            gitBranch: r.latest_deployment_branch,
            status: r.latest_deployment_status || "READY",
            metadata: {},
            createdAt: new Date(r.latest_deployment_created_at!).toISOString(),
          }
        : r.project_provider === "zyte" || r.path?.startsWith("zyte://")
        ? {
            id: `zyte-${r.id}`,
            projectId: r.project_id,
            image: "zyte/scrapy-cloud",
            imageDigest: null,
            gitCommit: null,
            gitBranch: "main",
            status: "READY",
            metadata: {},
            createdAt: new Date(r.created_at).toISOString(),
          }
        : null,
      schedule: r.schedule_id
        ? {
            id: r.schedule_id,
            projectId: r.project_id,
            spiderName: r.spider_name,
            name: r.schedule_name,
            cron: r.schedule_cron,
            timezone: r.schedule_timezone,
            spiderArgs: typeof r.schedule_spider_args === "string" ? JSON.parse(r.schedule_spider_args) : r.schedule_spider_args || {},
            maxRetries: Number(r.schedule_max_retries || 0),
            timeoutSeconds: r.schedule_timeout_seconds ? Number(r.schedule_timeout_seconds) : null,
            misfirePolicy: "RUN_ONCE",
            enabled: Boolean(r.schedule_enabled),
            nextRunAt: new Date(r.schedule_next_run_at).toISOString(),
            lastRunAt: r.schedule_last_run_at ? new Date(r.schedule_last_run_at).toISOString() : null,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          }
        : null,
      lastRun: r.last_run_id
        ? ({
            id: r.last_run_id,
            projectId: r.project_id,
            deploymentId: "",
            spiderName: r.spider_name,
            status: r.last_run_status as RunStatus,
            containerId: null,
            workerId: null,
            startedAt: r.last_run_started_at ? new Date(r.last_run_started_at).toISOString() : null,
            finishedAt: r.last_run_finished_at ? new Date(r.last_run_finished_at).toISOString() : null,
            exitCode: null,
            error: null,
            retryCount: 0,
            maxRetries: 0,
            timeoutSeconds: null,
            itemCount: Number(r.last_run_item_count || 0),
            resourceLimits: {},
            proxyConfig: null,
            spiderArgs: {},
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          } as CrawlRun)
        : null,
    }
  } catch (error) {
    console.error(`Error in getSpiderById(${spiderId}):`, error)
    return null
  }
}
