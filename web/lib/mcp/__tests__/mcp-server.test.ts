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
})
