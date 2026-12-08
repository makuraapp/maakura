import { db } from "../prisma"
import { SettingsService } from "../settings"
import { getGitHubAccessToken } from "../github/app-auth"
import type { Deployment } from "@/features/deployments/types"

export interface BuildCrawlerJobOptions {
  projectId: string
  crawlerId: string
  gitCommit?: string
  gitBranch?: string
  repositoryId?: string
  /** Commit message for display; auto-resolved from GitHub when deploying HEAD */
  commitMessage?: string
}

export class BuildService {
  /**
   * Orchestrate automated crawler Docker image build and deployment registration
   */
  static async buildAndDeployCrawler(options: BuildCrawlerJobOptions): Promise<Deployment> {
    const { projectId, crawlerId } = options

    // 1. Fetch Project, Crawler, and GitHub Repository details
    const rows = await db.sql<{
      crawler_id: string
      crawler_name: string
      spider_name: string
      crawler_path: string
      project_id: string
      project_name: string
      repo_id: string
      repo_owner: string
      repo_name: string
      repo_full_name: string
      repo_installation_id: string
      repo_default_branch: string
    }>`
      SELECT
        c.id as crawler_id,
        c.name as crawler_name,
        c.spider_name as spider_name,
        c.path as crawler_path,
        p.id as project_id,
        p.name as project_name,
        r.id as repo_id,
        r.owner as repo_owner,
        r.name as repo_name,
        r.full_name as repo_full_name,
        r.installation_id as repo_installation_id,
        r.default_branch as repo_default_branch
      FROM crawlers c
      JOIN projects p ON p.id = c.project_id
      JOIN github_repositories r ON r.id = p.github_repository_id
      WHERE c.id = ${crawlerId}::uuid AND p.id = ${projectId}::uuid
      LIMIT 1
    `

    if (rows.length === 0) {
      throw new Error(`Crawler ${crawlerId} or connected GitHub repository not found`)
    }

    const info = rows[0]
    const branch = options.gitBranch || info.repo_default_branch || "main"
    let commit = options.gitCommit || ""
    let commitMessage = options.commitMessage || ""

    // When deploying from the site without a pinned commit, resolve the latest
    // commit on the branch so the version carries its SHA and message.
    if (!commit) {
      try {
        const token = await getGitHubAccessToken(info.repo_installation_id)
        const headRes = await fetch(
          `https://api.github.com/repos/${info.repo_owner}/${info.repo_name}/commits/${encodeURIComponent(branch)}`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
              Accept: "application/vnd.github+json",
              "User-Agent": "Scrapy-Platform-App",
            },
          }
        )
        if (headRes.ok) {
          const headData: any = await headRes.json()
          commit = headData.sha || ""
          commitMessage =
            commitMessage || (headData.commit?.message || "").split("\n")[0] || ""
        }
      } catch (err: any) {
        console.warn("Failed to resolve latest commit for deployment:", err?.message)
      }
    }

    const commitShort = commit ? (commit.length > 7 ? commit.slice(0, 7) : commit) : "head"

    // Determine Registry & Image Tag (sanitize spider_name to a valid Docker tag)
    const config = await SettingsService.getAll()
    const registry = config.containerRegistry || "docker.io"
    const namespace = (config.containerImageNamespace || info.repo_owner)
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, "-")
      .replace(/^[._-]+|[._-]+$/g, "") || "platform"
    const safeSpiderTag =
      info.spider_name
        .toLowerCase()
        .replace(/[^a-z0-9_.-]+/g, "-")
        .replace(/^[.-]+|[.-]+$/g, "")
        .slice(0, 80) || "spider"
    const imageName = `${registry === "docker.io" ? "" : registry + "/"}${namespace}/platform-crawler:${safeSpiderTag}-${commitShort}`

    // 2. Cancel any older unstarted QUEUED deployments for THIS crawler only
    //    (scoped to crawler_id so that deploying multiple crawlers at once
    //     does not cancel each other's queued builds)
    await db.sql`
      UPDATE deployments
      SET
        status = 'CANCELLED',
        error = 'Superseded by newer deployment build',
        build_finished_at = NOW(),
        updated_at = NOW()
      WHERE project_id = ${projectId}::uuid
        AND crawler_id = ${crawlerId}::uuid
        AND status = 'QUEUED'
    `

    // 3. Create initial Deployment Record in QUEUED status for Worker claim
    const deploymentId = crypto.randomUUID()
    const initialLogs = `[${new Date().toISOString()}] Deployment queued for background worker build for ${info.crawler_name} (${info.spider_name}) at ${branch}@${commitShort}...\n`

    await db.sql`
      INSERT INTO deployments (
        id,
        project_id,
        crawler_id,
        image,
        image_digest,
        git_commit,
        git_branch,
        status,
        build_logs,
        metadata,
        created_at,
        updated_at
      ) VALUES (
        ${deploymentId}::uuid,
        ${projectId}::uuid,
        ${crawlerId}::uuid,
        ${imageName},
        NULL,
        ${commit || null},
        ${branch},
        'QUEUED',
        ${initialLogs},
        ${JSON.stringify({
      crawlerName: info.crawler_name,
      spiderName: info.spider_name,
      crawlerPath: info.crawler_path,
      repository: info.repo_full_name,
      triggeredAt: new Date().toISOString(),
      commitMessage: commitMessage || null,
      triggeredFrom: options.gitCommit ? "webhook" : "manual",
    })}::jsonb,
        NOW(),
        NOW()
      )
    `

    return {
      id: deploymentId,
      projectId,
      image: imageName,
      imageDigest: null,
      gitCommit: commit || null,
      gitBranch: branch,
      status: "QUEUED",
      metadata: { commitMessage: commitMessage || null },
      createdAt: new Date().toISOString(),
    }
  }

}
