"use server"

import { revalidatePath } from "next/cache"
import { db } from "@/lib/prisma"
import { requireActionPermission } from "@/lib/action-auth"
import { Permissions } from "@/lib/rbac"
import { createRunAction } from "@/features/runs/actions/run-actions"
import { getProjectById } from "@/features/projects/queries/get-projects"
import { getScheduleById } from "../queries/get-schedules"
import { calculateNextRunDate, calculateNextRuns } from "../lib/cron-utils"
import type { ScheduleInput, SchedulePreviewResult } from "../types"

/**
 * Computes upcoming preview dates for a cron schedule.
 */
export async function previewScheduleAction(
  cronExpr: string,
  timezone: string = "UTC",
  count: number = 5,
  startDateStr?: string
): Promise<{ success: boolean; result?: SchedulePreviewResult; error?: string }> {
  try {
    const cleanCron = cronExpr.trim()
    const cleanTz = timezone.trim() || "UTC"
    const startDate = startDateStr ? new Date(startDateStr) : undefined
    const nextRuns = calculateNextRuns(cleanCron, cleanTz, count, startDate)

    return {
      success: true,
      result: {
        cron: cleanCron,
        timezone: cleanTz,
        nextRuns,
      },
    }
  } catch (err: any) {
    return {
      success: false,
      error: `Invalid cron expression or timezone: ${err.message}`,
    }
  }
}

/**
 * Creates a new crawl schedule.
 */
export async function createScheduleAction(
  projectId: string,
  data: ScheduleInput
) {
  try {
    const { error } = await requireActionPermission(Permissions.SCHEDULE_CREATE, projectId)
    if (error) return { success: false, error }

    const project = await getProjectById(projectId)
    if (!project) {
      return { success: false, error: "Project not found" }
    }

    const cronExpr = data.cron.trim()
    const tz = data.timezone?.trim() || "UTC"
    const nextRunAt = data.nextRunAt
      ? new Date(data.nextRunAt)
      : calculateNextRunDate(cronExpr, tz)

    const spiderArgsJson = JSON.stringify(data.spiderArgs || {})
    const maxRetries = data.maxRetries !== undefined && data.maxRetries !== null ? Number(data.maxRetries) || 0 : 0
    const timeoutSeconds =
      data.timeoutSeconds !== undefined && data.timeoutSeconds !== null
        ? Number(data.timeoutSeconds) || null
        : null

    // Sync to Zyte Scrapy Cloud if Zyte project
    if (project.provider === "zyte" && project.zyteProjectId) {
      try {
        const parts = cronExpr.split(/\s+/)
        const minute = parts[0] || "0"
        const hour = parts[1] || "*"
        const dom = parts[2] || "*"
        const mon = parts[3] || "*"
        const dow = parts[4] || "*"

        const { ZyteScrapyCloudClient } = await import("@/lib/zyte/client")
        await ZyteScrapyCloudClient.savePeriodicJob(project.zyteProjectId, {
          month: mon,
          day: dow,
          dayofmonth: dom,
          hour: hour,
          minutes_shift: minute === "*" ? "0" : minute,
          disabled: !(data.enabled ?? true),
          description: data.name,
          spiders: [
            {
              name: data.spiderName,
              priority: 2,
              spider_args: data.spiderArgs || {},
            },
          ],
        })
      } catch (zyteErr: any) {
        console.error("Failed to sync periodic job to Zyte Cloud:", zyteErr)
      }
    }

    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    const safeProxyProfileId =
      data.proxyProfileId && uuidRegex.test(data.proxyProfileId) ? data.proxyProfileId : null
    const safeComputeTargetId =
      data.computeTargetId && uuidRegex.test(data.computeTargetId) ? data.computeTargetId : null

    const id = crypto.randomUUID()
    const rows = (await db.sql`
      INSERT INTO crawl_schedules (
        id,
        project_id,
        spider_name,
        name,
        cron,
        timezone,
        spider_args,
        max_retries,
        timeout_seconds,
        misfire_policy,
        enabled,
        proxy_profile_id,
        compute_target_id,
        next_run_at,
        created_at,
        updated_at
      )
      VALUES (
        ${id}::uuid,
        ${projectId}::uuid,
        ${data.spiderName},
        ${data.name},
        ${cronExpr},
        ${tz},
        ${spiderArgsJson}::jsonb,
        ${maxRetries},
        ${timeoutSeconds},
        ${data.misfirePolicy || "RUN_ONCE"},
        ${data.enabled ?? true},
        ${safeProxyProfileId}::uuid,
        ${safeComputeTargetId}::uuid,
        ${nextRunAt.toISOString()}::timestamptz,
        NOW(),
        NOW()
      )
      RETURNING id
    `) as any[]

    revalidatePath(`/projects/${projectId}`)
    return { success: true, scheduleId: rows[0].id }
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to create schedule" }
  }
}

