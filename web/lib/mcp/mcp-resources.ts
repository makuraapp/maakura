import { db } from "../prisma"
import { McpResourceDefinition } from "./mcp-types"

export const MCP_RESOURCES: McpResourceDefinition[] = [
  {
    uri: "maakura://projects",
    name: "Projects Overview",
    description: "Live list of all projects, active crawlers, and deployment counts in Maakura.",
    mimeType: "application/json",
  },
  {
    uri: "maakura://system/status",
    name: "System Status",
    description: "Current health status of Maakura control plane, database, and workers.",
    mimeType: "application/json",
  },
]

export async function readMcpResource(uri: string): Promise<{ contents: Array<{ uri: string; mimeType: string; text: string }> }> {
  try {
    if (uri === "maakura://projects") {
      const projects = await db.sql`
        SELECT p.id, p.name, p.description, p.provider, p.branch, p.created_at,
          (SELECT COUNT(*)::int FROM crawlers WHERE project_id = p.id) as crawler_count
        FROM projects p
        ORDER BY p.name ASC
      `
      return {
        contents: [{
          uri,
          mimeType: "application/json",
          text: JSON.stringify(projects, null, 2),
        }],
      }
    }

    if (uri === "maakura://system/status") {
      const dbCheck = await db.sql`SELECT NOW() as db_time`
      const activeRuns = await db.sql<{ count: number }>`
        SELECT COUNT(*)::int as count FROM crawl_runs WHERE status IN ('QUEUED', 'RUNNING')
      `
      return {
        contents: [{
          uri,
          mimeType: "application/json",
          text: JSON.stringify({
            status: "healthy",
            database: "connected",
            dbTime: dbCheck[0]?.db_time,
            activeRuns: activeRuns[0]?.count || 0,
            timestamp: new Date().toISOString(),
          }, null, 2),
        }],
      }
    }

    // Dynamic resource: maakura://projects/{id}
    const projectMatch = uri.match(/^maakura:\/\/projects\/([0-9a-f-]{36})$/i)
    if (projectMatch) {
      const projectId = projectMatch[1]
      const projects = await db.sql`SELECT * FROM projects WHERE id = ${projectId}::uuid LIMIT 1`
      if (projects.length === 0) {
        throw new Error(`Project ${projectId} not found`)
      }
      const crawlers = await db.sql`SELECT id, name, spider_name, path, enabled FROM crawlers WHERE project_id = ${projectId}::uuid`
      return {
        contents: [{
          uri,
          mimeType: "application/json",
          text: JSON.stringify({ project: projects[0], crawlers }, null, 2),
        }],
      }
    }

    // Dynamic resource: maakura://runs/{id}/logs
    const logsMatch = uri.match(/^maakura:\/\/runs\/([0-9a-f-]{36})\/logs$/i)
    if (logsMatch) {
      const runId = logsMatch[1]
      const logs = await db.sql<{ stream: string; message: string; timestamp: Date }>`
        SELECT stream, message, timestamp
        FROM crawl_logs
        WHERE run_id = ${runId}::uuid
        ORDER BY id ASC
        LIMIT 500
      `
      const text = logs.map((l) => `[${new Date(l.timestamp).toISOString()}] [${l.stream}] ${l.message}`).join("\n")
      return {
        contents: [{
          uri,
          mimeType: "text/plain",
          text: text || "No logs available for this run.",
        }],
      }
    }

    // Dynamic resource: maakura://runs/{id}/items
    const itemsMatch = uri.match(/^maakura:\/\/runs\/([0-9a-f-]{36})\/items$/i)
    if (itemsMatch) {
      const runId = itemsMatch[1]
      const items = await db.sql<{ item: any }>`
        SELECT item
        FROM crawl_items
        WHERE run_id = ${runId}::uuid
        ORDER BY id ASC
        LIMIT 200
      `
      return {
        contents: [{
          uri,
          mimeType: "application/json",
          text: JSON.stringify(items.map((i) => i.item), null, 2),
        }],
      }
    }

    throw new Error(`Resource with URI "${uri}" not found`)
  } catch (err: any) {
    throw new Error(`Failed to read resource "${uri}": ${err.message}`)
  }
}
