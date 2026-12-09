import { db } from "../prisma"
import { DockerImageService } from "../services/docker-image-service"
import { McpToolDefinition, McpToolCallResult, McpAuthContext } from "./mcp-types"
import { runWorkflow } from "../../features/workflows/lib/workflow-runner"
import * as workflowQueries from "../../features/workflows/queries/workflow-queries"
import { calculateNextRunDate } from "../../features/schedules/lib/cron-utils"

function toolError(text: string): McpToolCallResult {
  return { content: [{ type: "text", text }], isError: true }
}

function parseRepositoryUrl(url?: string | null): {
  provider: string | null
  owner: string | null
  name: string | null
} {
  if (!url) return { provider: null, owner: null, name: null }
  const parsed = new URL(url)
  const hostname = parsed.hostname.toLowerCase()
  let provider = "custom"
  if (hostname.includes("github.com")) provider = "github"
  else if (hostname.includes("gitlab.com")) provider = "gitlab"
  else if (hostname.includes("gitea")) provider = "gitea"

  const segments = parsed.pathname.replace(/^\/|\/$/g, "").split("/")
  if (segments.length >= 2) {
    const owner = segments[0]
    const name = segments[1].replace(/\.git$/, "")
    return { provider, owner, name }
  }
  return { provider, owner: null, name: null }
}

/**
 * Schedule a spider run on Zyte Scrapy Cloud and return the external job id.
 * Throws when the project has no Zyte project configured.
 */
async function zyteScheduleRun(projectId: string, spiderName: string, spiderArgs: Record<string, any>): Promise<string> {
  const projRows = await db.query<{ zyte_project_id: string | null }>(
    `SELECT zyte_project_id FROM projects WHERE id = $1::uuid LIMIT 1`,
    [projectId]
  )
  const zyteProjectId = projRows[0]?.zyte_project_id
  if (!zyteProjectId) {
    throw new Error("Zyte Project ID is not configured on this project")
  }
  const { ZyteScrapyCloudClient } = await import("../zyte/client")
  const res = await ZyteScrapyCloudClient.scheduleRun({
    projectId: zyteProjectId,
    spiderName,
    spiderArgs,
  })
  return res.jobId
}

/**
 * Best-effort Zyte periodic-job sync (mirrors the dashboard schedule actions).
 */
async function zyteSyncPeriodicJob(
  projectId: string,
  data: {
    id?: number | null
    month?: string
    day?: string
    dayofmonth?: string
    hour?: string
    minutes_shift?: string
    disabled?: boolean
    description?: string
    spiders?: Array<{ name: string; priority?: number; spider_args?: Record<string, any> }>
  }
): Promise<void> {
  try {
    const projRows = await db.query<{ provider: string; zyte_project_id: string | null }>(
      `SELECT provider, zyte_project_id FROM projects WHERE id = $1::uuid LIMIT 1`,
      [projectId]
    )
    const project = projRows[0]
    if (!project || project.provider !== "zyte" || !project.zyte_project_id) return

    const { ZyteScrapyCloudClient } = await import("../zyte/client")
    await ZyteScrapyCloudClient.savePeriodicJob(project.zyte_project_id, data)
  } catch (err) {
    console.warn("[MCP] Failed to sync periodic job to Zyte Cloud:", err)
  }
}

