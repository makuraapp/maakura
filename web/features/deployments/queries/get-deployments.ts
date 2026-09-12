import { db } from "@/lib/prisma"
import { formatDeploymentVersion } from "../lib/version"
import type { CreateDeploymentInput, Deployment } from "../types"

export async function getDeployments(projectId?: string): Promise<Deployment[]> {
  try {
    if (projectId) {
      const proj = (await db.sql<{ provider: string; zyte_project_id: string | null }>`
        SELECT provider, zyte_project_id FROM projects WHERE id = ${projectId}::uuid LIMIT 1
      `)[0]

      if (proj && proj.provider === "zyte" && proj.zyte_project_id) {
        try {
          const { ZyteScrapyCloudClient } = await import("@/lib/zyte/client")
          const zyteDeps = await ZyteScrapyCloudClient.getProjectDeploymentsV2(proj.zyte_project_id)
          if (zyteDeps.results.length > 0) {
            return zyteDeps.results.map((d, index) => ({
              id: String(d.id),
              projectId: projectId,
              crawlerId: null,
              crawlerName: null,
              spiderName: null,
              image: `zyte/${d.stack || "scrapy-cloud"}`,
              imageDigest: null,
              gitCommit: d.version || null,
              gitBranch: "main",
              status: d.state === "success" ? "READY" : d.state === "failed" ? "FAILED" : "BUILDING",
              buildLogs: `Zyte Scrapy Cloud deployment #${d.deploy_id}\nStack: ${d.stack}\nSource: ${d.source}\nStatus: ${d.state}`,
              error: d.state === "failed" ? "Zyte deployment failed" : null,
              metadata: { deployId: d.deploy_id, stack: d.stack, source: d.source, spidersCount: d.spiders_count },
              buildStartedAt: d.created_at,
              buildFinishedAt: d.created_at,
              createdAt: d.created_at,
              updatedAt: d.created_at,
              runsCount: 0,
              versionSeq: d.deploy_id || (zyteDeps.results.length - index),
              version: d.version || `v${d.deploy_id || index + 1}`,
              isLatest: index === 0,
            }))
          }
        } catch (e) {
          console.warn("Could not fetch Zyte deployments for getDeployments:", e)
        }
      }
    }

    const rows = (await db.sql`
      SELECT * FROM (
        SELECT
          d.id,
          d.project_id,
          d.crawler_id,
          c.name as crawler_name,
          c.spider_name as spider_name,
          d.image,
          d.image_digest,
          d.git_commit,
          d.git_branch,
          d.status,
          d.build_logs,
          d.error,
          d.metadata,
          d.build_started_at,
          d.build_finished_at,
          d.created_at,
          d.updated_at,
          COUNT(r.id) as runs_count,
          ROW_NUMBER() OVER (
            PARTITION BY d.project_id, COALESCE(d.crawler_id::text, 'project-' || d.project_id::text)
            ORDER BY d.created_at ASC, d.id ASC
          ) as version_seq
        FROM deployments d
        LEFT JOIN crawlers c ON c.id = d.crawler_id
        LEFT JOIN crawl_runs r ON r.deployment_id = d.id
        WHERE (${projectId || null}::uuid IS NULL OR d.project_id = ${projectId || null}::uuid)
        GROUP BY d.id, d.project_id, d.crawler_id, c.name, c.spider_name, d.image, d.image_digest, d.git_commit, d.git_branch, d.status, d.build_logs, d.error, d.metadata, d.build_started_at, d.build_finished_at, d.created_at, d.updated_at
      ) q
      ORDER BY q.created_at DESC
    `) as any[]

    const list: Deployment[] = rows.map((d) => ({
      id: d.id,
      projectId: d.project_id,
      crawlerId: d.crawler_id,
      crawlerName: d.crawler_name || null,
      spiderName: d.spider_name || null,
      image: d.image,
      imageDigest: d.image_digest,
      gitCommit: d.git_commit,
      gitBranch: d.git_branch,
      status: d.status,
      buildLogs: d.build_logs,
      error: d.error,
      metadata: typeof d.metadata === "string" ? JSON.parse(d.metadata) : d.metadata || {},
      buildStartedAt: d.build_started_at ? new Date(d.build_started_at).toISOString() : null,
      buildFinishedAt: d.build_finished_at ? new Date(d.build_finished_at).toISOString() : null,
      createdAt: new Date(d.created_at).toISOString(),
      updatedAt: d.updated_at ? new Date(d.updated_at).toISOString() : new Date(d.created_at).toISOString(),
      runsCount: Number(d.runs_count || 0),
      versionSeq: Number(d.version_seq || 0),
      version: formatDeploymentVersion(Number(d.version_seq || 1)),
    }))

    // Newest deployment per spider (list is sorted newest-first)
    const seen = new Set<string>()
    for (const d of list) {
      const key = d.crawlerId || `project-${d.projectId}`
      d.isLatest = !seen.has(key)
      seen.add(key)
    }

    return list
  } catch (error) {
    console.error(`Error in getDeployments:`, error)
    return []
  }
}

export async function getDeploymentsByProject(projectId: string): Promise<Deployment[]> {
  return getDeployments(projectId)
}