/**
 * Updates an existing crawl schedule.
 */
export async function updateScheduleAction(
  scheduleId: string,
  projectId: string,
  data: Partial<ScheduleInput>
) {
  try {
    const { error } = await requireActionPermission(Permissions.SCHEDULE_UPDATE, projectId)
    if (error) return { success: false, error }

    const current = await getScheduleById(scheduleId)
    if (!current) {
      return { success: false, error: "Schedule not found" }
    }

    const project = await getProjectById(projectId)
    const cronExpr = data.cron !== undefined ? data.cron.trim() : current.cron
    const tz = data.timezone !== undefined ? data.timezone.trim() : current.timezone
    const enabled = data.enabled !== undefined ? data.enabled : current.enabled
    const name = data.name !== undefined ? data.name : current.name
    const spiderName = data.spiderName !== undefined ? data.spiderName : current.spiderName
    const maxRetries =
      data.maxRetries !== undefined && data.maxRetries !== null ? Number(data.maxRetries) || 0 : current.maxRetries
    const timeoutSeconds =
      data.timeoutSeconds !== undefined
        ? data.timeoutSeconds !== null
          ? Number(data.timeoutSeconds) || null
          : null
        : current.timeoutSeconds
    const misfirePolicy =
      data.misfirePolicy !== undefined ? data.misfirePolicy : current.misfirePolicy
    const spiderArgs =
      data.spiderArgs !== undefined ? data.spiderArgs : current.spiderArgs
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    const rawProxyProfileId =
      data.proxyProfileId !== undefined ? data.proxyProfileId : current.proxyProfileId
    const safeProxyProfileId =
      rawProxyProfileId && uuidRegex.test(rawProxyProfileId) ? rawProxyProfileId : null
    const rawComputeTargetId =
      data.computeTargetId !== undefined ? data.computeTargetId : current.computeTargetId
    const safeComputeTargetId =
      rawComputeTargetId && uuidRegex.test(rawComputeTargetId) ? rawComputeTargetId : null

    if (project && project.provider === "zyte" && project.zyteProjectId) {
      try {
        const parts = cronExpr.split(/\s+/)
        const minute = parts[0] || "0"
        const hour = parts[1] || "*"
        const dom = parts[2] || "*"
        const mon = parts[3] || "*"
        const dow = parts[4] || "*"

        const { ZyteScrapyCloudClient } = await import("@/lib/zyte/client")
        await ZyteScrapyCloudClient.savePeriodicJob(project.zyteProjectId, {
          month: mon,
          day: dow,
          dayofmonth: dom,
          hour: hour,
          minutes_shift: minute === "*" ? "0" : minute,
          disabled: !enabled,
          description: name,
          spiders: [
            {
              name: spiderName,
              priority: 2,
              spider_args: spiderArgs || {},
            },
          ],
        })
      } catch (zyteErr: any) {
        console.error("Failed to sync updated periodic job to Zyte:", zyteErr)
      }
    }

    // Recalculate nextRunAt if cron, timezone, or enabled state changed
    let nextRunAt = new Date(current.nextRunAt)
    if (data.nextRunAt) {
      nextRunAt = new Date(data.nextRunAt)
    } else if (data.cron !== undefined || data.timezone !== undefined || (data.enabled && !current.enabled)) {
      nextRunAt = calculateNextRunDate(cronExpr, tz)
    }

    const spiderArgsJson = JSON.stringify(spiderArgs)

    await db.sql`
      UPDATE crawl_schedules
      SET
        name = ${name},
        spider_name = ${spiderName},
        cron = ${cronExpr},
        timezone = ${tz},
        spider_args = ${spiderArgsJson}::jsonb,
        max_retries = ${maxRetries},
        timeout_seconds = ${timeoutSeconds},
        misfire_policy = ${misfirePolicy},
        enabled = ${enabled},
        proxy_profile_id = ${safeProxyProfileId}::uuid,
        compute_target_id = ${safeComputeTargetId}::uuid,
        next_run_at = ${nextRunAt.toISOString()}::timestamptz,
        updated_at = NOW()
      WHERE id = ${scheduleId}::uuid
    `

    revalidatePath(`/projects/${projectId}`)
    return { success: true }
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to update schedule" }
  }
}

/**
 * Enables or disables a schedule.
 */
