"use server"

import { revalidatePath } from "next/cache"
import { db } from "@/lib/prisma"
import { requireActionPermission } from "@/lib/action-auth"
import { Permissions } from "@/lib/rbac"
import { BuildService } from "@/lib/services/build-service"
import { getInstallationAccessToken } from "@/lib/github/app-auth"
import type { DiscoveredCrawler } from "@/lib/github/crawler-discovery"

export interface RepositoryCommit {
  sha: string
  shortSha: string
  message: string
  author: string
  date: string
}

/**
 * Lists recent commits of the project's connected GitHub repository,
 * used to let users pick a commit when deploying from the site.
 */
export async function listCrawlerCommitsAction(
  crawlerId: string,
  projectId: string
): Promise<{ success: boolean; commits?: RepositoryCommit[]; branch?: string; error?: string }> {
  try {
    const { error } = await requireActionPermission(Permissions.SPIDER_VIEW, projectId)
    if (error) return { success: false, error }

    const rows = (await db.sql`
      SELECT
        r.owner as repo_owner,
        r.name as repo_name,
        r.installation_id as repo_installation_id,
        COALESCE(p.branch, r.default_branch, 'main') as branch
      FROM crawlers c
      JOIN projects p ON p.id = c.project_id
      JOIN github_repositories r ON r.id = p.github_repository_id
      WHERE c.id = ${crawlerId}::uuid AND p.id = ${projectId}::uuid
      LIMIT 1
    `) as any[]

    if (rows.length === 0) {
      return { success: false, error: "No connected GitHub repository for this crawler" }
    }

    const info = rows[0]
    const token = await getInstallationAccessToken(info.repo_installation_id)

    const res = await fetch(
      `https://api.github.com/repos/${info.repo_owner}/${info.repo_name}/commits?sha=${encodeURIComponent(info.branch)}&per_page=15`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github+json",
          "User-Agent": "Scrapy-Platform-App",
        },
      }
    )

    if (!res.ok) {
      return { success: false, error: `Failed to fetch commits (HTTP ${res.status})` }
    }

    const data: any[] = await res.json()
    const commits: RepositoryCommit[] = (Array.isArray(data) ? data : []).map((c) => ({
      sha: c.sha,
      shortSha: c.sha.slice(0, 7),
      message: (c.commit?.message || "").split("\n")[0] || "(no message)",
      author: c.commit?.author?.name || c.author?.login || "unknown",
      date: c.commit?.author?.date || "",
    }))

    return { success: true, commits, branch: info.branch }
  } catch (err: any) {
    console.error("listCrawlerCommitsAction error:", err)
    return { success: false, error: err.message || "Failed to list commits" }
  }
}

export async function addCrawlersToProjectAction(
  projectId: string,
  crawlers: { name: string; spiderName: string; path: string }[],
  githubRepositoryId?: string
) {
  try {
    const { error } = await requireActionPermission(Permissions.SPIDER_CREATE, projectId)
    if (error) return { success: false, error }

    if (githubRepositoryId) {
      await db.sql`
        UPDATE projects
        SET github_repository_id = ${githubRepositoryId}::uuid, updated_at = NOW()
        WHERE id = ${projectId}::uuid
      `
    }

    for (const c of crawlers) {
      const id = crypto.randomUUID()
      await db.sql`
        INSERT INTO crawlers (id, project_id, name, spider_name, path, enabled, created_at, updated_at)
        VALUES (${id}::uuid, ${projectId}::uuid, ${c.name}, ${c.spiderName}, ${c.path}, true, NOW(), NOW())
        ON CONFLICT (project_id, spider_name) DO UPDATE
        SET name = EXCLUDED.name, path = EXCLUDED.path, enabled = true, updated_at = NOW()
      `
    }

    try {
      revalidatePath(`/projects/${projectId}`)
      revalidatePath(`/projects/${projectId}/settings`)
      revalidatePath("/projects")
    } catch {}

    return { success: true }
  } catch (err: any) {
    console.error("addCrawlersToProjectAction error:", err)
    return { success: false, error: err.message || "Failed to add crawlers" }
  }
}

