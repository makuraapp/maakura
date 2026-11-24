import { db } from "../prisma"
import { DockerImageService } from "../services/docker-image-service"
import { McpToolDefinition, McpToolCallResult } from "./mcp-types"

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
      },
      required: ["name"],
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
 */
export async function executeMcpTool(name: string, args: Record<string, any> = {}): Promise<McpToolCallResult> {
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

        const inserted = await db.sql<{ id: string; name: string }>`
          INSERT INTO projects (name, description, provider, branch)
          VALUES (${name}, ${description}, ${provider}, ${branch})
          RETURNING id, name, provider, branch, created_at
        `

        return {
          content: [{ type: "text", text: JSON.stringify(inserted[0], null, 2) }],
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

        const { runWorkflowAction } = await import("@/features/workflows/actions/workflow-actions")
        const res = await runWorkflowAction(workflowId, args.inputs || {})
        if (!res.success) {
          return { content: [{ type: "text", text: `Error triggering workflow: ${res.error}` }], isError: true }
        }

        return {
          content: [{ type: "text", text: JSON.stringify(res.data, null, 2) }],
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
