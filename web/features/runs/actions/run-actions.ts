"use server"

import { revalidatePath } from "next/cache"
import { db } from "@/lib/prisma"
import { requireActionPermission } from "@/lib/action-auth"
import { Permissions } from "@/lib/rbac"
import { runSpiderSchema } from "../schemas/run-schema"
import type { CreateRunInput } from "../types"
import { ZyteScrapyCloudClient } from "@/lib/zyte/client"
import { getRunById } from "../queries/get-runs"
import { notifyRunEvent } from "@/lib/notifications/dispatcher"
import { resolveProxyConfigForRun } from "@/features/proxies/queries/get-proxies"

export async function createRunAction(input: CreateRunInput) {
  try {
    const { error } = await requireActionPermission(Permissions.RUN_CREATE, input.projectId)
    if (error) return { success: false, error }

    const validated = runSpiderSchema.parse({
      projectId: input.projectId,
      deploymentId: input.deploymentId,
      storageId: input.storageId || undefined,
      outputFormat: input.outputFormat || undefined,
      spiderName: input.spiderName,
      spiderArgs: input.spiderArgs || {},
      cpuLimit: input.cpuLimit,
      memoryLimit: input.memoryLimit,
      timeoutSeconds: input.timeoutSeconds,
      proxyProfileId: input.proxyProfileId || undefined,
      computeTargetId: input.computeTargetId || undefined,
      skipDefaultCompute: input.skipDefaultCompute || undefined,
      proxyUrl: input.proxyUrl || undefined,
      proxyUrls: input.proxyUrls && input.proxyUrls.length > 0 ? input.proxyUrls : undefined,
      proxyRotationStrategy: input.proxyRotationStrategy || undefined,
      skipDefaultProxy: input.skipDefaultProxy || undefined,
    })

    // 1. Fetch project info to check provider (Docker vs Zyte Cloud)
    const projRows = await db.sql<{
      id: string
      name: string
      provider: string
      zyte_project_id: string | null
      default_storage_id: string | null
    }>`
      SELECT id, name, provider, zyte_project_id, default_storage_id
      FROM projects
      WHERE id = ${validated.projectId}::uuid
      LIMIT 1
    `

    if (projRows.length === 0) {
      return { success: false, error: "Project not found" }
    }

    const project = projRows[0]
    const resourceLimits: Record<string, any> = {}
    if (validated.cpuLimit) resourceLimits.cpu = validated.cpuLimit
    if (validated.memoryLimit) resourceLimits.memory = validated.memoryLimit

    let targetStorageId = validated.storageId || project.default_storage_id || null
    let outputFormat = validated.outputFormat || "JSONL"

    if (targetStorageId) {
      const storageRows = await db.sql<{ config: any }>`
        SELECT config FROM storages WHERE id = ${targetStorageId}::uuid LIMIT 1
      `
      if (storageRows.length > 0) {
        const cfg = typeof storageRows[0].config === "string" ? JSON.parse(storageRows[0].config) : storageRows[0].config || {}
        if (cfg.format) outputFormat = cfg.format
      }
    }

    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    const safeScheduleId = (validated.scheduleId && uuidRegex.test(validated.scheduleId)) ? validated.scheduleId : null
    const safeStorageId = (targetStorageId && uuidRegex.test(targetStorageId)) ? targetStorageId : null

    // 1b. Load default spider arguments, telemetry, proxy profile, and compute target configured on the spider
    let defaultSpiderArgs: Record<string, any> = {}
    let spiderTelemetryConfig: Record<string, any> = {}
    let spiderDefaultProxyProfileId: string | null = null
    let spiderDefaultComputeTargetId: string | null = null
    try {
      const crawlerRows = (await db.sql<{
        spider_args?: Record<string, any>
        telemetry_config?: Record<string, any>
        default_proxy_profile_id?: string | null
        default_compute_target_id?: string | null
      }>`
        SELECT spider_args, telemetry_config, default_proxy_profile_id, default_compute_target_id
        FROM crawlers
        WHERE project_id = ${validated.projectId}::uuid
          AND spider_name = ${validated.spiderName}
        LIMIT 1
      `) as any[]
      if (crawlerRows.length > 0) {
        if (crawlerRows[0].spider_args) defaultSpiderArgs = crawlerRows[0].spider_args
        if (crawlerRows[0].telemetry_config) spiderTelemetryConfig = crawlerRows[0].telemetry_config
        if (crawlerRows[0].default_proxy_profile_id) {
          spiderDefaultProxyProfileId = crawlerRows[0].default_proxy_profile_id
        }
        if (crawlerRows[0].default_compute_target_id) {
          spiderDefaultComputeTargetId = crawlerRows[0].default_compute_target_id
        }
      }
    } catch {
      // Ignore if table/col issue
    }

    // Resolve compute target: explicit > spider default (unless skipDefaultCompute)
    let resolvedComputeTargetId: string | null = null
    let resolvedProvider = "docker"
    const candidateComputeId =
      validated.computeTargetId || (!validated.skipDefaultCompute ? spiderDefaultComputeTargetId : null)
    if (candidateComputeId && uuidRegex.test(candidateComputeId)) {
      const ctRows = (await db.sql<{ id: string; type: string; enabled: boolean }>`
        SELECT id, type, enabled FROM compute_targets WHERE id = ${candidateComputeId}::uuid LIMIT 1
      `) as any[]
      if (ctRows.length > 0 && ctRows[0].enabled) {
        resolvedComputeTargetId = ctRows[0].id
        resolvedProvider = ctRows[0].type
      } else if (validated.computeTargetId) {
        return { success: false, error: "Selected compute target is not available or disabled." }
      }
    }

    // Resolve proxy config: explicit run selection > spider's default proxy profile (unless skipped)
    const hasExplicitProxy = Boolean(
      validated.proxyProfileId ||
        validated.proxyUrl ||
        (validated.proxyUrls && validated.proxyUrls.length > 0)
    )
    let resolvedProxyProfileId: string | null = null
    let proxyConfig: any = null
    if (hasExplicitProxy) {
      const resolved = await resolveProxyConfigForRun({
        proxyProfileId: validated.proxyProfileId,
        proxyUrl: validated.proxyUrl,
        proxyUrls: validated.proxyUrls,
        rotationStrategy: validated.proxyRotationStrategy,
      })
      resolvedProxyProfileId = resolved.proxyProfileId
      proxyConfig = resolved.proxyConfig
    } else if (!validated.skipDefaultProxy && spiderDefaultProxyProfileId) {
      try {
        const resolved = await resolveProxyConfigForRun({
          proxyProfileId: spiderDefaultProxyProfileId,
        })
        resolvedProxyProfileId = resolved.proxyProfileId
        proxyConfig = resolved.proxyConfig
      } catch {
        // Spider's default profile may have been disabled or deleted; fall back to direct
      }
    }
    const finalSpiderArgs = {
      ...defaultSpiderArgs,
      ...(validated.spiderArgs || {}),
      ...(Object.keys(spiderTelemetryConfig).length > 0 ? { _platform_telemetry: spiderTelemetryConfig } : {})
    }

    // If a workflowId is explicitly requested (e.g. from manual run with workflow toggle enabled)
    if (input.workflowId) {
      const { runWorkflowAction } = await import("@/features/workflows/actions/workflow-actions")
      const wfRes = await runWorkflowAction(input.workflowId, finalSpiderArgs)
      if (wfRes.success && wfRes.data) {
        return {
          success: true,
          runId: wfRes.data.id,
          data: { id: wfRes.data.id, spider_name: validated.spiderName, status: wfRes.data.status },
        }
      }
      return { success: false, error: wfRes.error }
    }

    // If an automated execution (e.g. SCHEDULE, API) triggers this spider, and it is the start step of an enabled workflow:
    if (validated.triggerType !== "MANUAL" && !input.skipWorkflow) {
      try {
        const { getWorkflowsForSpider } = await import("@/features/workflows/queries/workflow-queries")
        const matchingWfs = await getWorkflowsForSpider(validated.projectId, validated.spiderName)
        const startWf = matchingWfs.find((w) => w.isStartStep && w.enabled)
        if (startWf) {
          console.log(`[RunAction] Automated (${validated.triggerType}) run for spider "${validated.spiderName}" triggering workflow "${startWf.name}" (${startWf.id})`)
          const { runWorkflowAction } = await import("@/features/workflows/actions/workflow-actions")
          const wfRes = await runWorkflowAction(startWf.id, finalSpiderArgs)
          if (wfRes.success && wfRes.data) {
            return {
              success: true,
              runId: wfRes.data.id,
              data: { id: wfRes.data.id, spider_name: validated.spiderName, status: wfRes.data.status },
            }
          }
          return { success: false, error: wfRes.error }
        }
      } catch (wfErr) {
        console.warn("[RunAction] Failed checking workflow trigger for spider:", wfErr)
      }
    }

    // 2. Handle Zyte Scrapy Cloud Run
    if (project.provider === "zyte") {
      if (!project.zyte_project_id) {
        return {
          success: false,
          error: "Zyte Project ID is not configured on this project. Please configure it in project settings.",
        }
      }

      // Schedule job directly on Zyte Scrapy Cloud (always uses latest deployment on Zyte)
      const scheduleRes = await ZyteScrapyCloudClient.scheduleRun({
        projectId: project.zyte_project_id,
        spiderName: validated.spiderName,
        spiderArgs: finalSpiderArgs,
      })

      const jobId = scheduleRes.jobId
      const id = crypto.randomUUID()

      const inserted = await db.sql<{ id: string; spider_name: string; status: string }>`
        INSERT INTO crawl_runs (
          id,
          project_id,
          deployment_id,
          storage_id,
          schedule_id,
          trigger_type,
          provider,
          external_job_id,
          spider_name,
          status,
          container_id,
          started_at,
          retry_count,
          max_retries,
          resource_limits,
          proxy_profile_id,
          proxy_config,
          spider_args,
          timeout_seconds,
          output_format,
          item_count,
          created_at,
          updated_at
        )
        VALUES (
          ${id}::uuid,
          ${validated.projectId}::uuid,
          NULL,
          ${safeStorageId}::uuid,
          ${safeScheduleId}::uuid,
          ${validated.triggerType || "MANUAL"},
          'zyte',
          ${jobId},
          ${validated.spiderName},
          'RUNNING',
          ${jobId},
          NOW(),
          0,
          3,
          ${JSON.stringify(resourceLimits)}::jsonb,
          ${resolvedProxyProfileId}::uuid,
          ${proxyConfig ? JSON.stringify(proxyConfig) : null}::jsonb,
          ${JSON.stringify(finalSpiderArgs)}::jsonb,
          ${validated.timeoutSeconds ?? null},
          ${outputFormat},
          0,
          NOW(),
          NOW()
        )
        RETURNING id, spider_name, status
      `

      try {
        revalidatePath("/runs")
        revalidatePath(`/projects/${validated.projectId}`)
        revalidatePath("/")
      } catch {}

      notifyRunEvent(inserted[0].id, "run_started").catch((err) =>
        console.error(`[Notification] Failed to dispatch run_started for Zyte run ${inserted[0].id}:`, err)
      )

      return { success: true, runId: inserted[0].id, data: inserted[0] }
    }

    // 3. Handle Local Docker Execution Run
    let targetDeploymentId = (validated.deploymentId && uuidRegex.test(validated.deploymentId)) ? validated.deploymentId : null
    if (!targetDeploymentId) {
      const depRows = (await db.sql`
        SELECT d.id 
        FROM deployments d
        LEFT JOIN crawlers c ON c.id = d.crawler_id
        WHERE d.project_id = ${validated.projectId}::uuid 
          AND d.status = 'READY'
          AND (c.spider_name = ${validated.spiderName} OR d.crawler_id IS NULL)
        ORDER BY d.created_at DESC 
        LIMIT 1
      `) as any[]

      if (depRows.length === 0) {
        return {
          success: false,
          error: `No READY deployment found for spider "${validated.spiderName}". Please wait for the build to complete or deploy your crawler first.`,
        }
      }
      targetDeploymentId = depRows[0].id
    }

    // 3b. Validate that Docker image exists locally or in registry before queueing local Docker run
    // (Skip local daemon check for remote cloud targets like AWS ECS / GCP Cloud Run)
    if (!resolvedComputeTargetId) {
      const chosenDep = (await db.sql<{ id: string; image: string; image_digest: string | null; git_commit: string | null; version: string | null }>`
        SELECT id, image, image_digest, git_commit, version
        FROM deployments
        WHERE id = ${targetDeploymentId}::uuid
        LIMIT 1
      `) as any[]

      if (chosenDep.length > 0) {
        const { DockerImageService } = await import("@/lib/services/docker-image-service")
        const imageStatus = await DockerImageService.checkImage(chosenDep[0].image, chosenDep[0].image_digest)
        if (imageStatus.exists === false) {
          const depLabel = chosenDep[0].version || chosenDep[0].git_commit?.slice(0, 7) || chosenDep[0].id.slice(0, 8)
          return {
            success: false,
            error: `Docker image "${chosenDep[0].image}" (deployment ${depLabel}) was not found in local Docker daemon or connected registry. Please build or deploy the crawler first.`,
          }
        }
      }
    }

    const id = crypto.randomUUID()
    const inserted = await db.sql<{ id: string; spider_name: string; status: string }>`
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
        retry_count,
        max_retries,
        resource_limits,
        proxy_profile_id,
        compute_target_id,
        proxy_config,
        spider_args,
        timeout_seconds,
        output_format,
        item_count,
        created_at,
        updated_at
      )
      VALUES (
        ${id}::uuid,
        ${validated.projectId}::uuid,
        ${targetDeploymentId}::uuid,
        ${safeStorageId}::uuid,
        ${safeScheduleId}::uuid,
        ${validated.triggerType || "MANUAL"},
        ${resolvedProvider},
        ${validated.spiderName},
        'QUEUED',
        0,
        3,
        ${JSON.stringify(resourceLimits)}::jsonb,
        ${resolvedProxyProfileId}::uuid,
        ${resolvedComputeTargetId}::uuid,
        ${proxyConfig ? JSON.stringify(proxyConfig) : null}::jsonb,
        ${JSON.stringify(finalSpiderArgs)}::jsonb,
        ${validated.timeoutSeconds ?? null},
        ${outputFormat},
        0,
        NOW(),
        NOW()
      )
      RETURNING id, spider_name, status
    `

    try {
      revalidatePath("/runs")
      revalidatePath(`/projects/${validated.projectId}`)
      revalidatePath("/")
    } catch {}

    return { success: true, runId: inserted[0].id, data: inserted[0] }
  } catch (err: any) {
    console.error("createRunAction error:", err)
    return { success: false, error: err.message || "Failed to create crawl run" }
  }
}