export async function getDeploymentById(id: string): Promise<Deployment | null> {
  try {
    const rows = (await db.sql`
      SELECT * FROM (
        SELECT
          d.id,
          d.project_id,
          d.crawler_id,
          c.name as crawler_name,
          c.spider_name as spider_name,
          d.image,
          d.image_digest,
          d.git_commit,
          d.git_branch,
          d.status,
          d.build_logs,
          d.error,
          d.metadata,
          d.build_started_at,
          d.build_finished_at,
          d.created_at,
          d.updated_at,
          COUNT(r.id) as runs_count,
          ROW_NUMBER() OVER (
            PARTITION BY d.project_id, COALESCE(d.crawler_id::text, 'project-' || d.project_id::text)
            ORDER BY d.created_at ASC, d.id ASC
          ) as version_seq
        FROM deployments d
        LEFT JOIN crawlers c ON c.id = d.crawler_id
        LEFT JOIN crawl_runs r ON r.deployment_id = d.id
        WHERE d.project_id = (SELECT project_id FROM deployments WHERE id = ${id}::uuid)
        GROUP BY d.id, d.project_id, d.crawler_id, c.name, c.spider_name, d.image, d.image_digest, d.git_commit, d.git_branch, d.status, d.build_logs, d.error, d.metadata, d.build_started_at, d.build_finished_at, d.created_at, d.updated_at
      ) q
      WHERE q.id = ${id}::uuid
      LIMIT 1
    `) as any[]

    if (!rows || rows.length === 0) return null
    const d = rows[0]

    // Latest = no newer deployment in the same spider/project scope
    const newerRows = (await db.sql`
      SELECT 1 FROM deployments d2
      WHERE d2.project_id = ${d.project_id}::uuid
        AND COALESCE(d2.crawler_id::text, 'project-' || d2.project_id::text)
          = COALESCE(${d.crawler_id}::text, 'project-' || ${d.project_id}::text)
        AND (d2.created_at > ${d.created_at}::timestamptz
             OR (d2.created_at = ${d.created_at}::timestamptz AND d2.id > ${d.id}::uuid))
      LIMIT 1
    `) as any[]

    return {
      id: d.id,
      projectId: d.project_id,
      crawlerId: d.crawler_id,
      crawlerName: d.crawler_name || null,
      spiderName: d.spider_name || null,
      image: d.image,
      imageDigest: d.image_digest,
      gitCommit: d.git_commit,
      gitBranch: d.git_branch,
      status: d.status,
      buildLogs: d.build_logs,
      error: d.error,
      metadata: typeof d.metadata === "string" ? JSON.parse(d.metadata) : d.metadata || {},
      buildStartedAt: d.build_started_at ? new Date(d.build_started_at).toISOString() : null,
      buildFinishedAt: d.build_finished_at ? new Date(d.build_finished_at).toISOString() : null,
      createdAt: new Date(d.created_at).toISOString(),
      updatedAt: d.updated_at ? new Date(d.updated_at).toISOString() : new Date(d.created_at).toISOString(),
      runsCount: Number(d.runs_count || 0),
      versionSeq: Number(d.version_seq || 0),
      version: formatDeploymentVersion(Number(d.version_seq || 1)),
      isLatest: newerRows.length === 0,
    }
  } catch (error) {
    console.error(`Error in getDeploymentById(${id}):`, error)
    return null
  }
}

export async function getLatestReadyDeployment(
  projectId: string,
  spiderName?: string
): Promise<Deployment | null> {
  try {
    const rows = (await db.sql`
      SELECT
        d.id,
        d.project_id,
        d.crawler_id,
        c.name as crawler_name,
        c.spider_name as spider_name,
        d.image,
        d.image_digest,
        d.git_commit,
        d.git_branch,
        d.status,
        d.build_logs,
        d.error,
        d.metadata,
        d.build_started_at,
        d.build_finished_at,
        d.created_at,
        d.updated_at,
        ROW_NUMBER() OVER (
          PARTITION BY d.project_id, COALESCE(d.crawler_id::text, 'project-' || d.project_id::text)
          ORDER BY d.created_at ASC, d.id ASC
        ) as version_seq
      FROM deployments d
      LEFT JOIN crawlers c ON c.id = d.crawler_id
      WHERE d.project_id = ${projectId}::uuid
        AND d.status = 'READY'
        AND (${spiderName || null}::text IS NULL OR c.spider_name = ${spiderName || null} OR d.crawler_id IS NULL)
      ORDER BY d.created_at DESC
      LIMIT 1
    `) as any[]

    if (!rows || rows.length === 0) return null
    const d = rows[0]
    return {
      id: d.id,
      projectId: d.project_id,
      crawlerId: d.crawler_id,
      crawlerName: d.crawler_name || null,
      spiderName: d.spider_name || null,
      image: d.image,
      imageDigest: d.image_digest,
      gitCommit: d.git_commit,
      gitBranch: d.git_branch,
      status: d.status,
      buildLogs: d.build_logs,
      error: d.error,
      metadata: typeof d.metadata === "string" ? JSON.parse(d.metadata) : d.metadata || {},
      buildStartedAt: d.build_started_at ? new Date(d.build_started_at).toISOString() : null,
      buildFinishedAt: d.build_finished_at ? new Date(d.build_finished_at).toISOString() : null,
      createdAt: new Date(d.created_at).toISOString(),
      updatedAt: d.updated_at ? new Date(d.updated_at).toISOString() : new Date(d.created_at).toISOString(),
      versionSeq: Number(d.version_seq || 0),
      version: formatDeploymentVersion(Number(d.version_seq || 1)),
      isLatest: true,
    }
  } catch (error) {
    console.error(`Error in getLatestReadyDeployment:`, error)
    return null
  }
}