export const MCP_TOOLS: McpToolDefinition[] = [
  {
    name: "list_projects",
    description: "List all scraping projects in Maakura with crawler count, schedules, deployments, and providers.",
    inputSchema: {
      type: "object",
      properties: {
        limit: {
          type: "number",
          description: "Maximum number of projects to return (default 50)",
        },
      },
    },
  },
  {
    name: "get_project",
    description: "Get detailed information about a project, including its crawlers, schedules, latest deployments, and recent runs.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: {
          type: "string",
          description: "The unique UUID of the project",
        },
        projectName: {
          type: "string",
          description: "Optional project name (alternative to projectId)",
        },
      },
    },
  },
  {
    name: "create_project",
    description: "Create a new scraping project in Maakura.",
    inputSchema: {
      type: "object",
      properties: {
        name: {
          type: "string",
          description: "Unique name of the project",
        },
        description: {
          type: "string",
          description: "Optional description of the project",
        },
        provider: {
          type: "string",
          enum: ["github", "zyte", "direct"],
          description: "Scraper execution provider (default: 'github')",
        },
        branch: {
          type: "string",
          description: "Default Git branch (default: 'main')",
        },
        repositoryUrl: {
          type: "string",
          description: "Optional Git repository URL (e.g. 'https://github.com/owner/repo')",
        },
        autoDeploy: {
          type: "boolean",
          description: "Whether to automatically deploy on Git push (default: true)",
        },
      },
      required: ["name"],
    },
  },
  {
    name: "update_project",
    description: "Update an existing project's metadata, branch, autoDeploy setting, or linked GitHub repository.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string", description: "The UUID of the project to update" },
        name: { type: "string", description: "New project name" },
        description: { type: "string", description: "New project description" },
        branch: { type: "string", description: "Default Git branch" },
        autoDeploy: { type: "boolean", description: "Whether to auto-deploy on push" },
        githubRepositoryId: { type: "string", description: "UUID of a synced github_repositories row" },
        repositoryUrl: { type: "string", description: "Git repository URL (auto-links github_repository_id if synced)" },
      },
      required: ["projectId"],
    },
  },
  {
    name: "get_platform_settings",
    description: "Get global Maakura platform settings, including maxConcurrentRuns.",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "update_platform_settings",
    description: "Update global Maakura platform settings such as maxConcurrentRuns (number of runs that can execute concurrently across projects).",
    inputSchema: {
      type: "object",
      properties: {
        maxConcurrentRuns: {
          type: "integer",
          minimum: 1,
          description: "Maximum number of concurrent crawler runs allowed globally",
        },
      },
      required: ["maxConcurrentRuns"],
    },
  },
  {
    name: "sync_github_repositories",
    description: "Sync all GitHub App installations and repositories into Maakura's github_repositories table.",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "list_github_repositories",
    description: "List all GitHub repositories synced in Maakura.",
    inputSchema: {
      type: "object",
      properties: {
        search: { type: "string", description: "Optional case-insensitive substring filter on full_name" },
      },
    },
  },
  {
    name: "discover_spiders",
    description: "Discover Scrapy spiders/crawlers in a project's linked GitHub repository without modifying the database.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string", description: "The UUID of the project" },
        branch: { type: "string", description: "Optional Git branch override (defaults to project branch)" },
      },
      required: ["projectId"],
    },
  },
  {
    name: "add_spider",
    description: "Add or update a spider/crawler in a project.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string", description: "The UUID of the project" },
        name: { type: "string", description: "Display name of the spider" },
        spiderName: { type: "string", description: "Scrapy spider name (defaults to name)" },
        path: { type: "string", description: "Path to the spider or Scrapy project in the repo (defaults to spiderName)" },
        spiderArgs: { type: "object", description: "Optional default spider arguments JSON object" },
        enabled: { type: "boolean", description: "Whether the spider is enabled (default: true)" },
      },
      required: ["projectId", "name"],
    },
  },
  {
    name: "sync_spiders",
    description: "Discover all spiders in a project's linked GitHub repository and bulk-upsert them into the project.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string", description: "The UUID of the project" },
        branch: { type: "string", description: "Optional Git branch override (defaults to project branch)" },
      },
      required: ["projectId"],
    },
  },
  {
    name: "delete_spider",
    description: "Delete a spider/crawler from a project.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string", description: "The UUID of the project" },
        spiderId: { type: "string", description: "The UUID of the spider/crawler to delete" },
      },
      required: ["projectId", "spiderId"],
    },
  },
  {
    name: "trigger_github_build",
    description: "Trigger a real GitHub/Docker build and deployment pipeline for one spider or all enabled spiders in a project.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: { type: "string", description: "The UUID of the project" },
        branch: { type: "string", description: "Optional Git branch override" },
        spiderName: { type: "string", description: "Optional spider_name to build (omit to build all enabled spiders)" },
        crawlerId: { type: "string", description: "Optional crawler UUID to build (alternative to spiderName)" },
        commit: { type: "string", description: "Optional Git commit SHA to pin" },
      },
      required: ["projectId"],
    },
  },
  {
    name: "list_spiders",
    description: "List all crawlers / spiders registered inside a specific project.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: {
          type: "string",
          description: "The UUID of the project",
        },
      },
      required: ["projectId"],
    },
  },
  {
    name: "get_spider",
    description: "Get detailed configuration, default arguments, and schedule for a specific spider.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: {
          type: "string",
          description: "The UUID of the project",
        },
        spiderName: {
          type: "string",
          description: "The exact name of the spider (e.g. 'quotes', 'ecommerce')",
        },
      },
      required: ["projectId", "spiderName"],
    },
  },
  {
    name: "trigger_spider_run",
    description: "Trigger a new spider execution run with custom arguments, proxy settings, resource limits, and timeout.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: {
          type: "string",
          description: "The UUID of the project",
        },
        spiderName: {
          type: "string",
          description: "The spider name to execute",
        },
        spiderArgs: {
          type: "object",
          description: "Key-value arguments to pass to the spider (-a key=val)",
        },
        deploymentId: {
          type: "string",
          description: "Optional deployment UUID to run against (defaults to latest READY deployment)",
        },
        timeoutSeconds: {
          type: "number",
          description: "Optional maximum run timeout in seconds (e.g. 3600 for 1h)",
        },
        proxyUrl: {
          type: "string",
          description: "Optional proxy URL (e.g. 'http://user:pass@proxy.example.com:8080')",
        },
      },
      required: ["projectId", "spiderName"],
    },
  },
  {
    name: "get_run_status",
    description: "Check the real-time execution status, item count, duration, exit code, and errors of a crawl run.",
    inputSchema: {
      type: "object",
      properties: {
        runId: {
          type: "string",
          description: "The UUID of the crawl run",
        },
      },
      required: ["runId"],
    },
  },
  {
    name: "get_run_logs",
    description: "Retrieve stdout / stderr execution logs from a crawl run.",
    inputSchema: {
      type: "object",
      properties: {
        runId: {
          type: "string",
          description: "The UUID of the crawl run",
        },
        limit: {
          type: "number",
          description: "Maximum number of log lines to retrieve (default 100, max 1000)",
        },
        stream: {
          type: "string",
          enum: ["stdout", "stderr", "all"],
          description: "Filter by log stream (default: 'all')",
        },
      },
      required: ["runId"],
    },
  },
  {
    name: "get_run_items",
    description: "Fetch scraped dataset items collected during a crawl run.",
    inputSchema: {
      type: "object",
      properties: {
        runId: {
          type: "string",
          description: "The UUID of the crawl run",
        },
        limit: {
          type: "number",
          description: "Number of items to fetch (default 50, max 500)",
        },
        offset: {
          type: "number",
          description: "Offset index for pagination (default 0)",
        },
      },
      required: ["runId"],
    },
  },
  {
    name: "cancel_run",
    description: "Cancel an ongoing or queued crawl run.",
    inputSchema: {
      type: "object",
      properties: {
        runId: {
          type: "string",
          description: "The UUID of the crawl run to cancel",
        },
      },
      required: ["runId"],
    },
  },
  {
    name: "list_deployments",
    description: "List deployments for a project along with Docker image tags and local Docker daemon verification status.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: {
          type: "string",
          description: "The UUID of the project",
        },
      },
      required: ["projectId"],
    },
  },
  {
    name: "list_schedules",
    description: "List scheduled recurring cron crawl jobs for a project or across all projects.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: {
          type: "string",
          description: "Optional project UUID filter",
        },
      },
    },
  },
  {
    name: "update_schedule",
    description: "Enable, disable, or update a cron schedule.",
    inputSchema: {
      type: "object",
      properties: {
        scheduleId: {
          type: "string",
          description: "The UUID of the schedule",
        },
        enabled: {
          type: "boolean",
          description: "Whether the schedule is enabled",
        },
        cron: {
          type: "string",
          description: "Optional updated cron expression (e.g. '0 */6 * * *')",
        },
        spiderArgs: {
          type: "object",
          description: "Optional updated spider arguments",
        },
      },
      required: ["scheduleId"],
    },
  },
  {
    name: "list_workflows",
    description: "List automated workflows configured in Maakura.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: {
          type: "string",
          description: "Optional project UUID filter",
        },
      },
    },
  },
  {
    name: "trigger_workflow",
    description: "Execute a multi-step automation workflow.",
    inputSchema: {
      type: "object",
      properties: {
        workflowId: {
          type: "string",
          description: "The UUID of the workflow to run",
        },
        inputs: {
          type: "object",
          description: "Optional input parameters for the workflow",
        },
      },
      required: ["workflowId"],
    },
  },
  {
    name: "list_runs",
    description: "List crawl runs across the platform with optional filters by project, spider, and status.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: {
          type: "string",
          description: "Optional project UUID filter",
        },
        spiderName: {
          type: "string",
          description: "Optional spider name filter",
        },
        status: {
          type: "string",
          description: "Optional status filter (QUEUED, RUNNING, SUCCEEDED, COMPLETED, FAILED, CANCELLED, TIMEOUT, LOST)",
        },
        limit: {
          type: "number",
          description: "Maximum number of runs to return (default 20, max 100)",
        },
      },
    },
  },
  {
    name: "retry_run",
    description: "Re-run a previous crawl run with the same spider, deployment, and arguments.",
    inputSchema: {
      type: "object",
      properties: {
        runId: {
          type: "string",
          description: "The UUID of the run to retry",
        },
      },
      required: ["runId"],
    },
  },
  {
    name: "trigger_deployment",
    description: "Register a new deployment (Docker image) for a project. Idempotent: registering the same image digest or commit again returns the existing deployment.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: {
          type: "string",
          description: "The UUID of the project",
        },
        image: {
          type: "string",
          description: "Docker image reference (e.g. 'registry.example.com/spider:v1')",
        },
        imageDigest: {
          type: "string",
          description: "Optional image digest (sha256:...)",
        },
        gitCommit: {
          type: "string",
          description: "Optional git commit SHA the image was built from",
        },
        gitBranch: {
          type: "string",
          description: "Optional git branch the image was built from",
        },
        status: {
          type: "string",
          description: "Optional deployment status (default 'READY')",
        },
      },
      required: ["projectId", "image"],
    },
  },
  {
    name: "delete_deployment",
    description: "Delete a deployment record and clean up its Docker image when no other deployment references it.",
    inputSchema: {
      type: "object",
      properties: {
        deploymentId: {
          type: "string",
          description: "The UUID of the deployment",
        },
      },
      required: ["deploymentId"],
    },
  },
  {
    name: "create_schedule",
    description: "Create a recurring cron schedule for a spider within a project.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: {
          type: "string",
          description: "The UUID of the project",
        },
        name: {
          type: "string",
          description: "Display name of the schedule",
        },
        spiderName: {
          type: "string",
          description: "The spider to run on schedule",
        },
        cron: {
          type: "string",
          description: "Cron expression (e.g. '0 */6 * * *')",
        },
        spiderArgs: {
          type: "object",
          description: "Optional spider arguments",
        },
        timezone: {
          type: "string",
          description: "IANA timezone (default 'UTC')",
        },
        enabled: {
          type: "boolean",
          description: "Whether the schedule starts enabled (default true)",
        },
        maxRetries: {
          type: "number",
          description: "Optional max retries per run (default 0)",
        },
        timeoutSeconds: {
          type: "number",
          description: "Optional per-run timeout in seconds",
        },
      },
      required: ["projectId", "name", "spiderName", "cron"],
    },
  },
  {
    name: "delete_schedule",
    description: "Delete a crawl schedule permanently.",
    inputSchema: {
      type: "object",
      properties: {
        scheduleId: {
          type: "string",
          description: "The UUID of the schedule",
        },
      },
      required: ["scheduleId"],
    },
  },
  {
    name: "run_schedule_now",
    description: "Trigger an immediate run for a scheduled spider without altering the schedule's next run time.",
    inputSchema: {
      type: "object",
      properties: {
        scheduleId: {
          type: "string",
          description: "The UUID of the schedule",
        },
      },
      required: ["scheduleId"],
    },
  },
  {
    name: "create_workflow",
    description: "Create a new multi-step automation workflow.",
    inputSchema: {
      type: "object",
      properties: {
        projectId: {
          type: "string",
          description: "The UUID of the project the workflow belongs to",
        },
        name: {
          type: "string",
          description: "Unique name of the workflow",
        },
        description: {
          type: "string",
          description: "Optional description",
        },
        definition: {
          type: "object",
          description: "Workflow definition with spider steps, e.g. { steps: [{ id, name, projectId, spiderName, arguments, inputMapping }] }",
        },
        inputs: {
          type: "array",
          description: "Optional workflow input parameter definitions",
        },
      },
      required: ["projectId", "name"],
    },
  },
  {
    name: "update_workflow",
    description: "Update a workflow's name, description, or enabled state.",
    inputSchema: {
      type: "object",
      properties: {
        workflowId: {
          type: "string",
          description: "The UUID of the workflow",
        },
        name: {
          type: "string",
          description: "Optional new name",
        },
        description: {
          type: "string",
          description: "Optional new description",
        },
        enabled: {
          type: "boolean",
          description: "Enable or disable the workflow",
        },
      },
      required: ["workflowId"],
    },
  },
  {
    name: "delete_workflow",
    description: "Delete a workflow permanently.",
    inputSchema: {
      type: "object",
      properties: {
        workflowId: {
          type: "string",
          description: "The UUID of the workflow",
        },
      },
      required: ["workflowId"],
    },
  },
  {
    name: "get_workflow_run",
    description: "Get a workflow run's status along with the per-step (node) execution details.",
    inputSchema: {
      type: "object",
      properties: {
        workflowRunId: {
          type: "string",
          description: "The UUID of the workflow run",
        },
      },
      required: ["workflowRunId"],
    },
  },
  {
    name: "cancel_workflow_run",
    description: "Cancel a queued or running workflow run. In-flight spider steps are cancelled as the workflow polls.",
    inputSchema: {
      type: "object",
      properties: {
        workflowRunId: {
          type: "string",
          description: "The UUID of the workflow run to cancel",
        },
      },
      required: ["workflowRunId"],
    },
  },
  {
    name: "get_platform_stats",
    description: "Get general platform overview stats (total projects, spiders, runs today, active runs, workers).",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
]