export async function cancelRunAction(runId: string) {
  try {
    const decodedId = decodeURIComponent(runId)
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(decodedId)

    if (isUuid) {
      const runRows = await db.sql<{
        id: string
        project_id: string
        provider: string
        external_job_id: string | null
        zyte_project_id: string | null
      }>`
        SELECT r.id, r.project_id, r.provider, r.external_job_id, p.zyte_project_id
        FROM crawl_runs r
        JOIN projects p ON p.id = r.project_id
        WHERE r.id = ${decodedId}::uuid
        LIMIT 1
      `

      if (runRows.length === 0) {
        return { success: false, error: "Run not found" }
      }

      const { error } = await requireActionPermission(Permissions.RUN_STOP, runRows[0].project_id)
      if (error) return { success: false, error }

      if (runRows[0].provider === "zyte" && runRows[0].external_job_id && runRows[0].zyte_project_id) {
        try {
          await ZyteScrapyCloudClient.stopJob(runRows[0].zyte_project_id, runRows[0].external_job_id)
        } catch (err: any) {
          console.warn(`Failed to stop Zyte job ${runRows[0].external_job_id}:`, err)
        }
      }

      await db.sql<{ id: string; status: string }>`
        UPDATE crawl_runs
        SET
          status = 'CANCELLED',
          finished_at = NOW(),
          updated_at = NOW()
        WHERE id = ${decodedId}::uuid
          AND status IN ('QUEUED', 'STARTING', 'RUNNING')
      `
    } else {
      // Direct Zyte Job key (e.g. 876180/2/1)
      const zyteProjId = decodedId.split("/")[0]
      try {
        await ZyteScrapyCloudClient.stopJob(zyteProjId, decodedId)
      } catch (err: any) {
        console.warn(`Failed to stop direct Zyte job ${decodedId}:`, err)
      }
    }

    try {
      revalidatePath(`/runs/${decodedId}`)
      revalidatePath("/runs")
    } catch {}
    return { success: true }
  } catch (err: any) {
    console.error("cancelRunAction error:", err)
    return { success: false, error: err.message || "Failed to cancel run" }
  }
}

