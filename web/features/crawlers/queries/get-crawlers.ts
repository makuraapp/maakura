import { db } from "@/lib/prisma"
import type { Crawler } from "../types"

export async function getCrawlersByProject(projectId: string): Promise<Crawler[]> {
  try {
    const rows = await db.sql<{
      id: string
      project_id: string
      name: string
      spider_name: string
      path: string
      enabled: boolean
      created_at: string
      updated_at: string
      runs_count: string | number
      latest_deployment_id: string | null
      latest_deployment_image: string | null
      latest_deployment_digest: string | null
      latest_deployment_commit: string | null
      latest_deployment_branch: string | null
      latest_deployment_status: string | null
      latest_deployment_created_at: string | null
    }>`
      SELECT
        c.id,
        c.project_id,
        c.name,
        c.spider_name,
        c.path,
        c.enabled,
        c.created_at,
        c.updated_at,
        COUNT(r.id) as runs_count,
        d.id as latest_deployment_id,
        d.image as latest_deployment_image,
        d.image_digest as latest_deployment_digest,
        d.git_commit as latest_deployment_commit,
        d.git_branch as latest_deployment_branch,
        d.status as latest_deployment_status,
        d.created_at as latest_deployment_created_at
      FROM crawlers c
      LEFT JOIN crawl_runs r ON r.project_id = c.project_id AND r.spider_name = c.spider_name
      LEFT JOIN LATERAL (
        SELECT id, image, image_digest, git_commit, git_branch, status, created_at
        FROM deployments
        WHERE crawler_id = c.id
        ORDER BY created_at DESC
        LIMIT 1
      ) d ON true
      WHERE c.project_id = ${projectId}::uuid
      GROUP BY
        c.id, c.project_id, c.name, c.spider_name, c.path, c.enabled, c.created_at, c.updated_at,
        d.id, d.image, d.image_digest, d.git_commit, d.git_branch, d.status, d.created_at
      ORDER BY c.name ASC
    `

    return rows.map((r) => ({
      id: r.id,
      projectId: r.project_id,
      name: r.name,
      spiderName: r.spider_name,
      path: r.path,
      enabled: r.enabled,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      runsCount: Number(r.runs_count || 0),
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
            createdAt: r.latest_deployment_created_at!,
          }
        : null,
    }))
  } catch (error) {
    console.error("Error in getCrawlersByProject:", error)
    return []
  }
}