/**
 * Execute a tool by name with arguments
 * Auth context is passed separately for tools that need it
 */
export async function executeMcpTool(name: string, args: Record<string, any> = {}, auth?: McpAuthContext): Promise<McpToolCallResult> {
  try {
    switch (name) {
      case "list_projects": {
        const limit = Math.min(Math.max(Number(args.limit) || 50, 1), 100)
        const projects = await db.sql<{
          id: string
          name: string
          description: string | null
          provider: string
          branch: string
          crawler_count: number
          deployment_count: number
          schedule_count: number
          created_at: Date
        }>`
          SELECT
            p.id,
            p.name,
            p.description,
            p.provider,
            p.branch,
            p.created_at,
            (SELECT COUNT(*)::int FROM crawlers WHERE project_id = p.id) as crawler_count,
            (SELECT COUNT(*)::int FROM deployments WHERE project_id = p.id) as deployment_count,
            (SELECT COUNT(*)::int FROM crawl_schedules WHERE project_id = p.id) as schedule_count
          FROM projects p
          ORDER BY p.name ASC
          LIMIT ${limit}
        `
        return {
          content: [{ type: "text", text: JSON.stringify(projects, null, 2) }],
        }
      }

      case "get_project": {
        let projectId = args.projectId?.trim()
        if (!projectId && args.projectName?.trim()) {
          const p = await db.sql<{ id: string }>`SELECT id FROM projects WHERE name = ${args.projectName.trim()} LIMIT 1`
          if (p.length > 0) projectId = p[0].id
        }

        if (!projectId) {
          return { content: [{ type: "text", text: "Error: projectId or valid projectName is required" }], isError: true }
        }

        const projectRows = await db.sql`SELECT * FROM projects WHERE id = ${projectId}::uuid LIMIT 1`
        if (projectRows.length === 0) {
          return { content: [{ type: "text", text: `Error: Project with ID "${projectId}" not found` }], isError: true }
        }

        const crawlers = await db.sql`SELECT id, name, spider_name, path, enabled, spider_args FROM crawlers WHERE project_id = ${projectId}::uuid`
        const deployments = await db.sql`SELECT id, image, version, status, git_commit, git_branch, created_at FROM deployments WHERE project_id = ${projectId}::uuid ORDER BY created_at DESC LIMIT 5`
        const schedules = await db.sql`SELECT id, name, spider_name, cron, timezone, enabled, next_run_at FROM crawl_schedules WHERE project_id = ${projectId}::uuid`
        const recentRuns = await db.sql`SELECT id, spider_name, status, item_count, started_at, finished_at FROM crawl_runs WHERE project_id = ${projectId}::uuid ORDER BY created_at DESC LIMIT 5`

        const summary = {
          project: projectRows[0],
          crawlers,
          deployments,
          schedules,
          recentRuns,
        }

        return {
          content: [{ type: "text", text: JSON.stringify(summary, null, 2) }],
        }
      }

      case "create_project": {
        const name = args.name?.trim()
        if (!name) return { content: [{ type: "text", text: "Error: Project name is required" }], isError: true }

        const provider = args.provider || "github"
        const branch = args.branch || "main"
        const description = args.description || null
        const autoDeploy = typeof args.autoDeploy === "boolean" ? args.autoDeploy : true
        const repositoryUrl = typeof args.repositoryUrl === "string" && args.repositoryUrl.trim()
          ? args.repositoryUrl.trim()
          : null

        let repoInfo: { provider: string | null; owner: string | null; name: string | null } = {
          provider: null,
          owner: null,
          name: null,
        }
        if (repositoryUrl) {
          try {
            repoInfo = parseRepositoryUrl(repositoryUrl)
          } catch {
            return toolError(`Error: Invalid repositoryUrl "${repositoryUrl}"`)
          }
        }

        let githubRepositoryId: string | null = null
        if (repoInfo.provider === "github" && repoInfo.owner && repoInfo.name) {
          const fullName = `${repoInfo.owner}/${repoInfo.name}`
          const repoRows = await db.sql<{ id: string }>`
            SELECT id FROM github_repositories
            WHERE LOWER(full_name) = LOWER(${fullName})
            LIMIT 1
          `
          if (repoRows.length > 0) {
            githubRepositoryId = repoRows[0].id
          }
        }

        const id = crypto.randomUUID()
        const inserted = await db.sql<{
          id: string
          name: string
          description: string | null
          github_repository_id: string | null
          provider: string
          branch: string
          auto_deploy: boolean
          repository_url: string | null
          repository_provider: string | null
          repository_owner: string | null
          repository_name: string | null
          created_at: string
        }>`
          INSERT INTO projects (
            id,
            name,
            description,
            github_repository_id,
            provider,
            branch,
            auto_deploy,
            repository_url,
            repository_provider,
            repository_owner,
            repository_name,
            created_at,
            updated_at
          )
          VALUES (
            ${id}::uuid,
            ${name},
            ${description},
            ${githubRepositoryId}::uuid,
            ${provider},
            ${branch},
            ${autoDeploy},
            ${repositoryUrl},
            ${repoInfo.provider},
            ${repoInfo.owner},
            ${repoInfo.name},
            NOW(),
            NOW()
          )
          RETURNING
            id,
            name,
            description,
            github_repository_id,
            provider,
            branch,
            auto_deploy,
            repository_url,
            repository_provider,
            repository_owner,
            repository_name,
            created_at
        `

        return {
          content: [{ type: "text", text: JSON.stringify(inserted[0], null, 2) }],
        }
      }

      case "update_project": {
        const projectId = args.projectId?.trim()
        if (!projectId) return toolError("Error: projectId is required")

        const existing = await db.sql<{
          id: string
          name: string
          description: string | null
          branch: string
          auto_deploy: boolean
          github_repository_id: string | null
          repository_url: string | null
          repository_provider: string | null
          repository_owner: string | null
          repository_name: string | null
        }>`
          SELECT id, name, description, branch, auto_deploy, github_repository_id,
                 repository_url, repository_provider, repository_owner, repository_name
          FROM projects WHERE id = ${projectId}::uuid LIMIT 1
        `
        if (existing.length === 0) return toolError(`Project "${projectId}" not found`)

        const cur = existing[0]
        const name = typeof args.name === "string" && args.name.trim() ? args.name.trim() : cur.name
        const description = args.description !== undefined ? (args.description || null) : cur.description
        const branch = typeof args.branch === "string" && args.branch.trim() ? args.branch.trim() : cur.branch
        const autoDeploy = typeof args.autoDeploy === "boolean" ? args.autoDeploy : cur.auto_deploy

        let repositoryUrl = cur.repository_url
        let repositoryProvider = cur.repository_provider
        let repositoryOwner = cur.repository_owner
        let repositoryName = cur.repository_name
        let githubRepositoryId = args.githubRepositoryId !== undefined
          ? (args.githubRepositoryId || null)
          : cur.github_repository_id

        if (args.repositoryUrl !== undefined) {
          repositoryUrl = typeof args.repositoryUrl === "string" && args.repositoryUrl.trim()
            ? args.repositoryUrl.trim()
            : null
          if (repositoryUrl) {
            try {
              const info = parseRepositoryUrl(repositoryUrl)
              repositoryProvider = info.provider
              repositoryOwner = info.owner
              repositoryName = info.name
              if (args.githubRepositoryId === undefined && info.provider === "github" && info.owner && info.name) {
                const fullName = `${info.owner}/${info.name}`
                const repoRows = await db.sql<{ id: string }>`
                  SELECT id FROM github_repositories WHERE LOWER(full_name) = LOWER(${fullName}) LIMIT 1
                `
                if (repoRows.length > 0) githubRepositoryId = repoRows[0].id
              }
            } catch {
              return toolError(`Error: Invalid repositoryUrl "${repositoryUrl}"`)
            }
          } else {
            repositoryProvider = null
            repositoryOwner = null
            repositoryName = null
          }
        }

        const updated = await db.sql`
          UPDATE projects
          SET
            name = ${name},
            description = ${description},
            branch = ${branch},
            auto_deploy = ${autoDeploy},
            github_repository_id = ${githubRepositoryId}::uuid,
            repository_url = ${repositoryUrl},
            repository_provider = ${repositoryProvider},
            repository_owner = ${repositoryOwner},
            repository_name = ${repositoryName},
            updated_at = NOW()
          WHERE id = ${projectId}::uuid
          RETURNING id, name, description, github_repository_id, provider, branch, auto_deploy,
                    repository_url, repository_provider, repository_owner, repository_name, updated_at
        `
        return { content: [{ type: "text", text: JSON.stringify(updated[0], null, 2) }] }
      }

      case "get_platform_settings": {
        const rows = await db.sql<{ key: string; value: string }>`
          SELECT key, value FROM system_settings WHERE key = 'MAX_CONCURRENT_RUNS' LIMIT 1
        `
        const raw = rows[0]?.value || process.env.MAX_CONCURRENT_RUNS || "2"
        const parsed = parseInt(raw, 10)
        const maxConcurrentRuns = Number.isFinite(parsed) && parsed >= 1 ? parsed : 2
        return {
          content: [{ type: "text", text: JSON.stringify({ maxConcurrentRuns }, null, 2) }],
        }
      }

      case "update_platform_settings": {
        const val = Number(args.maxConcurrentRuns)
        if (!Number.isInteger(val) || val < 1) {
          return toolError("Error: maxConcurrentRuns must be an integer >= 1")
        }
        await db.sql`
          INSERT INTO system_settings (key, value, is_secret, updated_at)
          VALUES ('MAX_CONCURRENT_RUNS', ${String(val)}, false, NOW())
          ON CONFLICT (key) DO UPDATE
          SET value = EXCLUDED.value, updated_at = NOW()
        `
        return {
          content: [{ type: "text", text: JSON.stringify({ updated: true, maxConcurrentRuns: val }, null, 2) }],
        }
      }

      case "sync_github_repositories": {
        const { syncAllGitHubInstallations, getConnectedRepositories } = await import("../github/app-auth")
        await syncAllGitHubInstallations()
        const repos = await getConnectedRepositories(false)
        return {
          content: [{
            type: "text",
            text: JSON.stringify({
              synced: true,
              totalConnectedRepositories: repos.length,
              repositories: repos.map((r: any) => ({
                id: r.id,
                full_name: r.full_name,
                default_branch: r.default_branch,
                private: r.private,
              })),
            }, null, 2),
          }],
        }
      }

      case "list_github_repositories": {
        const search = typeof args.search === "string" && args.search.trim() ? args.search.trim() : null
        const repos = search
          ? await db.sql`
              SELECT id, github_id, owner, name, full_name, default_branch, private, installation_id
              FROM github_repositories
              WHERE LOWER(full_name) LIKE LOWER(${"%" + search + "%"})
              ORDER BY full_name ASC
            `
          : await db.sql`
              SELECT id, github_id, owner, name, full_name, default_branch, private, installation_id
              FROM github_repositories
              ORDER BY full_name ASC
            `
        return { content: [{ type: "text", text: JSON.stringify(repos, null, 2) }] }
      }

      case "discover_spiders": {
        const projectId = args.projectId?.trim()
        if (!projectId) return toolError("Error: projectId is required")

        const projRows = await db.sql<{ github_repository_id: string | null; branch: string }>`
          SELECT github_repository_id, branch FROM projects WHERE id = ${projectId}::uuid LIMIT 1
        `
        if (projRows.length === 0) return toolError(`Project "${projectId}" not found`)
        const githubRepositoryId = projRows[0].github_repository_id
        if (!githubRepositoryId) {
          return toolError("Error: Project has no linked github_repository_id. Sync GitHub repos and link one first.")
        }

        const branch = (typeof args.branch === "string" && args.branch.trim()) || projRows[0].branch || "main"
        const { discoverCrawlersInRepository } = await import("../github/crawler-discovery")
        const discovery = await discoverCrawlersInRepository(githubRepositoryId, branch)
        return { content: [{ type: "text", text: JSON.stringify(discovery, null, 2) }] }
      }

      case "add_spider": {
        const projectId = args.projectId?.trim()
        const name = args.name?.trim()
        if (!projectId || !name) return toolError("Error: projectId and name are required")

        const spiderName = (typeof args.spiderName === "string" && args.spiderName.trim()) || name
        const path = (typeof args.path === "string" && args.path.trim()) || spiderName
        const enabled = typeof args.enabled === "boolean" ? args.enabled : true
        const spiderArgs = args.spiderArgs && typeof args.spiderArgs === "object" ? args.spiderArgs : {}
        const id = crypto.randomUUID()

        const inserted = await db.sql`
          INSERT INTO crawlers (id, project_id, name, spider_name, path, enabled, spider_args, created_at, updated_at)
          VALUES (
            ${id}::uuid,
            ${projectId}::uuid,
            ${name},
            ${spiderName},
            ${path},
            ${enabled},
            ${JSON.stringify(spiderArgs)}::jsonb,
            NOW(),
            NOW()
          )
          ON CONFLICT (project_id, spider_name) DO UPDATE
          SET
            name = EXCLUDED.name,
            path = EXCLUDED.path,
            enabled = EXCLUDED.enabled,
            spider_args = EXCLUDED.spider_args,
            updated_at = NOW()
          RETURNING id, project_id, name, spider_name, path, enabled, spider_args, created_at, updated_at
        `
        return { content: [{ type: "text", text: JSON.stringify(inserted[0], null, 2) }] }
      }

      case "sync_spiders": {
        const projectId = args.projectId?.trim()
        if (!projectId) return toolError("Error: projectId is required")

        const projRows = await db.sql<{ github_repository_id: string | null; branch: string }>`
          SELECT github_repository_id, branch FROM projects WHERE id = ${projectId}::uuid LIMIT 1
        `
        if (projRows.length === 0) return toolError(`Project "${projectId}" not found`)
        const githubRepositoryId = projRows[0].github_repository_id
        if (!githubRepositoryId) {
          return toolError("Error: Project has no linked github_repository_id. Sync GitHub repos and link one first.")
        }

        const branch = (typeof args.branch === "string" && args.branch.trim()) || projRows[0].branch || "main"
        const { discoverCrawlersInRepository } = await import("../github/crawler-discovery")
        const discovery = await discoverCrawlersInRepository(githubRepositoryId, branch)
        const discovered = discovery?.crawlers || []

        const synced: any[] = []
        for (const c of discovered) {
          const id = crypto.randomUUID()
          const rows = await db.sql`
            INSERT INTO crawlers (id, project_id, name, spider_name, path, enabled, created_at, updated_at)
            VALUES (${id}::uuid, ${projectId}::uuid, ${c.name}, ${c.spiderName}, ${c.path}, true, NOW(), NOW())
            ON CONFLICT (project_id, spider_name) DO UPDATE
            SET name = EXCLUDED.name, path = EXCLUDED.path, enabled = true, updated_at = NOW()
            RETURNING id, name, spider_name, path, enabled
          `
          if (rows[0]) synced.push(rows[0])
        }

        return {
          content: [{
            type: "text",
            text: JSON.stringify({
              discoveredCount: discovered.length,
              syncedCount: synced.length,
              spiders: synced,
            }, null, 2),
          }],
        }
      }

      case "delete_spider": {
        const projectId = args.projectId?.trim()
        const spiderId = args.spiderId?.trim()
        if (!projectId || !spiderId) return toolError("Error: projectId and spiderId are required")

        const deleted = await db.sql<{ id: string; spider_name: string }>`
          DELETE FROM crawlers
          WHERE id = ${spiderId}::uuid AND project_id = ${projectId}::uuid
          RETURNING id, spider_name
        `
        if (deleted.length === 0) return toolError(`Spider "${spiderId}" not found in project "${projectId}"`)
        return { content: [{ type: "text", text: JSON.stringify({ deleted: true, spider: deleted[0] }, null, 2) }] }
      }

      case "trigger_github_build": {
        const projectId = args.projectId?.trim()
        if (!projectId) return toolError("Error: projectId is required")

        const branch = typeof args.branch === "string" && args.branch.trim() ? args.branch.trim() : undefined
        const commit = typeof args.commit === "string" && args.commit.trim() ? args.commit.trim() : undefined
        const crawlerId = typeof args.crawlerId === "string" && args.crawlerId.trim() ? args.crawlerId.trim() : undefined
        const spiderName = typeof args.spiderName === "string" && args.spiderName.trim() ? args.spiderName.trim() : undefined

        let targetCrawlers: { id: string; name: string; spider_name: string }[]
        if (crawlerId) {
          targetCrawlers = await db.sql<{ id: string; name: string; spider_name: string }>`
            SELECT id, name, spider_name FROM crawlers
            WHERE id = ${crawlerId}::uuid AND project_id = ${projectId}::uuid
            LIMIT 1
          `
        } else if (spiderName) {
          targetCrawlers = await db.sql<{ id: string; name: string; spider_name: string }>`
            SELECT id, name, spider_name FROM crawlers
            WHERE spider_name = ${spiderName} AND project_id = ${projectId}::uuid
            LIMIT 1
          `
        } else {
          targetCrawlers = await db.sql<{ id: string; name: string; spider_name: string }>`
            SELECT id, name, spider_name FROM crawlers
            WHERE project_id = ${projectId}::uuid AND enabled = true
          `
        }

        if (targetCrawlers.length === 0) {
          return toolError("Error: No matching enabled spiders found in this project to build. Run sync_spiders or add_spider first.")
        }

        const { BuildService } = await import("../services/build-service")
        const deployments: any[] = []
        for (const c of targetCrawlers) {
          const d = await BuildService.buildAndDeployCrawler({
            projectId,
            crawlerId: c.id,
            gitBranch: branch,
            gitCommit: commit,
          })
          deployments.push(d)
        }

        return {
          content: [{
            type: "text",
            text: JSON.stringify({ triggeredCount: deployments.length, deployments }, null, 2),
          }],
        }
      }

      case "list_spiders": {
        const projectId = args.projectId?.trim()
        if (!projectId) return { content: [{ type: "text", text: "Error: projectId is required" }], isError: true }

        const crawlers = await db.sql`
          SELECT id, name, spider_name, path, enabled, spider_args, created_at
          FROM crawlers
          WHERE project_id = ${projectId}::uuid
          ORDER BY spider_name ASC
        `
        return {
          content: [{ type: "text", text: JSON.stringify(crawlers, null, 2) }],
        }
      }

      case "get_spider": {
        const projectId = args.projectId?.trim()
        const spiderName = args.spiderName?.trim()
        if (!projectId || !spiderName) {
          return { content: [{ type: "text", text: "Error: projectId and spiderName are required" }], isError: true }
        }

        const spiderRows = await db.sql`
          SELECT * FROM crawlers
          WHERE project_id = ${projectId}::uuid AND spider_name = ${spiderName}
          LIMIT 1
        `
        if (spiderRows.length === 0) {
          return { content: [{ type: "text", text: `Spider "${spiderName}" not found in project` }], isError: true }
        }

        const schedules = await db.sql`
          SELECT id, name, cron, enabled, next_run_at
          FROM crawl_schedules
          WHERE project_id = ${projectId}::uuid AND spider_name = ${spiderName}
        `

        const recentRuns = await db.sql`
          SELECT id, status, item_count, started_at, finished_at, error
          FROM crawl_runs
          WHERE project_id = ${projectId}::uuid AND spider_name = ${spiderName}
          ORDER BY created_at DESC
          LIMIT 5
        `

        return {
          content: [{ type: "text", text: JSON.stringify({ spider: spiderRows[0], schedules, recentRuns }, null, 2) }],
        }
      }

      case "trigger_spider_run": {
        const projectId = args.projectId?.trim()
        const spiderName = args.spiderName?.trim()
        if (!projectId || !spiderName) {
          return { content: [{ type: "text", text: "Error: projectId and spiderName are required" }], isError: true }
        }

        // Fetch deployment
        let targetDeploymentId = args.deploymentId?.trim() || null
        if (!targetDeploymentId) {
          const depRows = await db.sql<{ id: string }>`
            SELECT d.id
            FROM deployments d
            LEFT JOIN crawlers c ON c.id = d.crawler_id
            WHERE d.project_id = ${projectId}::uuid
              AND d.status = 'READY'
              AND (c.spider_name = ${spiderName} OR d.crawler_id IS NULL)
            ORDER BY d.created_at DESC
            LIMIT 1
          `
          if (depRows.length > 0) {
            targetDeploymentId = depRows[0].id
          }
        }

        const spiderArgs = args.spiderArgs || {}
        const proxyConfig = args.proxyUrl ? { enabled: true, proxyUrl: args.proxyUrl } : null
        const timeoutSeconds = args.timeoutSeconds ? Number(args.timeoutSeconds) : null

        const runId = crypto.randomUUID()
        const inserted = await db.sql<{ id: string; spider_name: string; status: string; started_at: Date }>`
          INSERT INTO crawl_runs (
            id,
            project_id,
            deployment_id,
            trigger_type,
            provider,
            spider_name,
            status,
            spider_args,
            proxy_config,
            timeout_seconds,
            started_at,
            created_at,
            updated_at
          )
          VALUES (
            ${runId}::uuid,
            ${projectId}::uuid,
            ${targetDeploymentId ? `${targetDeploymentId}::uuid` : null},
            'MCP_AGENT',
            'docker',
            ${spiderName},
            'QUEUED',
            ${JSON.stringify(spiderArgs)}::jsonb,
            ${proxyConfig ? JSON.stringify(proxyConfig) : null}::jsonb,
            ${timeoutSeconds},
            NOW(),
            NOW(),
            NOW()
          )
          RETURNING id, spider_name, status, started_at
        `

        return {
          content: [{
            type: "text",
            text: JSON.stringify({
              success: true,
              message: `Spider run for "${spiderName}" triggered successfully`,
              run: inserted[0],
            }, null, 2),
          }],
        }
      }

      case "get_run_status": {
        const runId = args.runId?.trim()
        if (!runId) return { content: [{ type: "text", text: "Error: runId is required" }], isError: true }

        const runRows = await db.sql`
          SELECT
            id,
            project_id,
            spider_name,
            status,
            item_count,
            started_at,
            finished_at,
            exit_code,
            error,
            retry_count,
            max_retries,
            timeout_seconds,
            created_at
          FROM crawl_runs
          WHERE id = ${runId}::uuid
          LIMIT 1
        `

        if (runRows.length === 0) {
          return { content: [{ type: "text", text: `Error: Run with ID "${runId}" not found` }], isError: true }
        }

        return {
          content: [{ type: "text", text: JSON.stringify(runRows[0], null, 2) }],
        }
      }

      case "get_run_logs": {
        const runId = args.runId?.trim()
        if (!runId) return { content: [{ type: "text", text: "Error: runId is required" }], isError: true }

        const limit = Math.min(Math.max(Number(args.limit) || 100, 1), 1000)
        const stream = args.stream || "all"

        const logs = stream === "all"
          ? await db.sql<{ id: number; stream: string; message: string; timestamp: Date }>`
              SELECT id, stream, message, timestamp
              FROM crawl_logs
              WHERE run_id = ${runId}::uuid
              ORDER BY id ASC
              LIMIT ${limit}
            `
          : await db.sql<{ id: number; stream: string; message: string; timestamp: Date }>`
              SELECT id, stream, message, timestamp
              FROM crawl_logs
              WHERE run_id = ${runId}::uuid AND stream = ${stream}
              ORDER BY id ASC
              LIMIT ${limit}
            `

        return {
          content: [{ type: "text", text: JSON.stringify(logs, null, 2) }],
        }
      }

      case "get_run_items": {
        const runId = args.runId?.trim()
        if (!runId) return { content: [{ type: "text", text: "Error: runId is required" }], isError: true }

        const limit = Math.min(Math.max(Number(args.limit) || 50, 1), 500)
        const offset = Math.max(Number(args.offset) || 0, 0)

        const totalRows = await db.sql<{ count: number }>`
          SELECT COUNT(*)::int as count FROM crawl_items WHERE run_id = ${runId}::uuid
        `
        const total = totalRows[0]?.count || 0

        const items = await db.sql<{ id: number; item: any; created_at: Date }>`
          SELECT id, item, created_at
          FROM crawl_items
          WHERE run_id = ${runId}::uuid
          ORDER BY id ASC
          LIMIT ${limit} OFFSET ${offset}
        `

        return {
          content: [{
            type: "text",
            text: JSON.stringify({
              runId,
              totalItems: total,
              limit,
              offset,
              items: items.map((r) => r.item),
            }, null, 2),
          }],
        }
      }

      case "cancel_run": {
        const runId = args.runId?.trim()
        if (!runId) return { content: [{ type: "text", text: "Error: runId is required" }], isError: true }

        const updated = await db.sql<{ id: string; status: string }>`
          UPDATE crawl_runs
          SET status = 'CANCELLED', finished_at = NOW()
          WHERE id = ${runId}::uuid AND status IN ('QUEUED', 'RUNNING')
          RETURNING id, status
        `

        if (updated.length === 0) {
          return { content: [{ type: "text", text: `Run "${runId}" was not in a cancellable state (QUEUED or RUNNING)` }], isError: true }
        }

        return {
          content: [{ type: "text", text: JSON.stringify({ success: true, message: `Run ${runId} cancelled` }, null, 2) }],
        }
      }

      case "list_deployments": {
        const projectId = args.projectId?.trim()
        if (!projectId) return { content: [{ type: "text", text: "Error: projectId is required" }], isError: true }

        const deployments = await db.sql<{
          id: string
          image: string
          image_digest: string | null
          git_commit: string | null
          git_branch: string | null
          version: string | null
          status: string
          created_at: Date
        }>`
          SELECT id, image, image_digest, git_commit, git_branch, version, status, created_at
          FROM deployments
          WHERE project_id = ${projectId}::uuid
          ORDER BY created_at DESC
          LIMIT 20
        `

        const checkResults = await DockerImageService.checkDeployments(
          deployments.map((d) => ({
            id: d.id,
            image: d.image,
            imageDigest: d.image_digest,
            gitCommit: d.git_commit,
          }))
        )

        const augmented = deployments.map((d) => ({
          ...d,
          dockerImageStatus: checkResults[d.id] || { exists: null, location: "none" },
        }))

        return {
          content: [{ type: "text", text: JSON.stringify(augmented, null, 2) }],
        }
      }

      case "list_schedules": {
        const projectId = args.projectId?.trim()
        const schedules = projectId
          ? await db.sql`
              SELECT s.*, p.name as project_name
              FROM crawl_schedules s
              JOIN projects p ON p.id = s.project_id
              WHERE s.project_id = ${projectId}::uuid
              ORDER BY s.name ASC
            `
          : await db.sql`
              SELECT s.*, p.name as project_name
              FROM crawl_schedules s
              JOIN projects p ON p.id = s.project_id
              ORDER BY p.name ASC, s.name ASC
            `

        return {
          content: [{ type: "text", text: JSON.stringify(schedules, null, 2) }],
        }
      }

      case "update_schedule": {
        const scheduleId = args.scheduleId?.trim()
        if (!scheduleId) return { content: [{ type: "text", text: "Error: scheduleId is required" }], isError: true }

        const updates: string[] = []
        if (typeof args.enabled === "boolean") {
          await db.sql`UPDATE crawl_schedules SET enabled = ${args.enabled}, updated_at = NOW() WHERE id = ${scheduleId}::uuid`
        }
        if (args.cron?.trim()) {
          await db.sql`UPDATE crawl_schedules SET cron = ${args.cron.trim()}, updated_at = NOW() WHERE id = ${scheduleId}::uuid`
        }
        if (args.spiderArgs && typeof args.spiderArgs === "object") {
          await db.sql`UPDATE crawl_schedules SET spider_args = ${JSON.stringify(args.spiderArgs)}::jsonb, updated_at = NOW() WHERE id = ${scheduleId}::uuid`
        }

        const schedule = await db.sql`SELECT * FROM crawl_schedules WHERE id = ${scheduleId}::uuid LIMIT 1`
        return {
          content: [{ type: "text", text: JSON.stringify(schedule[0] || {}, null, 2) }],
        }
      }

      case "list_workflows": {
        const projectId = args.projectId?.trim()
        const workflows = projectId
          ? await db.sql`SELECT * FROM workflows WHERE project_id = ${projectId}::uuid ORDER BY name ASC`
          : await db.sql`SELECT * FROM workflows ORDER BY name ASC`

        return {
          content: [{ type: "text", text: JSON.stringify(workflows, null, 2) }],
        }
      }

      case "trigger_workflow": {
        const workflowId = args.workflowId?.trim()
        if (!workflowId) return { content: [{ type: "text", text: "Error: workflowId is required" }], isError: true }

        // Verify the user has permission to run workflows via MCP auth context
        if (auth && !auth.role) {
          return { content: [{ type: "text", text: "Error: MCP authentication required with valid role" }], isError: true }
        }

        const res = await runWorkflow(workflowId, args.inputs || {})
        if (!res.success) {
          return { content: [{ type: "text", text: `Error triggering workflow: ${res.error}` }], isError: true }
        }

        return {
          content: [{ type: "text", text: JSON.stringify(res.data, null, 2) }],
        }
      }

      case "list_runs": {
        const limit = Math.min(Math.max(Number(args.limit) || 20, 1), 100)
        const conditions: string[] = []
        const params: any[] = []

        if (args.projectId?.trim()) {
          params.push(args.projectId.trim())
          conditions.push(`project_id = $${params.length}::uuid`)
        }
        if (args.spiderName?.trim()) {
          params.push(args.spiderName.trim())
          conditions.push(`spider_name = $${params.length}`)
        }
        if (args.status?.trim()) {
          params.push(args.status.trim().toUpperCase())
          conditions.push(`status = $${params.length}`)
        }
        params.push(limit)

        const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : ""
        const runs = await db.query(
          `SELECT id, project_id, spider_name, status, trigger_type, provider, item_count,
                  started_at, finished_at, error, created_at
           FROM crawl_runs ${where}
           ORDER BY created_at DESC
           LIMIT $${params.length}`,
          params
        )

        return {
          content: [{ type: "text", text: JSON.stringify(runs, null, 2) }],
        }
      }

      case "retry_run": {
        const runId = args.runId?.trim()
        if (!runId) return toolError("Error: runId is required")

        const origRows = await db.query<{
          project_id: string
          deployment_id: string | null
          spider_name: string
          spider_args: Record<string, any> | null
          provider: string
          timeout_seconds: number | null
        }>(
          `SELECT project_id, deployment_id, spider_name, spider_args, provider, timeout_seconds
           FROM crawl_runs WHERE id = $1::uuid LIMIT 1`,
          [runId]
        )
        if (origRows.length === 0) {
          return toolError(`Error: Run with ID "${runId}" not found`)
        }
        const src = origRows[0]
        const spiderArgs = src.spider_args || {}

        const runId2 = crypto.randomUUID()
        if (src.provider === "zyte") {
          const jobId = await zyteScheduleRun(src.project_id, src.spider_name, spiderArgs)
          await db.query(
            `INSERT INTO crawl_runs (id, project_id, trigger_type, provider, external_job_id, container_id, spider_name, status, spider_args, timeout_seconds, started_at, created_at, updated_at)
             VALUES ($1::uuid, $2::uuid, 'MCP_AGENT', 'zyte', $3, $3, $4, 'RUNNING', $5::jsonb, $6, NOW(), NOW(), NOW())`,
            [runId2, src.project_id, jobId, src.spider_name, JSON.stringify(spiderArgs), src.timeout_seconds]
          )
          return {
            content: [{ type: "text", text: JSON.stringify({ success: true, runId: runId2, provider: "zyte", jobId }, null, 2) }],
          }
        }

        await db.query(
          `INSERT INTO crawl_runs (id, project_id, deployment_id, trigger_type, provider, spider_name, status, max_retries, spider_args, timeout_seconds, created_at, updated_at)
           VALUES ($1::uuid, $2::uuid, $3::uuid, 'MCP_AGENT', 'docker', $4, 'QUEUED', 3, $5::jsonb, $6, NOW(), NOW())`,
          [runId2, src.project_id, src.deployment_id, src.spider_name, JSON.stringify(spiderArgs), src.timeout_seconds]
        )
        return {
          content: [{ type: "text", text: JSON.stringify({ success: true, runId: runId2, provider: "docker" }, null, 2) }],
        }
      }

      case "trigger_deployment": {
        const projectId = args.projectId?.trim()
        const image = args.image?.trim()
        if (!projectId || !image) return toolError("Error: projectId and image are required")

        const projectRows = await db.sql`SELECT id FROM projects WHERE id = ${projectId}::uuid LIMIT 1`
        if (projectRows.length === 0) {
          return toolError(`Error: Project with ID "${projectId}" not found`)
        }

        const imageDigest = args.imageDigest?.trim() || null
        const gitCommit = args.gitCommit?.trim() || null
        const gitBranch = args.gitBranch?.trim() || null
        const status = args.status?.trim() || "READY"

        // Idempotent registration: same digest, or same image + commit, or same image with neither
        const existing = await db.sql<{ id: string; image: string; status: string; created_at: Date }>`
          SELECT id, image, status, created_at
          FROM deployments
          WHERE project_id = ${projectId}::uuid
            AND (
              (${imageDigest}::text IS NOT NULL AND image_digest = ${imageDigest})
              OR (image = ${image} AND ${gitCommit}::text IS NOT NULL AND git_commit = ${gitCommit})
              OR (image = ${image} AND image_digest IS NULL AND ${gitCommit}::text IS NULL)
            )
          ORDER BY created_at DESC
          LIMIT 1
        `
        if (existing.length > 0) {
          return {
            content: [{
              type: "text",
              text: JSON.stringify({ success: true, isNew: false, deployment: existing[0] }, null, 2),
            }],
          }
        }

        const deploymentId = crypto.randomUUID()
        const inserted = await db.sql<{ id: string; image: string; status: string; created_at: Date }>`
          INSERT INTO deployments (id, project_id, image, image_digest, git_commit, git_branch, status, metadata, created_at)
          VALUES (
            ${deploymentId}::uuid,
            ${projectId}::uuid,
            ${image},
            ${imageDigest},
            ${gitCommit},
            ${gitBranch},
            ${status},
            ${JSON.stringify({ source: "mcp" })}::jsonb,
            NOW()
          )
          RETURNING id, image, status, created_at
        `

        return {
          content: [{ type: "text", text: JSON.stringify({ success: true, isNew: true, deployment: inserted[0] }, null, 2) }],
        }
      }

      case "delete_deployment": {
        const deploymentId = args.deploymentId?.trim()
        if (!deploymentId) return toolError("Error: deploymentId is required")

        const depRows = await db.sql<{ id: string; image: string; image_digest: string | null }>`
          SELECT id, image, image_digest FROM deployments WHERE id = ${deploymentId}::uuid
        `
        if (depRows.length === 0) {
          return toolError(`Error: Deployment with ID "${deploymentId}" not found`)
        }

        await db.sql`DELETE FROM deployments WHERE id = ${deploymentId}::uuid`

        const image = depRows[0].image
        if (image) {
          try {
            const remaining = await db.sql<{ count: number }>`
              SELECT COUNT(*)::int as count FROM deployments WHERE image = ${image}
            `
            if (!remaining[0] || remaining[0].count === 0) {
              await DockerImageService.removeImage(image)
            }
            await DockerImageService.pruneDanglingImages()
          } catch (err: any) {
            console.warn("[MCP] Error during post-deletion image cleanup:", err)
          }
        }

        return {
          content: [{ type: "text", text: JSON.stringify({ success: true, deploymentId, deleted: true }, null, 2) }],
        }
      }

      case "create_schedule": {
        const projectId = args.projectId?.trim()
        const name = args.name?.trim()
        const spiderName = args.spiderName?.trim()
        const cron = args.cron?.trim()
        if (!projectId || !name || !spiderName || !cron) {
          return toolError("Error: projectId, name, spiderName, and cron are required")
        }

        const projectRows = await db.sql`SELECT id FROM projects WHERE id = ${projectId}::uuid LIMIT 1`
        if (projectRows.length === 0) {
          return toolError(`Error: Project with ID "${projectId}" not found`)
        }

        const tz = args.timezone?.trim() || "UTC"
        const enabled = args.enabled ?? true
        const maxRetries = Number(args.maxRetries) || 0
        const timeoutSeconds = args.timeoutSeconds ? Number(args.timeoutSeconds) : null
        const spiderArgs = args.spiderArgs && typeof args.spiderArgs === "object" ? args.spiderArgs : {}
        const nextRunAt = calculateNextRunDate(cron, tz)

        const scheduleId = crypto.randomUUID()
        const inserted = await db.sql<{ id: string; name: string; cron: string; next_run_at: Date }>`
          INSERT INTO crawl_schedules (
            id, project_id, spider_name, name, cron, timezone, spider_args,
            max_retries, timeout_seconds, misfire_policy, enabled, next_run_at, created_at, updated_at
          )
          VALUES (
            ${scheduleId}::uuid,
            ${projectId}::uuid,
            ${spiderName},
            ${name},
            ${cron},
            ${tz},
            ${JSON.stringify(spiderArgs)}::jsonb,
            ${maxRetries},
            ${timeoutSeconds},
            'RUN_ONCE',
            ${enabled},
            ${nextRunAt.toISOString()}::timestamptz,
            NOW(),
            NOW()
          )
          RETURNING id, name, cron, next_run_at
        `

        await zyteSyncPeriodicJob(projectId, {
          month: cron.split(/\s+/)[3] || "*",
          day: cron.split(/\s+/)[4] || "*",
          dayofmonth: cron.split(/\s+/)[2] || "*",
          hour: cron.split(/\s+/)[1] || "*",
          minutes_shift: cron.split(/\s+/)[0] === "*" ? "0" : cron.split(/\s+/)[0],
          disabled: !enabled,
          description: name,
          spiders: [{ name: spiderName, priority: 2, spider_args: spiderArgs }],
        })

        return {
          content: [{ type: "text", text: JSON.stringify({ success: true, schedule: inserted[0] }, null, 2) }],
        }
      }

      case "delete_schedule": {
        const scheduleId = args.scheduleId?.trim()
        if (!scheduleId) return toolError("Error: scheduleId is required")

        const schedRows = await db.query<{ id: string; project_id: string }>(
          `SELECT id, project_id FROM crawl_schedules WHERE id = $1::uuid LIMIT 1`,
          [scheduleId]
        )
        if (schedRows.length === 0) {
          return toolError(`Error: Schedule with ID "${scheduleId}" not found`)
        }

        await db.sql`DELETE FROM crawl_schedules WHERE id = ${scheduleId}::uuid`

        // Best-effort removal of the matching periodic job on Zyte Cloud
        try {
          const projRows = await db.query<{ provider: string; zyte_project_id: string | null }>(
            `SELECT provider, zyte_project_id FROM projects WHERE id = $1::uuid LIMIT 1`,
            [schedRows[0].project_id]
          )
          const project = projRows[0]
          if (project?.provider === "zyte" && project.zyte_project_id) {
            const { ZyteScrapyCloudClient } = await import("../zyte/client")
            await ZyteScrapyCloudClient.deletePeriodicJob(project.zyte_project_id, scheduleId)
          }
        } catch (err) {
          console.warn("[MCP] Failed to delete periodic job from Zyte Cloud:", err)
        }

        return {
          content: [{ type: "text", text: JSON.stringify({ success: true, scheduleId, deleted: true }, null, 2) }],
        }
      }

      case "run_schedule_now": {
        const scheduleId = args.scheduleId?.trim()
        if (!scheduleId) return toolError("Error: scheduleId is required")

        const schedRows = await db.query<{
          id: string
          project_id: string
          spider_name: string
          spider_args: Record<string, any> | null
          max_retries: number
          timeout_seconds: number | null
        }>(
          `SELECT id, project_id, spider_name, spider_args, max_retries, timeout_seconds
           FROM crawl_schedules WHERE id = $1::uuid LIMIT 1`,
          [scheduleId]
        )
        if (schedRows.length === 0) {
          return toolError(`Error: Schedule with ID "${scheduleId}" not found`)
        }
        const schedule = schedRows[0]
        const spiderArgs = schedule.spider_args || {}

        const projRows = await db.query<{ provider: string }>(
          `SELECT provider FROM projects WHERE id = $1::uuid LIMIT 1`,
          [schedule.project_id]
        )
        const provider = projRows[0]?.provider || "docker"

        const runId = crypto.randomUUID()
        if (provider === "zyte") {
          const jobId = await zyteScheduleRun(schedule.project_id, schedule.spider_name, spiderArgs)
          await db.query(
            `INSERT INTO crawl_runs (id, project_id, schedule_id, trigger_type, provider, external_job_id, container_id, spider_name, status, spider_args, timeout_seconds, started_at, max_retries, created_at, updated_at)
             VALUES ($1::uuid, $2::uuid, $3::uuid, 'MCP_AGENT', 'zyte', $4, $4, $5, 'RUNNING', $6::jsonb, $7, NOW(), $8, NOW(), NOW())`,
            [runId, schedule.project_id, scheduleId, jobId, schedule.spider_name, JSON.stringify(spiderArgs), schedule.timeout_seconds, schedule.max_retries]
          )
          return {
            content: [{ type: "text", text: JSON.stringify({ success: true, runId, provider: "zyte", jobId }, null, 2) }],
          }
        }

        const depRows = await db.sql<{ id: string }>`
          SELECT d.id
          FROM deployments d
          LEFT JOIN crawlers c ON d.crawler_id = c.id
          WHERE d.project_id = ${schedule.project_id}::uuid
            AND d.status = 'READY'
            AND (c.spider_name = ${schedule.spider_name} OR d.crawler_id IS NULL)
          ORDER BY d.created_at DESC
          LIMIT 1
        `
        if (depRows.length === 0) {
          return toolError(`Error: No READY deployment found for spider "${schedule.spider_name}". Please build or deploy the crawler first.`)
        }

        await db.query(
          `INSERT INTO crawl_runs (id, project_id, deployment_id, schedule_id, trigger_type, provider, spider_name, status, spider_args, timeout_seconds, max_retries, created_at, updated_at)
           VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'MCP_AGENT', 'docker', $5, 'QUEUED', $6::jsonb, $7, $8, NOW(), NOW())`,
          [runId, schedule.project_id, depRows[0].id, scheduleId, schedule.spider_name, JSON.stringify(spiderArgs), schedule.timeout_seconds, schedule.max_retries]
        )

        return {
          content: [{ type: "text", text: JSON.stringify({ success: true, runId, provider: "docker" }, null, 2) }],
        }
      }

      case "create_workflow": {
        const projectId = args.projectId?.trim()
        const name = args.name?.trim()
        if (!projectId || !name) return toolError("Error: projectId and name are required")

        const projectRows = await db.sql`SELECT id FROM projects WHERE id = ${projectId}::uuid LIMIT 1`
        if (projectRows.length === 0) {
          return toolError(`Error: Project with ID "${projectId}" not found`)
        }

        const workflow = await workflowQueries.createWorkflow({
          projectId,
          name,
          description: args.description?.trim() || undefined,
          definition: args.definition || undefined,
          inputs: Array.isArray(args.inputs) ? args.inputs : undefined,
          createdBy: auth?.userId,
        })

        return {
          content: [{ type: "text", text: JSON.stringify({ success: true, workflow }, null, 2) }],
        }
      }

      case "update_workflow": {
        const workflowId = args.workflowId?.trim()
        if (!workflowId) return toolError("Error: workflowId is required")

        const workflow = await workflowQueries.updateWorkflow(workflowId, {
          name: args.name?.trim(),
          description: args.description?.trim(),
          enabled: typeof args.enabled === "boolean" ? args.enabled : undefined,
        })
        if (!workflow) {
          return toolError(`Error: Workflow with ID "${workflowId}" not found`)
        }

        return {
          content: [{ type: "text", text: JSON.stringify({ success: true, workflow }, null, 2) }],
        }
      }

      case "delete_workflow": {
        const workflowId = args.workflowId?.trim()
        if (!workflowId) return toolError("Error: workflowId is required")

        const deleted = await workflowQueries.deleteWorkflow(workflowId)
        if (!deleted) {
          return toolError(`Error: Workflow with ID "${workflowId}" not found`)
        }

        return {
          content: [{ type: "text", text: JSON.stringify({ success: true, workflowId, deleted: true }, null, 2) }],
        }
      }

      case "get_workflow_run": {
        const workflowRunId = args.workflowRunId?.trim()
        if (!workflowRunId) return toolError("Error: workflowRunId is required")

        const run = await workflowQueries.getWorkflowRun(workflowRunId)
        if (!run) {
          return toolError(`Error: Workflow run with ID "${workflowRunId}" not found`)
        }

        const nodeRuns = await workflowQueries.listWorkflowNodeRuns(workflowRunId)
        return {
          content: [{ type: "text", text: JSON.stringify({ ...run, nodeRuns }, null, 2) }],
        }
      }

      case "cancel_workflow_run": {
        const workflowRunId = args.workflowRunId?.trim()
        if (!workflowRunId) return toolError("Error: workflowRunId is required")

        const run = await workflowQueries.getWorkflowRun(workflowRunId)
        if (!run) {
          return toolError(`Error: Workflow run with ID "${workflowRunId}" not found`)
        }
        if (!["PENDING", "QUEUED", "RUNNING"].includes(run.status)) {
          return toolError(`Workflow run is already in a terminal state (${run.status})`)
        }

        await workflowQueries.updateWorkflowRunStatus(workflowRunId, "CANCELLED")
        return {
          content: [{ type: "text", text: JSON.stringify({ success: true, workflowRunId, status: "CANCELLED" }, null, 2) }],
        }
      }

      case "get_platform_stats": {
        const counts = await db.sql<{
          project_count: number
          crawler_count: number
          run_count_today: number
          active_run_count: number
        }>`
          SELECT
            (SELECT COUNT(*)::int FROM projects) as project_count,
            (SELECT COUNT(*)::int FROM crawlers) as crawler_count,
            (SELECT COUNT(*)::int FROM crawl_runs WHERE created_at >= CURRENT_DATE) as run_count_today,
            (SELECT COUNT(*)::int FROM crawl_runs WHERE status IN ('QUEUED', 'RUNNING')) as active_run_count
        `

        return {
          content: [{
            type: "text",
            text: JSON.stringify({
              platform: "Maakura Scrapy Platform",
              version: "1.0.0",
              stats: counts[0] || {},
              timestamp: new Date().toISOString(),
            }, null, 2),
          }],
        }
      }

      default:
        return {
          content: [{ type: "text", text: `Unknown tool "${name}"` }],
          isError: true,
        }
    }
  } catch (err: any) {
    return {
      content: [{ type: "text", text: `Execution failed for tool "${name}": ${err.message}` }],
      isError: true,
    }
  }
}