export async function rerunAction(runId: string) {
  try {
    const decodedId = decodeURIComponent(runId)
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(decodedId)

    if (isUuid) {
      const existing = await db.sql<{
        project_id: string
        deployment_id: string
        storage_id: string | null
        provider: string
        spider_name: string
        resource_limits: any
        proxy_config: any
        spider_args: any
        timeout_seconds: number | null
        output_format: string | null
      }>`
        SELECT
          project_id,
          deployment_id,
          storage_id,
          provider,
          spider_name,
          resource_limits,
          proxy_profile_id,
          proxy_config,
          spider_args,
          timeout_seconds,
          output_format
        FROM crawl_runs
        WHERE id = ${decodedId}::uuid
        LIMIT 1
      `

      if (existing.length > 0) {
        const prev = existing[0]
        const { error } = await requireActionPermission(Permissions.RUN_RETRY, prev.project_id)
        if (error) return { success: false, error }

        const id = crypto.randomUUID()

        const inserted = await db.sql<{ id: string }>`
          INSERT INTO crawl_runs (
            id,
            project_id,
            deployment_id,
            storage_id,
            trigger_type,
            provider,
            spider_name,
            status,
            retry_count,
            max_retries,
            resource_limits,
            proxy_config,
            spider_args,
            timeout_seconds,
            output_format,
            item_count,
            created_at,
            updated_at
          )
          VALUES (
            ${id}::uuid,
            ${prev.project_id}::uuid,
            ${prev.deployment_id}::uuid,
            ${prev.storage_id}::uuid,
            'MANUAL',
            ${prev.provider || 'docker'},
            ${prev.spider_name},
            'QUEUED',
            0,
            3,
            ${typeof prev.resource_limits === "string" ? prev.resource_limits : JSON.stringify(prev.resource_limits || {})}::jsonb,
            ${prev.proxy_config ? (typeof prev.proxy_config === "string" ? prev.proxy_config : JSON.stringify(prev.proxy_config)) : null}::jsonb,
            ${typeof prev.spider_args === "string" ? prev.spider_args : JSON.stringify(prev.spider_args || {})}::jsonb,
            ${prev.timeout_seconds || null},
            ${prev.output_format || "JSONL"},
            0,
            NOW(),
            NOW()
          )
          RETURNING id
        `

        try {
          revalidatePath("/runs")
          revalidatePath(`/projects/${prev.project_id}`)
          revalidatePath("/")
        } catch {}

        return { success: true, data: { id: inserted[0].id } }
      }
    }

    // Direct Zyte rerun or fallback via getRunById
    const run = await getRunById(decodedId)
    if (run) {
      const res = await createRunAction({
        projectId: run.projectId,
        spiderName: run.spiderName,
        spiderArgs: run.spiderArgs,
      })
      if (res.success && res.data) {
        return { success: true, data: { id: res.data.id } }
      }
      return { success: false, error: res.error || "Failed to rerun crawl" }
    }

    return { success: false, error: "Run not found" }
  } catch (err: any) {
    console.error("rerunAction error:", err)
    return { success: false, error: err.message || "Failed to re-run crawl" }
  }
}