export async function toggleCrawlerEnabledAction(crawlerId: string, enabled: boolean, projectId: string) {
  try {
    const { error } = await requireActionPermission(Permissions.SPIDER_UPDATE, projectId)
    if (error) return { success: false, error }

    await db.sql`
      UPDATE crawlers
      SET enabled = ${enabled}, updated_at = NOW()
      WHERE id = ${crawlerId}::uuid
    `

    try {
      revalidatePath(`/projects/${projectId}`)
      revalidatePath(`/projects/${projectId}/settings`)
    } catch {}

    return { success: true }
  } catch (err: any) {
    console.error("toggleCrawlerEnabledAction error:", err)
    return { success: false, error: err.message || "Failed to update crawler status" }
  }
}

export async function deleteCrawlerAction(crawlerId: string, projectId: string) {
  try {
    const { error } = await requireActionPermission(Permissions.SPIDER_DELETE, projectId)
    if (error) return { success: false, error }

    await db.sql`DELETE FROM crawlers WHERE id = ${crawlerId}::uuid`

    try {
      revalidatePath(`/projects/${projectId}`)
      revalidatePath(`/projects/${projectId}/settings`)
    } catch {}

    return { success: true }
  } catch (err: any) {
    console.error("deleteCrawlerAction error:", err)
    return { success: false, error: err.message || "Failed to delete crawler" }
  }
}

export async function deployCrawlerAction(
  crawlerId: string,
  projectId: string,
  branch?: string,
  commit?: string,
  commitMessage?: string
) {
  try {
    const { error } = await requireActionPermission(Permissions.DEPLOYMENT_CREATE, projectId)
    if (error) return { success: false, error }

    const deployment = await BuildService.buildAndDeployCrawler({
      projectId,
      crawlerId,
      gitBranch: branch,
      gitCommit: commit,
      commitMessage,
    })

    try {
      revalidatePath(`/projects/${projectId}`)
      revalidatePath(`/projects/${projectId}/spiders/${crawlerId}`)
    } catch {}

    return { success: true, deployment }
  } catch (err: any) {
    console.error("deployCrawlerAction error:", err)
    return { success: false, error: err.message || "Failed to trigger crawler deployment" }
  }
}

export async function retryDeploymentAction(
  deploymentId: string,
  projectId: string
) {
  try {
    const { error } = await requireActionPermission(Permissions.DEPLOYMENT_CREATE, projectId)
    if (error) return { success: false, error }

    const rows = await db.sql<{ crawler_id: string; git_branch: string | null }>`
      SELECT crawler_id, git_branch FROM deployments
      WHERE id = ${deploymentId}::uuid AND project_id = ${projectId}::uuid
      LIMIT 1
    `

    if (rows.length === 0 || !rows[0].crawler_id) {
      return {
        success: false,
        error: "Deployment not found or has no associated crawler to re-deploy.",
      }
    }

    const deployment = await BuildService.buildAndDeployCrawler({
      projectId,
      crawlerId: rows[0].crawler_id,
      gitBranch: rows[0].git_branch || undefined,
    })

    try {
      revalidatePath(`/projects/${projectId}`)
      revalidatePath(`/projects/${projectId}/spiders/${rows[0].crawler_id}`)
    } catch {}

    return { success: true, deployment }
  } catch (err: any) {
    console.error("retryDeploymentAction error:", err)
    return { success: false, error: err.message || "Failed to retry deployment" }
  }
}

export async function deployProjectCrawlersAction(
  projectId: string,
  branch?: string,
  commit?: string
) {
  try {
    const { error } = await requireActionPermission(Permissions.DEPLOYMENT_CREATE, projectId)
    if (error) return { success: false, error }

    const crawlers = await db.sql<{ id: string; name: string }>`
      SELECT id, name FROM crawlers
      WHERE project_id = ${projectId}::uuid AND enabled = true
    `

    if (crawlers.length === 0) {
      return { success: false, error: "No enabled crawlers found in this project to deploy." }
    }

    const deployments: any[] = []
    for (const c of crawlers) {
      const d = await BuildService.buildAndDeployCrawler({
        projectId,
        crawlerId: c.id,
        gitBranch: branch,
        gitCommit: commit,
      })
      deployments.push(d)
    }

    try {
      revalidatePath(`/projects/${projectId}`)
      for (const c of crawlers) {
        revalidatePath(`/projects/${projectId}/spiders/${c.id}`)
      }
    } catch {}

    return { success: true, deployments }
  } catch (err: any) {
    console.error("deployProjectCrawlersAction error:", err)
    return { success: false, error: err.message || "Failed to deploy project crawlers" }
  }
}
