import { db } from "@/lib/prisma"
import { generateDeployToken } from "@/lib/tokens"
import { ZyteScrapyCloudClient, type ZyteJobqRun } from "./client"
import { calculateNextRunDate } from "@/features/schedules/lib/cron-utils"
import { BuildService } from "@/lib/services/build-service"
import { inspectAndDiscoverCrawlers } from "@/lib/github/crawler-discovery"
import { createGitHubRepository } from "@/lib/github/app-auth"
import { pushCodeToGitHubRepository } from "@/lib/github/repo-git"
import { SettingsService } from "@/lib/settings"
import { revalidatePath } from "next/cache"
import fs from "fs/promises"
import path from "path"
import { execFile } from "child_process"
import { promisify } from "util"

const execFileAsync = promisify(execFile)

export interface ZyteMigrationOptions {
  makeIndependent?: boolean
  githubRepositoryId?: string
  branch?: string
  requireGithubRepo?: boolean
  createNewRepo?: boolean
  newRepoName?: string
  newRepoPrivate?: boolean
  newRepoDescription?: string
  githubPat?: string
  migrateSpiders?: boolean
  migrateDeployments?: boolean
  migrateSchedules?: boolean
  migrateRuns?: boolean
  migrateItems?: boolean
  migrateLogs?: boolean
  migrateStats?: boolean
  runsLimit?: number
  itemsLimitPerRun?: number
  logsLimitPerRun?: number
  apiKey?: string
}

export interface ProjectMigrationResult {
  success: boolean
  projectId: string
  projectName: string
  zyteProjectId: string
  isIndependent: boolean
  githubRepositoryId?: string | null
  githubRepositoryFullName?: string | null
  isNewRepoCreated?: boolean
  repoUrl?: string | null
  stats: {
    spiders: number
    deployments: number
    schedules: number
    runs: number
    items: number
    logs: number
    stats: number
    eggDownloaded: boolean
    codePushedToGithub?: boolean
  }
  warnings: string[]
  error?: string
}

export interface BulkMigrationResult {
  success: boolean
  migratedProjects: ProjectMigrationResult[]
  totalStats: {
    projects: number
    spiders: number
    deployments: number
    schedules: number
    runs: number
    items: number
    logs: number
    stats: number
    eggs: number
  }
  error?: string
}

function toDateOrNull(val: any): Date | null {
  if (!val) return null
  if (val instanceof Date) return isNaN(val.getTime()) ? null : val
  if (typeof val === "number") {
    const d = new Date(val)
    return isNaN(d.getTime()) ? null : d
  }
  if (typeof val === "string") {
    const num = Number(val)
    if (!isNaN(num) && val.length >= 10 && !val.includes("-")) {
      const d = new Date(num)
      return isNaN(d.getTime()) ? null : d
    }
    const d = new Date(val)
    return isNaN(d.getTime()) ? null : d
  }
  return null
}

function toRepositorySlug(value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
  return slug || `zyte-project-${Date.now()}`
}

export function convertZyteScheduleToCron(job: {
  minutes_shift?: string | number
  hour?: string | number
  dayofmonth?: string | number
  month?: string | number
  day?: string | number
}): string {
  const min = job.minutes_shift !== undefined && String(job.minutes_shift).trim() !== "" ? String(job.minutes_shift).trim() : "0"
  const hr = job.hour !== undefined && String(job.hour).trim() !== "" ? String(job.hour).trim() : "*"
  const dom = job.dayofmonth !== undefined && String(job.dayofmonth).trim() !== "" ? String(job.dayofmonth).trim() : "*"
  const mon = job.month !== undefined && String(job.month).trim() !== "" ? String(job.month).trim() : "*"
  const dow = job.day !== undefined && String(job.day).trim() !== "" ? String(job.day).trim() : "*"
  return `${min} ${hr} ${dom} ${mon} ${dow}`
}