export async function toggleScheduleAction(
  scheduleId: string,
  enabled: boolean,
  projectId: string
) {
  try {
    const perm = enabled ? Permissions.SCHEDULE_ENABLE : Permissions.SCHEDULE_DISABLE
    const { error } = await requireActionPermission(perm, projectId)
    if (error) return { success: false, error }

    const project = await getProjectById(projectId)
    if (project && project.provider === "zyte" && project.zyteProjectId) {
      try {
        const { ZyteScrapyCloudClient } = await import("@/lib/zyte/client")
        await ZyteScrapyCloudClient.savePeriodicJob(project.zyteProjectId, {
          id: parseInt(scheduleId, 10) || null,
          disabled: !enabled,
        })
      } catch (zyteErr: any) {
        console.error("Failed to toggle periodic job on Zyte:", zyteErr)
      }
    }

    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    if (uuidRegex.test(scheduleId)) {
      const current = await getScheduleById(scheduleId)
      let nextRunAt = current ? new Date(current.nextRunAt) : new Date()
      if (enabled && current) {
        nextRunAt = calculateNextRunDate(current.cron, current.timezone)
      }

      await db.sql`
        UPDATE crawl_schedules
        SET 
          enabled = ${enabled},
          next_run_at = ${nextRunAt.toISOString()}::timestamptz,
          updated_at = NOW()
        WHERE id = ${scheduleId}::uuid
      `
    }

    revalidatePath(`/projects/${projectId}`)
    revalidatePath(`/projects/${projectId}/schedules`)
    return { success: true }
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to toggle schedule" }
  }
}

/**
 * Deletes a crawl schedule.
 */
export async function deleteScheduleAction(scheduleId: string, projectId: string) {
  try {
    const { error } = await requireActionPermission(Permissions.SCHEDULE_DELETE, projectId)
    if (error) return { success: false, error }

    const project = await getProjectById(projectId)
    if (project && project.provider === "zyte" && project.zyteProjectId) {
      try {
        const { ZyteScrapyCloudClient } = await import("@/lib/zyte/client")
        await ZyteScrapyCloudClient.deletePeriodicJob(project.zyteProjectId, scheduleId)
      } catch (zyteErr: any) {
        console.error("Failed to delete periodic job from Zyte Cloud:", zyteErr)
      }
    }

    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    if (uuidRegex.test(scheduleId)) {
      await db.sql`
        DELETE FROM crawl_schedules
        WHERE id = ${scheduleId}::uuid AND project_id = ${projectId}::uuid
      `
    } else {
      await db.sql`
        DELETE FROM crawl_schedules
        WHERE project_id = ${projectId}::uuid
          AND (name ILIKE '%' || ${scheduleId} || '%' OR id::text = ${scheduleId})
      `
    }

    revalidatePath(`/projects/${projectId}`)
    revalidatePath(`/projects/${projectId}/schedules`)
    return { success: true }
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to delete schedule" }
  }
}

/**
 * Triggers an immediate execution for a scheduled spider without altering the scheduled nextRunAt.
 */
export async function runScheduleNowAction(scheduleId: string, projectId: string) {
  try {
    const { error } = await requireActionPermission(Permissions.RUN_CREATE, projectId)
    if (error) return { success: false, error }

    const schedule = await getScheduleById(scheduleId)
    if (!schedule) {
      return { success: false, error: "Schedule not found" }
    }

    const project = await getProjectById(projectId)
    const isZyte = project?.provider === "zyte"

    let deploymentId: string | undefined = undefined

    if (!isZyte) {
      // Find latest ready deployment for spider
      const deploymentRows = (await db.sql`
        SELECT d.id 
        FROM deployments d
        LEFT JOIN crawlers c ON d.crawler_id = c.id
        WHERE d.project_id = ${projectId}::uuid 
          AND d.status = 'READY'
          AND (c.spider_name = ${schedule.spiderName} OR d.crawler_id IS NULL)
        ORDER BY d.created_at DESC 
        LIMIT 1
      `) as any[]

      if (deploymentRows.length === 0) {
        return {
          success: false,
          error: `No READY deployment found for spider "${schedule.spiderName}". Please build or deploy your crawler first.`,
        }
      }

      deploymentId = deploymentRows[0].id
    }

    // Create run with trigger_type='MANUAL' (does NOT modify schedule.next_run_at)
    const runResult = await createRunAction({
      projectId,
      deploymentId,
      spiderName: schedule.spiderName,
      spiderArgs: schedule.spiderArgs,
      maxRetries: schedule.maxRetries,
      timeoutSeconds: schedule.timeoutSeconds,
      proxyProfileId: schedule.proxyProfileId || undefined,
      computeTargetId: schedule.computeTargetId || undefined,
    })

    if (!runResult.success) {
      return { success: false, error: runResult.error || "Failed to create run" }
    }

    revalidatePath(`/projects/${projectId}`)
    return { success: true, runId: runResult.runId }
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to execute spider immediately" }
  }
}
