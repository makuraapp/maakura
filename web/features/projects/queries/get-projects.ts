import { db } from "@/lib/prisma"
import type { ProjectWithCounts } from "../types"

export async function getProjects(): Promise<ProjectWithCounts[]> {
  try {
    const rows = await db.sql<{
      id: string
      name: string
      description: string | null
      github_repository_id: string | null
      github_repository_full_name: string | null
      provider: string
      zyte_project_id: string | null
      branch: string | null
      auto_deploy: boolean
      repository_url: string | null
      repository_provider: string | null
      repository_owner: string | null
      repository_name: string | null
      deploy_token_prefix: string | null
      deploy_token_created_at: string | null
      has_deploy_token: boolean
      created_at: string
      updated_at: string
      deployments_count: string | number
      crawlers_count: string | number
      runs_count: string | number
      active_runs_count: string | number
      last_run_at: string | null
      last_run_status: string | null
      created_by_id: string | null
      created_by_name: string | null
    }>`
      SELECT
        p.id,
        p.name,
        p.description,
        p.github_repository_id,
        gr.full_name as github_repository_full_name,
        p.provider,
        p.zyte_project_id,
        COALESCE(p.branch, 'main') as branch,
        COALESCE(p.auto_deploy, true) as auto_deploy,
        p.repository_url,
        p.repository_provider,
        p.repository_owner,
        p.repository_name,
        p.deploy_token_prefix,
        p.deploy_token_created_at,
        (p.deploy_token_hash IS NOT NULL) as has_deploy_token,
        p.created_at,
        p.updated_at,
        p.created_by as created_by_id,
        COALESCE(u.name, 'Aakash Dhakal') as created_by_name,
        latest_r.status as last_run_status,
        COUNT(DISTINCT d.id) as deployments_count,
        COUNT(DISTINCT c.id) as crawlers_count,
        COUNT(DISTINCT r.id) as runs_count,
        COUNT(DISTINCT CASE WHEN r.status IN ('QUEUED', 'STARTING', 'RUNNING') THEN r.id END) as active_runs_count,
        MAX(r.created_at) as last_run_at
      FROM projects p
      LEFT JOIN github_repositories gr ON gr.id = p.github_repository_id
      LEFT JOIN users u ON u.id = p.created_by
      LEFT JOIN crawlers c ON c.project_id = p.id
      LEFT JOIN deployments d ON d.project_id = p.id
      LEFT JOIN crawl_runs r ON r.project_id = p.id
      LEFT JOIN LATERAL (
        SELECT status
        FROM crawl_runs
        WHERE project_id = p.id
        ORDER BY created_at DESC
        LIMIT 1
      ) latest_r ON true
      GROUP BY p.id, p.name, p.description, p.github_repository_id, gr.full_name, p.provider, p.zyte_project_id, p.branch, p.auto_deploy, p.repository_url, p.repository_provider, p.repository_owner, p.repository_name, p.deploy_token_prefix, p.deploy_token_created_at, p.deploy_token_hash, p.created_at, p.updated_at, p.created_by, u.name, latest_r.status
      ORDER BY p.created_at DESC
    `

    return rows.map((p) => ({
      id: p.id,
      name: p.name,
      description: p.description,
      githubRepositoryId: p.github_repository_id,
      githubRepositoryFullName: p.github_repository_full_name,
      provider: p.provider || "github",
      zyteProjectId: p.zyte_project_id,
      branch: p.branch || "main",
      autoDeploy: p.auto_deploy,
      repositoryUrl: p.repository_url,
      repositoryProvider: p.repository_provider,
      repositoryOwner: p.repository_owner,
      repositoryName: p.repository_name,
      deployTokenPrefix: p.deploy_token_prefix,
      deployTokenCreatedAt: p.deploy_token_created_at,
      hasDeployToken: p.has_deploy_token,
      createdAt: p.created_at,
      updatedAt: p.updated_at,
      createdById: p.created_by_id,
      createdByName: p.created_by_name || "Aakash Dhakal",
      deploymentsCount: Number(p.deployments_count || 0),
      crawlersCount: Number(p.crawlers_count || 0),
      runsCount: Number(p.runs_count || 0),
      activeRunsCount: Number(p.active_runs_count || 0),
      lastRunAt: p.last_run_at,
      lastRunStatus: p.last_run_status,
    }))
  } catch (error) {
    console.error("Error in getProjects:", error)
    return []
  }
}

