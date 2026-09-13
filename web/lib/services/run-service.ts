import { db } from "@/lib/prisma"
import { getRuns, getRunById, getRunLogs, getRunItems, getRunStats } from "@/features/runs/queries/get-runs"
import type { CreateRunInput, RunFilters } from "@/features/runs/types"

export class RunService {
  static async list(filters: RunFilters = {}) {
    return getRuns(filters)
  }

  static async getById(id: string) {
    return getRunById(id)
  }

  static async getLogs(id: string, limit = 500, afterId?: number) {
    return getRunLogs(id, limit, afterId)
  }

  static async getItems(id: string, limit = 100, offset = 0) {
    return getRunItems(id, limit, offset)
  }

  static async getStats(id: string) {
    return getRunStats(id)
  }

  static async create(input: CreateRunInput) {
    const id = crypto.randomUUID()
    const projectId = input.projectId
    const deploymentId = input.deploymentId
    const spiderName = input.spiderName.trim()
    let defaultSpiderArgs: Record<string, any> = {}
    try {
      const crawlerRows = (await db.sql<{ spider_args?: Record<string, any> }>`
        SELECT spider_args FROM crawlers WHERE project_id = ${projectId}::uuid AND spider_name = ${spiderName} LIMIT 1
      `) as any[]
      if (crawlerRows.length > 0 && crawlerRows[0].spider_args) {
        defaultSpiderArgs = crawlerRows[0].spider_args
      }
    } catch {}
    const spiderArgs = { ...defaultSpiderArgs, ...(input.spiderArgs || {}) }
    const resourceLimits = input.resourceLimits || { cpu: 1, memory: "512m" }
    const timeoutSeconds = input.timeoutSeconds ?? 1800
    const proxyConfig = input.proxyConfig || null

    // 1. Validate project existence
    const project = await db.sql<{ id: string }>`
      SELECT id FROM projects WHERE id = ${projectId}::uuid LIMIT 1
    `
    if (project.length === 0) {
      throw new Error(`Project "${projectId}" not found`)
    }

    // 2. Validate deployment existence and project association
    const deployment = await db.sql<{ id: string }>`
      SELECT id FROM deployments WHERE id = ${deploymentId}::uuid AND project_id = ${projectId}::uuid LIMIT 1
    `
    if (deployment.length === 0) {
      throw new Error(`Deployment "${deploymentId}" not found for this project`)
    }

    // 3. Insert CrawlRun with QUEUED status for Python Worker pickup
    await db.sql`
      INSERT INTO crawl_runs (
        id,
        project_id,
        deployment_id,
        trigger_type,
        provider,
        spider_name,
        status,
        spider_args,
        resource_limits,
        timeout_seconds,
        proxy_config,
        retry_count,
        max_retries,
        item_count,
        created_at,
        updated_at
      ) VALUES (
        ${id}::uuid,
        ${projectId}::uuid,
        ${deploymentId}::uuid,
        'MANUAL',
        'docker',
        ${spiderName},
        'QUEUED',
        ${JSON.stringify(spiderArgs)}::jsonb,
        ${JSON.stringify(resourceLimits)}::jsonb,
        ${timeoutSeconds},
        ${proxyConfig ? JSON.stringify(proxyConfig) : null}::jsonb,
        0,
        3,
        0,
        NOW(),
        NOW()
      )
    `

    return getRunById(id)
  }

  static async updateStatus(
    id: string,
    status: string,
    opts: { error?: string; itemCount?: number; finishedAt?: Date } = {}
  ) {
    const finishedClause = opts.finishedAt ? opts.finishedAt : status !== "QUEUED" && status !== "STARTING" && status !== "RUNNING" ? new Date() : null

    await db.sql`
      UPDATE crawl_runs
      SET
        status = ${status},
        error = ${opts.error || null},
        item_count = ${opts.itemCount ?? 0},
        finished_at = ${finishedClause},
        updated_at = NOW()
      WHERE id = ${id}::uuid
    `

    return getRunById(id)
  }

  static async cancel(id: string) {
    const run = await getRunById(id)
    if (!run) {
      throw new Error(`Run "${id}" not found`)
    }

    if (run.status === "QUEUED" || run.status === "STARTING" || run.status === "RUNNING") {
      await db.sql`
        UPDATE crawl_runs
        SET status = 'CANCELLED', finished_at = NOW(), updated_at = NOW()
        WHERE id = ${id}::uuid
      `
    }

    return getRunById(id)
  }

  static async rerun(id: string) {
    const run = await getRunById(id)
    if (!run) {
      throw new Error(`Run "${id}" not found`)
    }

    return this.create({
      projectId: run.projectId,
      deploymentId: run.deploymentId,
      spiderName: run.spiderName,
      spiderArgs: run.spiderArgs,
      resourceLimits: run.resourceLimits,
      timeoutSeconds: run.timeoutSeconds ?? 1800,
      proxyConfig: run.proxyConfig || undefined,
    })
  }
}
