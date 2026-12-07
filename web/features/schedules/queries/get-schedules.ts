import { db } from "@/lib/prisma"
import type { CrawlSchedule } from "../types"

export async function getSchedulesByProject(projectId: string): Promise<CrawlSchedule[]> {
  const rows = (await db.sql`
    SELECT 
      s.id,
      s.project_id AS "projectId",
      s.spider_name AS "spiderName",
      s.name,
      s.cron,
      s.timezone,
      s.spider_args AS "spiderArgs",
      s.max_retries AS "maxRetries",
      s.timeout_seconds AS "timeoutSeconds",
      s.misfire_policy AS "misfirePolicy",
      s.enabled,
      s.proxy_profile_id AS "proxyProfileId",
      pp.name AS "proxyProfileName",
      s.compute_target_id AS "computeTargetId",
      ct.name AS "computeTargetName",
      s.last_run_at AS "lastRunAt",
      s.next_run_at AS "nextRunAt",
      s.created_at AS "createdAt",
      s.updated_at AS "updatedAt",
      (
        SELECT COUNT(*)::int 
        FROM crawl_runs r 
        WHERE r.schedule_id = s.id
      ) AS "runsCount",
      (
        SELECT r.status 
        FROM crawl_runs r 
        WHERE r.schedule_id = s.id 
        ORDER BY r.created_at DESC 
        LIMIT 1
      ) AS "lastRunStatus"
    FROM crawl_schedules s
    LEFT JOIN proxy_profiles pp ON pp.id = s.proxy_profile_id
    LEFT JOIN compute_targets ct ON ct.id = s.compute_target_id
    WHERE s.project_id = ${projectId}::uuid
    ORDER BY s.created_at ASC
  `) as any[]

  const localSchedules = rows.map((r: any) => ({
    id: r.id,
    projectId: r.projectId,
    spiderName: r.spiderName,
    name: r.name,
    cron: r.cron,
    timezone: r.timezone,
    spiderArgs: typeof r.spiderArgs === "string" ? JSON.parse(r.spiderArgs) : r.spiderArgs || {},
    maxRetries: Number(r.maxRetries || 0),
    timeoutSeconds: r.timeoutSeconds !== null ? Number(r.timeoutSeconds) : null,
    misfirePolicy: r.misfirePolicy,
    enabled: Boolean(r.enabled),
    proxyProfileId: r.proxyProfileId || null,
    proxyProfileName: r.proxyProfileName || null,
    computeTargetId: r.computeTargetId || null,
    computeTargetName: r.computeTargetName || null,
    runsCount: Number(r.runsCount || 0),
    lastRunStatus: r.lastRunStatus || null,
    lastRunAt: r.lastRunAt ? new Date(r.lastRunAt).toISOString() : null,
    nextRunAt: new Date(r.nextRunAt).toISOString(),
    createdAt: new Date(r.createdAt).toISOString(),
    updatedAt: new Date(r.updatedAt).toISOString(),
  }))

  if (localSchedules.length === 0) {
    const proj = (await db.sql<{ provider: string; zyte_project_id: string | null }>`
      SELECT provider, zyte_project_id FROM projects WHERE id = ${projectId}::uuid LIMIT 1
    `)[0]

    if (proj && proj.provider === "zyte" && proj.zyte_project_id) {
      try {
        const { ZyteScrapyCloudClient } = await import("@/lib/zyte/client")
        const zyteJobs = await ZyteScrapyCloudClient.listPeriodicJobs(proj.zyte_project_id)
        if (zyteJobs.results.length > 0) {
          return zyteJobs.results.map((job) => {
            const min = job.minutes_shift || "0"
            const hr = job.hour || "*"
            const dom = job.dayofmonth || "*"
            const mon = job.month || "*"
            const dow = job.day || "*"
            const cron = `${min} ${hr} ${dom} ${mon} ${dow}`

            return {
              id: String(job.id),
              projectId: projectId,
              spiderName: job.spiders?.[0]?.name || "",
              name: job.description || `Zyte Schedule #${job.id}`,
              cron: cron,
              timezone: "UTC",
              spiderArgs: job.spiders?.[0]?.spider_args || {},
              maxRetries: 0,
              timeoutSeconds: null,
              misfirePolicy: "RUN_ONCE",
              enabled: !job.disabled,
              runsCount: 0,
              lastRunStatus: null,
              lastRunAt: null,
              nextRunAt: new Date().toISOString(),
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            }
          })
        }
      } catch (e) {
        console.warn("Could not fetch Zyte periodic jobs for getSchedulesByProject:", e)
      }
    }
  }

  return localSchedules
}

