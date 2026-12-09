import { describe, expect, it, vi, beforeEach } from "vitest"
import { handleMcpMessage, MCP_SERVER_INFO } from "../mcp-server"
import { MCP_TOOLS } from "../mcp-tools"

const mocks = vi.hoisted(() => ({ sql: vi.fn() }))
vi.mock("../../prisma", () => ({
  db: { sql: mocks.sql },
}))

describe("MCP Server Core", () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it("handles initialize method and returns server metadata and capabilities", async () => {
    const res = await handleMcpMessage({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2024-11-05" },
    })

    expect(res).toMatchObject({
      jsonrpc: "2.0",
      id: 1,
      result: {
        protocolVersion: "2024-11-05",
        capabilities: {
          tools: expect.any(Object),
          resources: expect.any(Object),
          prompts: expect.any(Object),
        },
        serverInfo: {
          name: MCP_SERVER_INFO.name,
          version: MCP_SERVER_INFO.version,
        },
      },
    })
  })

  it("handles ping method", async () => {
    const res = await handleMcpMessage({
      jsonrpc: "2.0",
      id: 2,
      method: "ping",
    })

    expect(res).toEqual({
      jsonrpc: "2.0",
      id: 2,
      result: {},
    })
  })

  it("handles tools/list and returns all registered scraping tools", async () => {
    const res = await handleMcpMessage({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/list",
    })

    expect(res?.result?.tools).toBeDefined()
    expect(res?.result?.tools.length).toBeGreaterThanOrEqual(14)
    const toolNames = res?.result?.tools.map((t: any) => t.name)
    expect(toolNames).toContain("list_projects")
    expect(toolNames).toContain("get_project")
    expect(toolNames).toContain("list_spiders")
    expect(toolNames).toContain("trigger_spider_run")
    expect(toolNames).toContain("get_run_status")
    expect(toolNames).toContain("get_run_logs")
    expect(toolNames).toContain("get_run_items")
  })

  it("executes list_projects tool call", async () => {
    mocks.sql.mockResolvedValueOnce([
      {
        id: "p-1",
        name: "ecommerce-scraper",
        description: "Scrapes books and prices",
        provider: "github",
        branch: "main",
        crawler_count: 2,
        deployment_count: 1,
        schedule_count: 1,
        created_at: new Date(),
      },
    ])

    const res = await handleMcpMessage({
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: {
        name: "list_projects",
        arguments: {},
      },
    })

    expect(res?.result?.content).toBeDefined()
    expect(res?.result?.content[0].type).toBe("text")
    const parsed = JSON.parse(res?.result?.content[0].text)
    expect(parsed).toHaveLength(1)
    expect(parsed[0].name).toBe("ecommerce-scraper")
  })

  it("executes trigger_spider_run tool call", async () => {
    mocks.sql
      // First query: deployment lookup
      .mockResolvedValueOnce([{ id: "dep-1" }])
      // Second query: insert into crawl_runs
      .mockResolvedValueOnce([
        {
          id: "run-uuid-123",
          spider_name: "quotes",
          status: "QUEUED",
          started_at: new Date(),
        },
      ])

    const res = await handleMcpMessage({
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: {
        name: "trigger_spider_run",
        arguments: {
          projectId: "proj-1",
          spiderName: "quotes",
          spiderArgs: { tag: "humor" },
        },
      },
    })

    expect(res?.result?.content).toBeDefined()
    const parsed = JSON.parse(res?.result?.content[0].text)
    expect(parsed.success).toBe(true)
    expect(parsed.run.id).toBe("run-uuid-123")
    expect(parsed.run.status).toBe("QUEUED")
  })

  it("handles resources/list and resources/read", async () => {
    const listRes = await handleMcpMessage({
      jsonrpc: "2.0",
      id: 6,
      method: "resources/list",
    })
    expect(listRes?.result?.resources).toBeDefined()
    expect(listRes?.result?.resources.some((r: any) => r.uri === "maakura://projects")).toBe(true)

    mocks.sql.mockResolvedValueOnce([
      { id: "p-1", name: "test-proj", crawler_count: 3 },
    ])

    const readRes = await handleMcpMessage({
      jsonrpc: "2.0",
      id: 7,
      method: "resources/read",
      params: { uri: "maakura://projects" },
    })
    expect(readRes?.result?.contents).toBeDefined()
    expect(readRes?.result?.contents[0].mimeType).toBe("application/json")
  })

  it("handles prompts/list and prompts/get", async () => {
    const listRes = await handleMcpMessage({
      jsonrpc: "2.0",
      id: 8,
      method: "prompts/list",
    })
    expect(listRes?.result?.prompts).toBeDefined()
    expect(listRes?.result?.prompts.some((p: any) => p.name === "crawl-and-collect")).toBe(true)

    const getRes = await handleMcpMessage({
      jsonrpc: "2.0",
      id: 9,
      method: "prompts/get",
      params: {
        name: "crawl-and-collect",
        arguments: {
          projectId: "proj-abc",
          spiderName: "quotes",
        },
      },
    })
    expect(getRes?.result?.messages).toBeDefined()
    expect(getRes?.result?.messages[0].content.text).toContain("quotes")
  })

  it("returns -32601 Method Not Found for unknown methods", async () => {
    const res = await handleMcpMessage({
      jsonrpc: "2.0",
      id: 10,
      method: "unknown/method",
    })

    expect(res?.error?.code).toBe(-32601)
    expect(res?.error?.message).toContain("Method not found")
  })

  it("exposes repositoryUrl in create_project inputSchema", () => {
    const createProjectTool = MCP_TOOLS.find((t) => t.name === "create_project")
    expect(createProjectTool).toBeDefined()
    expect(createProjectTool?.inputSchema.properties).toHaveProperty("repositoryUrl")
  })

  it("executes create_project with a generated UUID and parsed GitHub repositoryUrl", async () => {
    mocks.sql
      // First query: github_repositories lookup by full_name
      .mockResolvedValueOnce([{ id: "gh-repo-uuid-123" }])
      // Second query: insert into projects
      .mockResolvedValueOnce([
        {
          id: "generated-uuid",
          name: "acme-scrapers",
          description: "Acme scrapers",
          github_repository_id: "gh-repo-uuid-123",
          provider: "github",
          branch: "main",
          auto_deploy: true,
          repository_url: "https://github.com/acme/scrapers.git",
          repository_provider: "github",
          repository_owner: "acme",
          repository_name: "scrapers",
          created_at: "2026-01-01T00:00:00.000Z",
        },
      ])

    const res = await handleMcpMessage({
      jsonrpc: "2.0",
      id: 11,
      method: "tools/call",
      params: {
        name: "create_project",
        arguments: {
          name: "acme-scrapers",
          description: "Acme scrapers",
          repositoryUrl: "https://github.com/acme/scrapers.git",
        },
      },
    })

    expect(res?.result?.isError).toBeUndefined()
    expect(mocks.sql).toHaveBeenCalledTimes(2)
    const [lookupStrings, ...lookupValues] = mocks.sql.mock.calls[0]
    expect(lookupStrings.join(" ")).toContain("FROM github_repositories")
    expect(lookupValues).toContain("acme/scrapers")

    const [strings, ...values] = mocks.sql.mock.calls[1]
    const queryText = strings.join(" ")
    expect(queryText).toContain("INSERT INTO projects")
    expect(queryText).toContain("id,")
    expect(queryText).toContain("github_repository_id,")
    expect(queryText).toContain("auto_deploy,")
    expect(queryText).toContain("repository_url")
    // First interpolated value is the generated UUID
    expect(values[0]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i)
    expect(values).toContain("gh-repo-uuid-123")
    expect(values).toContain(true)
    expect(values).toContain("https://github.com/acme/scrapers.git")
    expect(values).toContain("github")
    expect(values).toContain("acme")
    expect(values).toContain("scrapers")

    const parsed = JSON.parse(res?.result?.content[0].text)
    expect(parsed.github_repository_id).toBe("gh-repo-uuid-123")
    expect(parsed.repository_owner).toBe("acme")
    expect(parsed.repository_name).toBe("scrapers")
  })

  it("returns an error when create_project receives an invalid repositoryUrl", async () => {
    const res = await handleMcpMessage({
      jsonrpc: "2.0",
      id: 12,
      method: "tools/call",
      params: {
        name: "create_project",
        arguments: {
          name: "bad-repo-project",
          repositoryUrl: "not-a-valid-url",
        },
      },
    })

    expect(res?.result?.isError).toBe(true)
    expect(res?.result?.content[0].text).toContain("Invalid repositoryUrl")
    expect(mocks.sql).not.toHaveBeenCalled()
  })

  it("registers all new UI-parity MCP tools", () => {
    const names = MCP_TOOLS.map((t) => t.name)
    for (const expected of [
      "sync_github_repositories",
      "list_github_repositories",
      "update_project",
      "get_platform_settings",
      "update_platform_settings",
      "discover_spiders",
      "add_spider",
      "sync_spiders",
      "delete_spider",
      "trigger_github_build",
    ]) {
      expect(names).toContain(expected)
    }
    expect(names).not.toContain("delete_project")
  })

  it("executes add_spider and delete_spider tool calls", async () => {
    mocks.sql.mockResolvedValueOnce([
      {
        id: "spider-uuid-1",
        project_id: "proj-1",
        name: "NEPSE",
        spider_name: "nepse",
        path: "spiders/nepse.py",
        enabled: true,
        spider_args: {},
      },
    ])

    const addRes = await handleMcpMessage({
      jsonrpc: "2.0",
      id: 13,
      method: "tools/call",
      params: {
        name: "add_spider",
        arguments: {
          projectId: "proj-1",
          name: "NEPSE",
          spiderName: "nepse",
          path: "spiders/nepse.py",
        },
      },
    })
    expect(addRes?.result?.isError).toBeUndefined()
    expect(JSON.parse(addRes?.result?.content[0].text).spider_name).toBe("nepse")

    mocks.sql.mockResolvedValueOnce([{ id: "spider-uuid-1", spider_name: "nepse" }])
    const delRes = await handleMcpMessage({
      jsonrpc: "2.0",
      id: 14,
      method: "tools/call",
      params: {
        name: "delete_spider",
        arguments: {
          projectId: "proj-1",
          spiderId: "spider-uuid-1",
        },
      },
    })
    expect(delRes?.result?.isError).toBeUndefined()
    expect(JSON.parse(delRes?.result?.content[0].text).deleted).toBe(true)
  })
})