export async function getProjectById(id: string): Promise<ProjectWithCounts | null> {
  try {
    const rows = await db.sql<{
      id: string
      name: string
      description: string | null
      github_repository_id: string | null
      github_repository_full_name: string | null
      provider: string
      zyte_project_id: string | null
      branch: string | null
      auto_deploy: boolean
      repository_url: string | null
      repository_provider: string | null
      repository_owner: string | null
      repository_name: string | null
      deploy_token_prefix: string | null
      deploy_token_created_at: string | null
      has_deploy_token: boolean
      created_at: string
      updated_at: string
      deployments_count: string | number
      crawlers_count: string | number
      runs_count: string | number
      active_runs_count: string | number
      last_run_at: string | null
      last_run_status: string | null
      created_by_id: string | null
      created_by_name: string | null
    }>`
      SELECT
        p.id,
        p.name,
        p.description,
        p.github_repository_id,
        gr.full_name as github_repository_full_name,
        p.provider,
        p.zyte_project_id,
        COALESCE(p.branch, 'main') as branch,
        COALESCE(p.auto_deploy, true) as auto_deploy,
        p.repository_url,
        p.repository_provider,
        p.repository_owner,
        p.repository_name,
        p.deploy_token_prefix,
        p.deploy_token_created_at,
        (p.deploy_token_hash IS NOT NULL) as has_deploy_token,
        p.created_at,
        p.updated_at,
        p.created_by as created_by_id,
        COALESCE(u.name, 'Aakash Dhakal') as created_by_name,
        latest_r.status as last_run_status,
        COUNT(DISTINCT d.id) as deployments_count,
        COUNT(DISTINCT c.id) as crawlers_count,
        COUNT(DISTINCT r.id) as runs_count,
        COUNT(DISTINCT CASE WHEN r.status IN ('QUEUED', 'STARTING', 'RUNNING') THEN r.id END) as active_runs_count,
        MAX(r.created_at) as last_run_at
      FROM projects p
      LEFT JOIN github_repositories gr ON gr.id = p.github_repository_id
      LEFT JOIN users u ON u.id = p.created_by
      LEFT JOIN crawlers c ON c.project_id = p.id
      LEFT JOIN deployments d ON d.project_id = p.id
      LEFT JOIN crawl_runs r ON r.project_id = p.id
      LEFT JOIN LATERAL (
        SELECT status
        FROM crawl_runs
        WHERE project_id = p.id
        ORDER BY created_at DESC
        LIMIT 1
      ) latest_r ON true
      WHERE p.id = ${id}::uuid
      GROUP BY p.id, p.name, p.description, p.github_repository_id, gr.full_name, p.provider, p.zyte_project_id, p.branch, p.auto_deploy, p.repository_url, p.repository_provider, p.repository_owner, p.repository_name, p.deploy_token_prefix, p.deploy_token_created_at, p.deploy_token_hash, p.created_at, p.updated_at, p.created_by, u.name, latest_r.status
      LIMIT 1
    `

    if (!rows || rows.length === 0) return null
    const p = rows[0]
    return {
      id: p.id,
      name: p.name,
      description: p.description,
      githubRepositoryId: p.github_repository_id,
      githubRepositoryFullName: p.github_repository_full_name,
      provider: p.provider || "github",
      zyteProjectId: p.zyte_project_id,
      branch: p.branch || "main",
      autoDeploy: p.auto_deploy,
      repositoryUrl: p.repository_url,
      repositoryProvider: p.repository_provider,
      repositoryOwner: p.repository_owner,
      repositoryName: p.repository_name,
      deployTokenPrefix: p.deploy_token_prefix,
      deployTokenCreatedAt: p.deploy_token_created_at,
      hasDeployToken: p.has_deploy_token,
      createdAt: p.created_at,
      updatedAt: p.updated_at,
      createdById: p.created_by_id,
      createdByName: p.created_by_name || "Aakash Dhakal",
      deploymentsCount: Number(p.deployments_count || 0),
      crawlersCount: Number(p.crawlers_count || 0),
      runsCount: Number(p.runs_count || 0),
      activeRunsCount: Number(p.active_runs_count || 0),
      lastRunAt: p.last_run_at,
      lastRunStatus: p.last_run_status,
    }
  } catch (error) {
    console.error(`Error in getProjectById(${id}):`, error)
    return null
  }
}