export async function getScheduleById(scheduleId: string): Promise<CrawlSchedule | null> {
  const rows = (await db.sql`
    SELECT 
      s.id,
      s.project_id AS "projectId",
      s.spider_name AS "spiderName",
      s.name,
      s.cron,
      s.timezone,
      s.spider_args AS "spiderArgs",
      s.max_retries AS "maxRetries",
      s.timeout_seconds AS "timeoutSeconds",
      s.misfire_policy AS "misfirePolicy",
      s.enabled,
      s.proxy_profile_id AS "proxyProfileId",
      pp.name AS "proxyProfileName",
      s.compute_target_id AS "computeTargetId",
      ct.name AS "computeTargetName",
      s.last_run_at AS "lastRunAt",
      s.next_run_at AS "nextRunAt",
      s.created_at AS "createdAt",
      s.updated_at AS "updatedAt",
      (
        SELECT COUNT(*)::int 
        FROM crawl_runs r 
        WHERE r.schedule_id = s.id
      ) AS "runsCount"
    FROM crawl_schedules s
    LEFT JOIN proxy_profiles pp ON pp.id = s.proxy_profile_id
    LEFT JOIN compute_targets ct ON ct.id = s.compute_target_id
    WHERE s.id = ${scheduleId}::uuid
    LIMIT 1
  `) as any[]

  if (!rows || rows.length === 0) return null
  const r = rows[0]

  return {
    id: r.id,
    projectId: r.projectId,
    spiderName: r.spiderName,
    name: r.name,
    cron: r.cron,
    timezone: r.timezone,
    spiderArgs: typeof r.spiderArgs === "string" ? JSON.parse(r.spiderArgs) : r.spiderArgs || {},
    maxRetries: Number(r.maxRetries || 0),
    timeoutSeconds: r.timeoutSeconds !== null ? Number(r.timeoutSeconds) : null,
    misfirePolicy: r.misfirePolicy,
    enabled: Boolean(r.enabled),
    proxyProfileId: r.proxyProfileId || null,
    proxyProfileName: r.proxyProfileName || null,
    computeTargetId: r.computeTargetId || null,
    computeTargetName: r.computeTargetName || null,
    runsCount: Number(r.runsCount || 0),
    lastRunAt: r.lastRunAt ? new Date(r.lastRunAt).toISOString() : null,
    nextRunAt: new Date(r.nextRunAt).toISOString(),
    createdAt: new Date(r.createdAt).toISOString(),
    updatedAt: new Date(r.updatedAt).toISOString(),
  }
}

export async function getSchedulesBySpider(
  projectId: string,
  spiderName: string
): Promise<CrawlSchedule[]> {
  const rows = (await db.sql`
    SELECT 
      s.id,
      s.project_id AS "projectId",
      s.spider_name AS "spiderName",
      s.name,
      s.cron,
      s.timezone,
      s.spider_args AS "spiderArgs",
      s.max_retries AS "maxRetries",
      s.timeout_seconds AS "timeoutSeconds",
      s.misfire_policy AS "misfirePolicy",
      s.enabled,
      s.proxy_profile_id AS "proxyProfileId",
      pp.name AS "proxyProfileName",
      s.compute_target_id AS "computeTargetId",
      ct.name AS "computeTargetName",
      s.last_run_at AS "lastRunAt",
      s.next_run_at AS "nextRunAt",
      s.created_at AS "createdAt",
      s.updated_at AS "updatedAt",
      (
        SELECT COUNT(*)::int 
        FROM crawl_runs r 
        WHERE r.schedule_id = s.id
      ) AS "runsCount"
    FROM crawl_schedules s
    LEFT JOIN proxy_profiles pp ON pp.id = s.proxy_profile_id
    LEFT JOIN compute_targets ct ON ct.id = s.compute_target_id
    WHERE s.project_id = ${projectId}::uuid AND s.spider_name = ${spiderName}
    ORDER BY s.created_at ASC
  `) as any[]

  return rows.map((r: any) => ({
    id: r.id,
    projectId: r.projectId,
    spiderName: r.spiderName,
    name: r.name,
    cron: r.cron,
    timezone: r.timezone,
    spiderArgs: typeof r.spiderArgs === "string" ? JSON.parse(r.spiderArgs) : r.spiderArgs || {},
    maxRetries: Number(r.maxRetries || 0),
    timeoutSeconds: r.timeoutSeconds !== null ? Number(r.timeoutSeconds) : null,
    misfirePolicy: r.misfirePolicy,
    enabled: Boolean(r.enabled),
    proxyProfileId: r.proxyProfileId || null,
    proxyProfileName: r.proxyProfileName || null,
    computeTargetId: r.computeTargetId || null,
    computeTargetName: r.computeTargetName || null,
    runsCount: Number(r.runsCount || 0),
    lastRunAt: r.lastRunAt ? new Date(r.lastRunAt).toISOString() : null,
    nextRunAt: new Date(r.nextRunAt).toISOString(),
    createdAt: new Date(r.createdAt).toISOString(),
    updatedAt: new Date(r.updatedAt).toISOString(),
  }))
}
