import { McpPromptDefinition } from "./mcp-types"

export const MCP_PROMPTS: McpPromptDefinition[] = [
  {
    name: "crawl-and-collect",
    description: "Guide the AI agent to inspect a spider, trigger a crawl run, monitor until completion, and collect the resulting items.",
    arguments: [
      {
        name: "projectId",
        description: "The UUID of the project containing the spider",
        required: true,
      },
      {
        name: "spiderName",
        description: "The name of the spider to execute",
        required: true,
      },
      {
        name: "spiderArgs",
        description: "Optional JSON string of arguments for the spider",
        required: false,
      },
    ],
  },
  {
    name: "diagnose-run-failure",
    description: "Analyze error messages and logs from a failed crawl run, identify the root cause (e.g. anti-bot, 403, CSS changes), and suggest solutions.",
    arguments: [
      {
        name: "runId",
        description: "The UUID of the failed crawl run",
        required: true,
      },
    ],
  },
  {
    name: "inspect-project",
    description: "Get a comprehensive diagnostic overview of a scraping project, its crawlers, deployments, and schedules.",
    arguments: [
      {
        name: "projectId",
        description: "The UUID of the project to inspect",
        required: true,
      },
    ],
  },
]

export function getMcpPrompt(name: string, args: Record<string, any> = {}): {
  description: string
  messages: Array<{ role: "user" | "assistant"; content: { type: "text"; text: string } }>
} {
  switch (name) {
    case "crawl-and-collect": {
      const { projectId, spiderName, spiderArgs } = args
      return {
        description: `Run spider "${spiderName}" and retrieve items`,
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: `Please perform a complete crawl run for spider "${spiderName}" in project "${projectId}":
1. First, call \`get_spider\` to verify its configuration and default arguments.
2. Trigger the run using \`trigger_spider_run\` (with arguments: ${spiderArgs || "{}"}).
3. Use \`get_run_status\` periodically to monitor the run until it completes or fails.
4. When completed, retrieve the scraped items using \`get_run_items\` and present a summary of the data extracted.
5. If it fails, retrieve logs using \`get_run_logs\` to explain why it failed.`,
            },
          },
        ],
      }
    }

    case "diagnose-run-failure": {
      const { runId } = args
      return {
        description: `Diagnose failed crawl run "${runId}"`,
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: `Please diagnose why crawl run "${runId}" failed:
1. Call \`get_run_status\` to check exit code and error message.
2. Call \`get_run_logs\` with limit: 200 and stream: 'stderr' or 'all' to inspect the tracebacks.
3. Determine whether the issue is related to:
   - Target website blocking / CAPTCHA / 403 Forbidden
   - DOM or CSS selector changes
   - Missing arguments or invalid parameters
   - Memory or timeout limits
4. Provide actionable instructions to fix the issue.`,
            },
          },
        ],
      }
    }

    case "inspect-project": {
      const { projectId } = args
      return {
        description: `Inspect project "${projectId}"`,
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: `Please inspect scraping project "${projectId}":
1. Call \`get_project\` to view the project overview, crawlers, schedules, and recent runs.
2. Call \`list_deployments\` to verify whether the Docker container images are built and present locally.
3. Summarize the project status, highlighting any missing images, failed runs, or disabled schedules.`,
            },
          },
        ],
      }
    }

    default:
      throw new Error(`Unknown prompt "${name}"`)
  }
}