export class ZyteMigrationService {
  /**
   * Migrate a Zyte project into the local platform.
   * Migrates:
   * 1. Project metadata & links
   * 2. All Spiders / Crawlers
   * 3. Deployments & build versions
   * 4. Periodic Jobs converted to Platform Cron Schedules
   * 5. Crawl Runs (Historical, Finished, Running, Queued)
   * 6. Scraped Data Items (mirrored into local crawl_items)
   * 7. Execution Logs (mirrored into local crawl_logs)
   * 8. Scrapy Statistics (mirrored into local crawl_stats)
   * 9. Project Egg Package Bundle (downloaded & preserved if available)
   */
  static async migrateProject(
    zyteProjectIdOrPlatformId: string,
    options: ZyteMigrationOptions = {}
  ): Promise<ProjectMigrationResult> {
    const {
      makeIndependent = true,
      githubRepositoryId,
      branch: preferredBranch,
      requireGithubRepo = false,
      migrateSpiders = true,
      migrateDeployments = true,
      migrateSchedules = true,
      migrateRuns = true,
      migrateItems = true,
      migrateLogs = true,
      migrateStats = true,
      runsLimit = 50,
      itemsLimitPerRun = 100,
      logsLimitPerRun = 200,
      apiKey,
    } = options

    const warnings: string[] = []
    const stats: {
      spiders: number
      deployments: number
      schedules: number
      runs: number
      items: number
      logs: number
      stats: number
      eggDownloaded: boolean
      codePushedToGithub?: boolean
    } = {
      spiders: 0,
      deployments: 0,
      schedules: 0,
      runs: 0,
      items: 0,
      logs: 0,
      stats: 0,
      eggDownloaded: false,
      codePushedToGithub: false,
    }

    try {
      let zyteProjectId = zyteProjectIdOrPlatformId.trim()
      let platformProjectId: string | null = null
      let projectName = `Zyte Project ${zyteProjectId}`
      let projectDesc = makeIndependent
        ? "Migrated and self-hosted platform project"
        : "Migrated from Zyte Scrapy Cloud"
      const targetProvider = makeIndependent ? "docker" : "zyte"

      // Check if the argument is an existing platform project UUID
      const existingPlatformProject = (
        await db.sql<{
          id: string
          name: string
          zyte_project_id: string | null
          github_repository_id: string | null
          branch: string | null
        }>`
          SELECT id, name, zyte_project_id, github_repository_id, branch FROM projects
          WHERE id::text = ${zyteProjectIdOrPlatformId}
             OR zyte_project_id = ${zyteProjectIdOrPlatformId}
          LIMIT 1
        `
      )[0]

      let existingGithubRepoId: string | null = null
      let projectBranch = preferredBranch?.trim() || "main"

      if (existingPlatformProject) {
        platformProjectId = existingPlatformProject.id
        projectName = existingPlatformProject.name
        existingGithubRepoId = existingPlatformProject.github_repository_id
        if (existingPlatformProject.branch && !preferredBranch) {
          projectBranch = existingPlatformProject.branch
        }
        if (existingPlatformProject.zyte_project_id) {
          zyteProjectId = existingPlatformProject.zyte_project_id
        }
      }

      // Resolve GitHub Repository ID:
      // 1. Create a brand new GitHub repository if requested
      // 2. Explicitly passed in migration options
      // 3. Pre-existing on the platform project
      // 4. Automatically detected from Zyte project /github API or deployment build logs
      let targetGithubRepoId = githubRepositoryId || existingGithubRepoId || null
      let autoDetectedRepoFullName: string | null = null
      let isNewRepoCreated = false
      let newRepoUrl: string | null = null
      let linkedRepoInfo: { id: string; fullName: string; defaultBranch: string; cloneUrl?: string } | null = null

      const requestedNewRepoName = options.newRepoName?.trim() || null
      // Without an explicit name, Zyte is checked first and a repository is only
      // created when the project has none (batch migrations rely on this).
      const createRepoIfMissing = Boolean(options.createNewRepo && !requestedNewRepoName)
      let repoNameForCreation: string | null = null

      const createRepository = async (name: string) => {
        const created = await createGitHubRepository({
          name,
          description: options.newRepoDescription || `Migrated from Zyte project ${projectName || zyteProjectId}`,
          isPrivate: options.newRepoPrivate ?? true,
          personalAccessToken: options.githubPat,
        })
        targetGithubRepoId = created.id
        linkedRepoInfo = {
          id: created.id,
          fullName: created.fullName,
          defaultBranch: created.defaultBranch,
          cloneUrl: created.cloneUrl,
        }
        isNewRepoCreated = true
        newRepoUrl = created.htmlUrl
        if (!preferredBranch && created.defaultBranch) {
          projectBranch = created.defaultBranch
        }
      }

      const tryCreateRepository = async (name: string) => {
        try {
          await createRepository(name)
        } catch (createErr: any) {
          if (requireGithubRepo) {
            throw new Error(`Failed to create new GitHub repository: ${createErr.message}`)
          } else {
            warnings.push(`Failed to create new GitHub repository: ${createErr.message}`)
          }
        }
      }

      if (options.createNewRepo && requestedNewRepoName) {
        await tryCreateRepository(requestedNewRepoName)
      }

      if (!targetGithubRepoId) {
        try {
          const detected = await ZyteScrapyCloudClient.getProjectGithubIntegration(zyteProjectId)
          if (detected) {
            autoDetectedRepoFullName = detected.fullName
            // Find matching repo in connected github_repositories table
            const matchedRepo = (
              await db.sql<{ id: string; full_name: string; default_branch: string }>`
                SELECT id, full_name, default_branch FROM github_repositories
                WHERE LOWER(full_name) = LOWER(${detected.fullName})
                   OR LOWER(name) = LOWER(${detected.repo})
                LIMIT 1
              `
            )[0]

            if (matchedRepo) {
              targetGithubRepoId = matchedRepo.id
              if (!preferredBranch && detected.branch) {
                projectBranch = detected.branch
              }
            } else if (createRepoIfMissing) {
              // Linked on Zyte but not connected here: create a fresh repository.
              repoNameForCreation = detected.repo || detected.fullName
            } else {
              // The repository was detected on Zyte, but it is not connected to this platform's GitHub App
              throw new Error(
                `Zyte project #${zyteProjectId} uses GitHub repository "${detected.fullName}", but it is not connected to Maakura. Please install the GitHub App for "${detected.fullName}" in Settings -> GitHub.`
              )
            }
          }
        } catch (err: any) {
          // If it was our explicit "not connected to Maakura" error, re-throw it!
          if (err.message && err.message.includes("is not connected to Maakura")) {
            throw err
          }
          // Otherwise log detection error
          warnings.push(`Auto-detection of Zyte GitHub repo failed: ${err.message}`)
        }
      }

      if (!targetGithubRepoId && createRepoIfMissing) {
        await tryCreateRepository(toRepositorySlug(repoNameForCreation || projectName))
      }

      // If user requires GitHub repository or makeIndependent requires deployment readiness:
      if (requireGithubRepo && !targetGithubRepoId) {
        throw new Error(
          `No connected or newly created GitHub repository found for Zyte project #${zyteProjectId}. A connected GitHub repository is required to migrate and deploy this project directly from Maakura.`
        )
      }

      // Verify GitHub Repository exists in platform database if provided
      if (targetGithubRepoId && !linkedRepoInfo) {
        const repoRow = (
          await db.sql<{ id: string; full_name: string; default_branch: string }>`
            SELECT id, full_name, default_branch FROM github_repositories
            WHERE id = ${targetGithubRepoId}::uuid
            LIMIT 1
          `
        )[0]
        if (repoRow) {
          linkedRepoInfo = {
            id: repoRow.id,
            fullName: repoRow.full_name,
            defaultBranch: repoRow.default_branch,
          }
          if (!preferredBranch && repoRow.default_branch) {
            projectBranch = repoRow.default_branch
          }
        } else if (requireGithubRepo) {
          throw new Error(`Connected GitHub repository "${targetGithubRepoId}" was not found in platform database.`)
        } else {
          warnings.push(`Specified GitHub repository ${targetGithubRepoId} not found; proceeding without linking.`)
          targetGithubRepoId = null
        }
      }

      // Fetch Zyte project details from v2 API if available
      try {
        const v2Data = await ZyteScrapyCloudClient.listProjectsV2()
        const zyteProj = v2Data.results?.find((p) => String(p.id) === zyteProjectId)
        if (zyteProj) {
          projectName = zyteProj.name || projectName
          projectDesc = zyteProj.organization_name
            ? `Migrated from Zyte Scrapy Cloud (${zyteProj.organization_name})`
            : "Migrated from Zyte Scrapy Cloud"
        }
      } catch (err: any) {
        warnings.push(`Could not fetch Zyte project v2 details: ${err.message}`)
      }

      // Step 1: Ensure Platform Project exists
      if (platformProjectId) {
        await db.sql`
          UPDATE projects
          SET
            provider = ${targetProvider},
            zyte_project_id = ${zyteProjectId},
            github_repository_id = CASE WHEN ${targetGithubRepoId !== null} THEN ${targetGithubRepoId ? targetGithubRepoId : null}::uuid ELSE github_repository_id END,
            branch = ${projectBranch},
            updated_at = NOW()
          WHERE id = ${platformProjectId}::uuid
        `
      } else {
        // Check if project name already exists to avoid conflict
        const nameMatch = (
          await db.sql<{ id: string; github_repository_id: string | null }>`
            SELECT id, github_repository_id FROM projects WHERE name = ${projectName} LIMIT 1
          `
        )[0]

        if (nameMatch) {
          platformProjectId = nameMatch.id
          targetGithubRepoId = targetGithubRepoId || nameMatch.github_repository_id
          await db.sql`
            UPDATE projects
            SET
              provider = ${targetProvider},
              zyte_project_id = ${zyteProjectId},
              github_repository_id = CASE WHEN ${targetGithubRepoId !== null} THEN ${targetGithubRepoId ? targetGithubRepoId : null}::uuid ELSE github_repository_id END,
              branch = ${projectBranch},
              updated_at = NOW()
            WHERE id = ${platformProjectId}::uuid
          `
        } else {
          platformProjectId = crypto.randomUUID()
          const tokenInfo = generateDeployToken()
          await db.sql`
            INSERT INTO projects (
              id,
              name,
              description,
              provider,
              zyte_project_id,
              github_repository_id,
              branch,
              auto_deploy,
              deploy_token_hash,
              deploy_token_prefix,
              deploy_token_created_at,
              created_at,
              updated_at
            )
            VALUES (
              ${platformProjectId}::uuid,
              ${projectName},
              ${projectDesc},
              ${targetProvider},
              ${zyteProjectId},
              ${targetGithubRepoId ? targetGithubRepoId : null}::uuid,
              ${projectBranch},
              false,
              ${tokenInfo.tokenHash},
              ${tokenInfo.tokenPrefix},
              NOW(),
              NOW(),
              NOW()
            )
          `
        }
      }

      // Map spiderName -> crawlerId
      const crawlerIdMap = new Map<string, string>()

      // Step 2: Migrate Spiders / Crawlers
      if (migrateSpiders) {
        try {
          // If GitHub repository is linked, discover accurate crawler paths in the repository
          const discoveredSpiderMap = new Map<string, string>()
          if (targetGithubRepoId) {
            try {
              const discovery = await inspectAndDiscoverCrawlers(targetGithubRepoId, projectBranch)
              if (discovery?.crawlers) {
                for (const c of discovery.crawlers) {
                  discoveredSpiderMap.set(c.spiderName, c.path)
                }
              }
            } catch (discErr: any) {
              warnings.push(`Discovery of repo crawler files skipped: ${discErr.message}`)
            }
          }

          const spiders = await ZyteScrapyCloudClient.listSpiders(zyteProjectId, apiKey)
          for (const sp of spiders) {
            const spiderName = sp.name || sp.id
            const existingCrawler = (
              await db.sql<{ id: string }>`
                SELECT id FROM crawlers
                WHERE project_id = ${platformProjectId}::uuid AND spider_name = ${spiderName}
                LIMIT 1
              `
            )[0]

            let crawlerId: string
            // Use discovered file path if available, or clean spiderName for independent projects, or zyte:// protocol
            const discoveredPath = discoveredSpiderMap.get(spiderName)
            const spiderPath = makeIndependent
              ? discoveredPath || spiderName
              : `zyte://${spiderName}`

            if (existingCrawler) {
              crawlerId = existingCrawler.id
              await db.sql`
                UPDATE crawlers
                SET name = ${spiderName}, path = ${spiderPath}, enabled = true, updated_at = NOW()
                WHERE id = ${crawlerId}::uuid
              `
            } else {
              crawlerId = crypto.randomUUID()
              await db.sql`
                INSERT INTO crawlers (
                  id, project_id, name, spider_name, path, enabled, created_at, updated_at
                )
                VALUES (
                  ${crawlerId}::uuid,
                  ${platformProjectId}::uuid,
                  ${spiderName},
                  ${spiderName},
                  ${spiderPath},
                  true,
                  NOW(),
                  NOW()
                )
              `
            }
            crawlerIdMap.set(spiderName, crawlerId)
            stats.spiders++
          }
        } catch (spiderErr: any) {
          warnings.push(`Failed to migrate spiders: ${spiderErr.message}`)
        }
      }

      // Map version -> deploymentId
      const deploymentVersionMap = new Map<string, string>()

      // Step 3: Migrate Deployments
      if (migrateDeployments) {
        try {
          const depData = await ZyteScrapyCloudClient.getProjectDeploymentsV2(zyteProjectId)
          const deployments = depData.results || []

          for (const d of deployments) {
            const version = d.version || `deploy-${d.deploy_id || d.id}`
            const status = d.state === "success" ? "READY" : "FAILED"
            const stack = d.stack || "scrapy"
            const image = `zyte/${stack}:${version}`
            const createdAt = toDateOrNull(d.created_at) || new Date()
            const finishedAt = toDateOrNull((d as any).modified_at) || createdAt

            // Parse git commit & branch if available in version string (e.g. 79f4a7c-main)
            let gitCommit: string | null = null
            let gitBranch: string | null = null
            if (version.includes("-")) {
              const parts = version.split("-")
              gitCommit = parts[0]
              gitBranch = parts.slice(1).join("-")
            }

            const metadataJson = JSON.stringify({
              zyteDeployId: d.deploy_id,
              zyteId: d.id,
              stack: d.stack,
              source: d.source,
              spidersCount: d.spiders_count,
            })

            const existingDep = (
              await db.sql<{ id: string }>`
                SELECT id FROM deployments
                WHERE project_id = ${platformProjectId}::uuid AND version = ${version}
                LIMIT 1
              `
            )[0]

            let depId: string
            if (existingDep) {
              depId = existingDep.id
              await db.sql`
                UPDATE deployments
                SET
                  status = ${status},
                  metadata = ${metadataJson}::jsonb,
                  build_finished_at = ${finishedAt.toISOString()}::timestamptz,
                  updated_at = NOW()
                WHERE id = ${depId}::uuid
              `
            } else {
              depId = crypto.randomUUID()
              await db.sql`
                INSERT INTO deployments (
                  id,
                  project_id,
                  version,
                  status,
                  image,
                  git_commit,
                  git_branch,
                  metadata,
                  build_started_at,
                  build_finished_at,
                  created_at,
                  updated_at
                )
                VALUES (
                  ${depId}::uuid,
                  ${platformProjectId}::uuid,
                  ${version},
                  ${status},
                  ${image},
                  ${gitCommit},
                  ${gitBranch},
                  ${metadataJson}::jsonb,
                  ${createdAt.toISOString()}::timestamptz,
                  ${finishedAt.toISOString()}::timestamptz,
                  ${createdAt.toISOString()}::timestamptz,
                  NOW()
                )
              `
            }
            deploymentVersionMap.set(version, depId)
            stats.deployments++
          }
        } catch (depErr: any) {
          warnings.push(`Failed to migrate deployments: ${depErr.message}`)
        }
      }

      // Step 4: Migrate Periodic Jobs (Crawl Schedules)
      if (migrateSchedules) {
        try {
          const pjData = await ZyteScrapyCloudClient.listPeriodicJobs(zyteProjectId)
          const periodicJobs = pjData.results || []

          for (const pj of periodicJobs) {
            const cron = convertZyteScheduleToCron(pj)
            const enabled = !pj.disabled

            let nextRunAt = new Date()
            try {
              nextRunAt = calculateNextRunDate(cron, "UTC")
            } catch {
              nextRunAt = new Date(Date.now() + 3600000)
            }

            const spidersList = pj.spiders && pj.spiders.length > 0 ? pj.spiders : [{ name: "", spider_args: {} }]

            for (const spObj of spidersList) {
              const spiderName = spObj.name || ""
              const spiderArgsJson = JSON.stringify(spObj.spider_args || {})
              const schedName = pj.description?.trim() || `Zyte Schedule #${pj.id}${spiderName ? ` (${spiderName})` : ""}`

              const existingSchedule = (
                await db.sql<{ id: string }>`
                  SELECT id FROM crawl_schedules
                  WHERE project_id = ${platformProjectId}::uuid
                    AND (name = ${schedName} OR (spider_name = ${spiderName} AND cron = ${cron}))
                  LIMIT 1
                `
              )[0]

              if (existingSchedule) {
                await db.sql`
                  UPDATE crawl_schedules
                  SET
                    cron = ${cron},
                    enabled = ${enabled},
                    spider_args = ${spiderArgsJson}::jsonb,
                    next_run_at = ${nextRunAt.toISOString()}::timestamptz,
                    updated_at = NOW()
                  WHERE id = ${existingSchedule.id}::uuid
                `
              } else {
                const schedId = crypto.randomUUID()
                await db.sql`
                  INSERT INTO crawl_schedules (
                    id,
                    project_id,
                    spider_name,
                    name,
                    cron,
                    timezone,
                    spider_args,
                    max_retries,
                    misfire_policy,
                    enabled,
                    next_run_at,
                    created_at,
                    updated_at
                  )
                  VALUES (
                    ${schedId}::uuid,
                    ${platformProjectId}::uuid,
                    ${spiderName},
                    ${schedName},
                    ${cron},
                    'UTC',
                    ${spiderArgsJson}::jsonb,
                    0,
                    'RUN_ONCE',
                    ${enabled},
                    ${nextRunAt.toISOString()}::timestamptz,
                    NOW(),
                    NOW()
                  )
                `
              }
              stats.schedules++
            }
          }
        } catch (schedErr: any) {
          warnings.push(`Failed to migrate periodic schedules: ${schedErr.message}`)
        }
      }

      // Step 5: Migrate Crawl Runs & Historical Executions
      if (migrateRuns) {
        try {
          let allRuns: ZyteJobqRun[] = []

          // Try getJobqSummary for all states
          try {
            const summaryGroups = await ZyteScrapyCloudClient.getJobqSummary(
              zyteProjectId,
              "all",
              runsLimit,
              apiKey
            )
            for (const grp of summaryGroups) {
              if (Array.isArray(grp.runs)) {
                allRuns.push(...grp.runs)
              }
            }
          } catch (jobqErr: any) {
            warnings.push(`Jobq summary query failed, falling back to jobs list: ${jobqErr.message}`)
          }

          // If jobq summary returned no runs, fallback to listJobs
          if (allRuns.length === 0) {
            try {
              const listData = await ZyteScrapyCloudClient.listJobs(
                zyteProjectId,
                { count: runsLimit },
                apiKey
              )
              allRuns = listData.map((j: any) => ({
                key: j.id || j.key,
                spider: j.spider,
                state: j.state,
                items: j.items || j.items_scraped || 0,
                errors: j.errors || 0,
                logs: j.logs || 0,
                units: j.units,
                priority: j.priority,
                version: j.version,
                running_time: j.started_time ? new Date(j.started_time).getTime() : undefined,
                finished_time: j.finished_time ? new Date(j.finished_time).getTime() : undefined,
                close_reason: j.close_reason,
                spider_args: j.spider_args || {},
                tags: j.tags || [],
              }))
            } catch (listErr: any) {
              warnings.push(`Fallback listJobs failed: ${listErr.message}`)
            }
          }

          // Process each crawl run
          for (const zr of allRuns) {
            if (!zr.key) continue

            const spiderName = zr.spider || "unknown"
            const state = zr.state || "finished"
            const closeReason = zr.close_reason

            let status = "SUCCEEDED"
            if (state === "running") {
              status = "RUNNING"
            } else if (state === "pending") {
              status = "QUEUED"
            } else if (state === "deleted" || closeReason === "cancelled") {
              status = "CANCELLED"
            } else if (state === "finished") {
              if (zr.errors && zr.errors > 0 && (zr.items || 0) === 0 && closeReason !== "finished") {
                status = "FAILED"
              } else {
                status = "SUCCEEDED"
              }
            }

            const startedAt = toDateOrNull(zr.running_time || zr.pending_time)
            const finishedAt = toDateOrNull(zr.finished_time)
            const createdAt = startedAt || new Date()
            const itemCount = zr.items || 0
            const exitCode = status === "SUCCEEDED" ? 0 : status === "FAILED" ? 1 : null
            const errorMsg =
              closeReason && closeReason !== "finished"
                ? closeReason
                : zr.errors && zr.errors > 0
                ? `${zr.errors} error(s) logged by Scrapy`
                : null

            const resourceLimitsJson = JSON.stringify({
              units: zr.units,
              priority: zr.priority,
              version: zr.version,
              tags: zr.tags || [],
              zyteKey: zr.key,
            })
            const spiderArgsJson = JSON.stringify(zr.spider_args || {})

            // Match deployment ID by version if available
            const matchedDeploymentId = zr.version ? deploymentVersionMap.get(zr.version) || null : null

            const existingRun = (
              await db.sql<{ id: string }>`
                SELECT id FROM crawl_runs
                WHERE project_id = ${platformProjectId}::uuid AND external_job_id = ${zr.key}
                LIMIT 1
              `
            )[0]

            let runId: string
            const runProvider = makeIndependent ? "docker" : "zyte"

            if (existingRun) {
              runId = existingRun.id
              await db.sql`
                UPDATE crawl_runs
                SET
                  status = ${status},
                  started_at = ${startedAt ? startedAt.toISOString() : null}::timestamptz,
                  finished_at = ${finishedAt ? finishedAt.toISOString() : null}::timestamptz,
                  item_count = ${itemCount},
                  exit_code = ${exitCode},
                  error = ${errorMsg},
                  resource_limits = ${resourceLimitsJson}::jsonb,
                  spider_args = ${spiderArgsJson}::jsonb,
                  deployment_id = ${matchedDeploymentId ? matchedDeploymentId : null}::uuid,
                  provider = ${runProvider},
                  updated_at = NOW()
                WHERE id = ${runId}::uuid
              `
            } else {
              runId = crypto.randomUUID()
              await db.sql`
                INSERT INTO crawl_runs (
                  id,
                  project_id,
                  deployment_id,
                  provider,
                  trigger_type,
                  external_job_id,
                  spider_name,
                  status,
                  started_at,
                  finished_at,
                  exit_code,
                  error,
                  item_count,
                  spider_args,
                  resource_limits,
                  created_at,
                  updated_at
                )
                VALUES (
                  ${runId}::uuid,
                  ${platformProjectId}::uuid,
                  ${matchedDeploymentId ? matchedDeploymentId : null}::uuid,
                  ${runProvider},
                  'MANUAL',
                  ${zr.key},
                  ${spiderName},
                  ${status},
                  ${startedAt ? startedAt.toISOString() : null}::timestamptz,
                  ${finishedAt ? finishedAt.toISOString() : null}::timestamptz,
                  ${exitCode},
                  ${errorMsg},
                  ${itemCount},
                  ${spiderArgsJson}::jsonb,
                  ${resourceLimitsJson}::jsonb,
                  ${createdAt.toISOString()}::timestamptz,
                  NOW()
                )
              `
            }
            stats.runs++

            // Step 6: Scrapy Stats
            if (migrateStats) {
              try {
                const existingStat = (
                  await db.sql<{ id: string }>`
                    SELECT id FROM crawl_stats WHERE run_id = ${runId}::uuid LIMIT 1
                  `
                )[0]

                if (!existingStat) {
                  const crawlStats = await ZyteScrapyCloudClient.getStats(zr.key, apiKey)
                  if (crawlStats && Object.keys(crawlStats).length > 0) {
                    await db.sql`
                      INSERT INTO crawl_stats (id, run_id, stats, created_at, updated_at)
                      VALUES (${crypto.randomUUID()}::uuid, ${runId}::uuid, ${JSON.stringify(crawlStats)}::jsonb, NOW(), NOW())
                      ON CONFLICT (run_id) DO UPDATE
                      SET stats = EXCLUDED.stats, updated_at = NOW()
                    `
                    stats.stats++
                  }
                }
              } catch (statErr: any) {
                warnings.push(`Stats migration skipped for job ${zr.key}: ${statErr.message}`)
              }
            }

            // Step 7: Scraped Items
            if (migrateItems && itemCount > 0) {
              try {
                const countRow = (
                  await db.sql<{ count: string }>`
                    SELECT count(*)::text as count FROM crawl_items WHERE run_id = ${runId}::uuid
                  `
                )[0]

                const currentItemCount = parseInt(countRow?.count || "0", 10)
                if (currentItemCount === 0) {
                  const fetchedItems = await ZyteScrapyCloudClient.getItems(
                    zr.key,
                    { limit: itemsLimitPerRun },
                    apiKey
                  )

                  if (fetchedItems.items && fetchedItems.items.length > 0) {
                    // Batch insert items in chunks of 50
                    for (let i = 0; i < fetchedItems.items.length; i += 50) {
                      const batch = fetchedItems.items.slice(i, i + 50)
                      const placeholders: string[] = []
                      const values: any[] = []
                      let paramIdx = 1
                      for (const item of batch) {
                        placeholders.push(`($${paramIdx}::uuid, $${paramIdx + 1}::jsonb, NOW())`)
                        values.push(runId, JSON.stringify(item))
                        paramIdx += 2
                      }
                      await db.query(
                        `INSERT INTO crawl_items (run_id, item, created_at) VALUES ${placeholders.join(", ")}`,
                        values
                      )
                    }
                    stats.items += fetchedItems.items.length
                  }
                }
              } catch (itemsErr: any) {
                warnings.push(`Items mirroring failed for job ${zr.key}: ${itemsErr.message}`)
              }
            }

            // Step 8: Execution Logs
            if (migrateLogs) {
              try {
                const countRow = (
                  await db.sql<{ count: string }>`
                    SELECT count(*)::text as count FROM crawl_logs WHERE run_id = ${runId}::uuid
                  `
                )[0]

                const currentLogCount = parseInt(countRow?.count || "0", 10)
                if (currentLogCount === 0) {
                  const fetchedLogs = await ZyteScrapyCloudClient.getLogs(
                    zr.key,
                    { limit: logsLimitPerRun },
                    apiKey
                  )

                  if (fetchedLogs.logs && fetchedLogs.logs.length > 0) {
                    const parsedLogs = fetchedLogs.logs.map((entry: any) => {
                      if (Array.isArray(entry)) {
                        // [timestamp, level, message]
                        const logTime = toDateOrNull(entry[0]) || new Date()
                        const level = typeof entry[1] === "number" ? entry[1] : 20
                        const stream = level >= 40 ? "stderr" : "stdout"
                        const message = String(entry[2] || "")
                        return { timestamp: logTime, stream, message }
                      } else if (typeof entry === "object" && entry !== null) {
                        const logTime = toDateOrNull(entry.time || entry.timestamp) || new Date()
                        const level = entry.level
                        const stream =
                          typeof level === "number" && level >= 40
                            ? "stderr"
                            : level === "ERROR" || level === "CRITICAL"
                            ? "stderr"
                            : "stdout"
                        const message = String(entry.message || entry.log || JSON.stringify(entry))
                        return { timestamp: logTime, stream, message }
                      }
                      return { timestamp: new Date(), stream: "stdout", message: String(entry) }
                    })

                    // Batch insert logs in chunks of 50
                    for (let i = 0; i < parsedLogs.length; i += 50) {
                      const batch = parsedLogs.slice(i, i + 50)
                      const placeholders: string[] = []
                      const values: any[] = []
                      let paramIdx = 1
                      for (const l of batch) {
                        placeholders.push(
                          `($${paramIdx}::uuid, $${paramIdx + 1}, $${paramIdx + 2}, $${paramIdx + 3}::timestamptz)`
                        )
                        values.push(runId, l.stream, l.message, l.timestamp.toISOString())
                        paramIdx += 4
                      }
                      await db.query(
                        `INSERT INTO crawl_logs (run_id, stream, message, timestamp) VALUES ${placeholders.join(", ")}`,
                        values
                      )
                    }
                    stats.logs += parsedLogs.length
                  }
                }
              } catch (logsErr: any) {
                warnings.push(`Logs mirroring failed for job ${zr.key}: ${logsErr.message}`)
              }
            }
          }
        } catch (runErr: any) {
          warnings.push(`Failed to migrate runs: ${runErr.message}`)
        }
      }

      // Step 9: Attempt egg package download & extraction for independence
      let eggFilePath: string | null = null
      try {
        const eggBuffer = await ZyteScrapyCloudClient.downloadEgg(zyteProjectId, apiKey)
        if (eggBuffer && eggBuffer.length > 0) {
          const eggsDir = path.join(process.cwd(), "..", "data", "projects", platformProjectId, "eggs")
          await fs.mkdir(eggsDir, { recursive: true })
          eggFilePath = path.join(eggsDir, `bundle-${zyteProjectId}.egg`)
          await fs.writeFile(eggFilePath, eggBuffer)
          stats.eggDownloaded = true

          // Record in project settings / metadata
          await db.sql`
            UPDATE projects
            SET description = COALESCE(description, '') || ${` [Egg bundle preserved: bundle-${zyteProjectId}.egg (${eggBuffer.length} bytes)]`},
                updated_at = NOW()
            WHERE id = ${platformProjectId}::uuid
          `
        }
      } catch {
        // Egg download is optional, ignore if unavailable
      }

      // Step 10: If makeIndependent is enabled, extract egg code and ensure local deployment image
      if (makeIndependent) {
        try {
          const projectCodeDir = path.join(process.cwd(), "..", "data", "projects", platformProjectId, "code")
          const pythonBin = path.join(process.cwd(), "..", "worker", ".venv", "Scripts", "python.exe")
          const extractScript = path.join(process.cwd(), "scripts", "extract_egg.py")
          const spidersList = Array.from(crawlerIdMap.keys())

          // Run Python extractor script to unpack egg or create standard Scrapy project layout
          await execFileAsync(
            pythonBin,
            [
              extractScript,
              eggFilePath || "none.egg",
              projectCodeDir,
              projectName,
              JSON.stringify(spidersList),
            ],
            { timeout: 30000 }
          )

          // Step 10a: If a new GitHub repository was created for this migration, push all extracted Scrapy code
          let pushedCommitSha: string | undefined = undefined
          if (options.createNewRepo && linkedRepoInfo) {
            try {
              const tokenToUse =
                options.githubPat ||
                (await SettingsService.get("GITHUB_PAT")) ||
                (await SettingsService.get("GITHUB_TOKEN"))

              if (tokenToUse) {
                const pushResult = await pushCodeToGitHubRepository({
                  localCodeDir: projectCodeDir,
                  repoFullName: linkedRepoInfo.fullName,
                  token: tokenToUse,
                  branch: projectBranch,
                  projectName,
                  spiders: spidersList,
                  commitMessage: `Initial Scrapy crawler code migrated from Zyte Cloud (${projectName})`,
                })

                if (pushResult.success) {
                  stats.codePushedToGithub = true
                  pushedCommitSha = pushResult.commitSha
                } else {
                  warnings.push(`GitHub code push warning: ${pushResult.error}`)
                }
              } else {
                warnings.push("No GitHub token available to push code to the newly created repository.")
              }
            } catch (pushErr: any) {
              warnings.push(`GitHub code push failed: ${pushErr.message}`)
            }
          }

          // Ensure a READY local/docker deployment exists for the project
          const readyDep = (
            await db.sql<{ id: string }>`
              SELECT id FROM deployments
              WHERE project_id = ${platformProjectId}::uuid AND status = 'READY'
              LIMIT 1
            `
          )[0]

          if (!readyDep) {
            const selfHostedDepId = crypto.randomUUID()
            const selfHostedImage = "python:3.12-slim"
            const selfHostedVersion = "self-hosted-v1"

            await db.sql`
              INSERT INTO deployments (
                id,
                project_id,
                version,
                status,
                image,
                git_branch,
                metadata,
                build_started_at,
                build_finished_at,
                created_at,
                updated_at
              )
              VALUES (
                ${selfHostedDepId}::uuid,
                ${platformProjectId}::uuid,
                ${selfHostedVersion},
                'READY',
                ${selfHostedImage},
                'main',
                ${JSON.stringify({
                  source: "migrated_self_hosted",
                  extractedCodeDir: projectCodeDir,
                  eggBundle: eggFilePath ? path.basename(eggFilePath) : null,
                  autonomous: true,
                })}::jsonb,
                NOW(),
                NOW(),
                NOW(),
                NOW()
              )
            `
            stats.deployments++
          }

          // Step 10b: Auto-deploy project spiders to platform container registry if GitHub repository is linked
          if (targetGithubRepoId && crawlerIdMap.size > 0) {
            try {
              for (const [spiderName, crawlerId] of crawlerIdMap.entries()) {
                await BuildService.buildAndDeployCrawler({
                  projectId: platformProjectId,
                  crawlerId,
                  gitBranch: projectBranch,
                  gitCommit: pushedCommitSha,
                  commitMessage: `Auto-deploy on Zyte migration for spider "${spiderName}"`,
                })
                stats.deployments++
              }
            } catch (autoDeployErr: any) {
              warnings.push(`Auto-deploying crawlers to build worker warning: ${autoDeployErr.message}`)
            }
          }
        } catch (indepErr: any) {
          warnings.push(`Self-hosted project scaffolding warning: ${indepErr.message}`)
        }
      }

      // Trigger path revalidations
      try {
        revalidatePath("/projects")
        revalidatePath(`/projects/${platformProjectId}`)
        revalidatePath(`/projects/${platformProjectId}/spiders`)
        revalidatePath(`/projects/${platformProjectId}/schedules`)
        revalidatePath(`/projects/${platformProjectId}/deployments`)
        revalidatePath(`/projects/${platformProjectId}/runs`)
        revalidatePath(`/projects/${platformProjectId}/settings`)
        revalidatePath("/integrations/zyte")
        revalidatePath("/")
      } catch {}

      return {
        success: true,
        projectId: platformProjectId,
        projectName,
        zyteProjectId,
        isIndependent: Boolean(makeIndependent),
        githubRepositoryId: targetGithubRepoId,
        githubRepositoryFullName: linkedRepoInfo?.fullName || null,
        isNewRepoCreated,
        repoUrl: newRepoUrl || (linkedRepoInfo ? `https://github.com/${linkedRepoInfo.fullName}` : null),
        stats,
        warnings,
      }
    } catch (err: any) {
      console.error(`Migration error for Zyte project ${zyteProjectIdOrPlatformId}:`, err)
      return {
        success: false,
        projectId: "",
        projectName: "",
        zyteProjectId: zyteProjectIdOrPlatformId,
        isIndependent: Boolean(options.makeIndependent ?? true),
        githubRepositoryId: options.githubRepositoryId || null,
        githubRepositoryFullName: null,
        stats,
        warnings,
        error: err.message || "Project migration failed",
      }
    }
  }

  /**
   * Migrate multiple selected Zyte projects
   */
  static async migrateSelectedProjects(
    zyteProjectIds: string[],
    options: ZyteMigrationOptions = {}
  ): Promise<BulkMigrationResult> {
    const results: ProjectMigrationResult[] = []
    const totalStats = {
      projects: 0,
      spiders: 0,
      deployments: 0,
      schedules: 0,
      runs: 0,
      items: 0,
      logs: 0,
      stats: 0,
      eggs: 0,
    }

    for (const zId of zyteProjectIds) {
      const res = await this.migrateProject(zId, options)
      results.push(res)
      if (res.success) {
        totalStats.projects++
        totalStats.spiders += res.stats.spiders
        totalStats.deployments += res.stats.deployments
        totalStats.schedules += res.stats.schedules
        totalStats.runs += res.stats.runs
        totalStats.items += res.stats.items
        totalStats.logs += res.stats.logs
        totalStats.stats += res.stats.stats
        if (res.stats.eggDownloaded) totalStats.eggs++
      }
    }

    return {
      success: results.some((r) => r.success),
      migratedProjects: results,
      totalStats,
    }
  }
}
