"use client"

import { useState } from "react"
import Link from "next/link"
import {
  Terminal,
  ChevronDown,
  ChevronRight,
} from "lucide-react"
import { McpIcon } from "@/components/icons/mcp-icon"
import {
  ClaudeIcon,
  CursorIcon,
  AntigravityIcon,
  OpenAiIcon,
  N8nIcon,
  PythonIcon,
  NodeJsIcon,
} from "@/components/icons/client-icons"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { toast } from "sonner"
import { PageHeader } from "@/components/layout/page-header"
import { CopyButton } from "@/components/shared/copy-button"
import { revokeMcpOAuthConnectionAction } from "@/features/mcp/actions/mcp-oauth-actions"
import type { McpOAuthConnection } from "@/lib/mcp/mcp-oauth"

interface McpIntegrationViewProps {
  initialConnections?: McpOAuthConnection[]
  baseUrl: string
  tools: Array<{ name: string; description: string; inputSchema: any }>
  canManage?: boolean
}

type GuideTab = "claude" | "cursor" | "antigravity" | "codex" | "clis" | "web" | "python" | "node"

export function McpIntegrationView({
  initialConnections = [],
  baseUrl,
  tools = [],
  canManage = true,
}: McpIntegrationViewProps) {
  const [connections, setConnections] = useState<McpOAuthConnection[]>(initialConnections)
  const [revokingConnId, setRevokingConnId] = useState<string | null>(null)
  const [guideTab, setGuideTab] = useState<GuideTab>("claude")
  const [toolsOpen, setToolsOpen] = useState(false)
  const [expandedTools, setExpandedTools] = useState<Record<string, boolean>>({})

  const toggleTool = (name: string) => {
    setExpandedTools((prev) => ({ ...prev, [name]: !prev[name] }))
  }

  const cleanBaseUrl = baseUrl.replace(/\/$/, "")
  const mcpEndpointUrl = `${cleanBaseUrl}/api/mcp`

  const handleRevokeConnection = async (id: string, clientName: string) => {
    if (!confirm(`Disconnect "${clientName}"? It will need to re-authorize to access Maakura.`)) {
      return
    }
    setRevokingConnId(id)
    try {
      const res = await revokeMcpOAuthConnectionAction(id)
      if (res.success) {
        setConnections((prev) => prev.filter((c) => c.id !== id))
        toast.success(`Disconnected "${clientName}"`)
      } else {
        toast.error(res.error || "Failed to disconnect client")
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to disconnect client")
    } finally {
      setRevokingConnId(null)
    }
  }

  const sampleKey = "<YOUR_API_KEY>"

  // URL-only config for direct browser sign-in
  const oauthHttpConfig = JSON.stringify(
    {
      mcpServers: {
        maakura: {
          type: "http",
          url: mcpEndpointUrl,
        },
      },
    },
    null,
    2
  )

  const claudeCodeCli = `claude mcp add --transport http maakura ${mcpEndpointUrl}`

  const antigravityCli = `agy mcp add maakura ${mcpEndpointUrl}`

  const codexCli = `codex mcp add maakura --url ${mcpEndpointUrl}`

  const pythonScript = `import asyncio
from mcp import ClientSession
from mcp.client.streamable_http import streamablehttp_client

async def main():
    headers = {"Authorization": "Bearer ${sampleKey}"}
    async with streamablehttp_client("${mcpEndpointUrl}", headers=headers) as (read, write, _):
        async with ClientSession(read, write) as session:
            await session.initialize()

            # List spiders in a project
            spiders = await session.call_tool("list_spiders", {"projectId": "YOUR_PROJECT_ID"})
            print("Available spiders:", spiders.content[0].text)

            # Trigger a crawl run
            result = await session.call_tool("trigger_spider_run", {
                "projectId": "YOUR_PROJECT_ID",
                "spiderName": "quotes",
            })
            print("Run status:", result.content[0].text)

asyncio.run(main())`

  const nodeScript = `import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const transport = new StreamableHTTPClientTransport(
  new URL("${mcpEndpointUrl}"),
  {
    requestInit: {
      headers: { Authorization: "Bearer ${sampleKey}" },
    },
  }
);

const client = new Client({ name: "maakura-agent", version: "1.0.0" }, { capabilities: {} });
await client.connect(transport);

const tools = await client.listTools();
console.log("Tools available:", tools.tools.map((t) => t.name));`

  return (
    <div className="space-y-6 w-full">
      {/* Page Header */}
      <PageHeader
        title="Model Context Protocol (MCP)"
        description="Connect AI coding assistants, IDEs, and automation platforms to Maakura to inspect scrapers, trigger crawl runs, view logs, and retrieve scraped data."
      />

      {/* Connect & Client Setup (Single Unified Card) */}
      <Card className="rounded-sm border-border/80">
        <CardHeader className="py-4 border-b">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div>
              <CardTitle className="text-base flex items-center gap-2">
                <McpIcon className="size-4 text-primary" />
                <span>Connect Your AI Client</span>
              </CardTitle>
              <CardDescription className="text-xs mt-1">
                Paste the server URL into your client to sign in and approve access directly in your browser.
              </CardDescription>
            </div>
            <span className="bg-muted px-2 py-0.5 rounded font-mono text-[11px] text-muted-foreground">
              Streamable HTTP / SSE
            </span>
          </div>
        </CardHeader>

        <CardContent className="pt-4 space-y-5">
          {/* Single MCP Server URL */}
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground">MCP Server URL</label>
            <div className="flex items-center gap-2">
              <Input
                readOnly
                value={mcpEndpointUrl}
                className="font-mono text-xs h-9 bg-muted/40"
                onFocus={(e) => e.target.select()}
              />
              <CopyButton value={mcpEndpointUrl} label="Server URL copied" />
            </div>
          </div>

          {/* Client Setup Guides */}
          <div className="space-y-3 pt-4 border-t">
            <div className="overflow-x-auto max-w-full">
              <Tabs value={guideTab} onValueChange={(v) => setGuideTab(v as GuideTab)}>
                <TabsList>
                  <TabsTrigger value="claude">
                    <ClaudeIcon />
                    <span>Claude</span>
                  </TabsTrigger>
                  <TabsTrigger value="cursor">
                    <CursorIcon />
                    <span>Cursor / IDEs</span>
                  </TabsTrigger>
                  <TabsTrigger value="antigravity">
                    <AntigravityIcon />
                    <span>Antigravity</span>
                  </TabsTrigger>
                  <TabsTrigger value="codex">
                    <OpenAiIcon />
                    <span>ChatGPT & Codex</span>
                  </TabsTrigger>
                  <TabsTrigger value="clis">
                    <Terminal />
                    <span>CLIs</span>
                  </TabsTrigger>
                  <TabsTrigger value="web">
                    <N8nIcon />
                    <span>n8n & Web</span>
                  </TabsTrigger>
                  <TabsTrigger value="python">
                    <PythonIcon />
                    <span>Python SDK</span>
                  </TabsTrigger>
                  <TabsTrigger value="node">
                    <NodeJsIcon />
                    <span>Node.js SDK</span>
                  </TabsTrigger>
                </TabsList>
              </Tabs>
            </div>

            {/* TAB 1: Claude */}
            {guideTab === "claude" && (
              <ol className="list-decimal list-inside text-xs text-muted-foreground space-y-1.5 pt-1">
                <li>Open <strong>Settings &gt; Connectors</strong> in Claude.ai or Claude Desktop and click <strong>Add custom connector</strong>.</li>
                <li>Paste the <strong>MCP Server URL</strong> above as the Remote MCP server URL.</li>
                <li>Click <strong>Connect</strong> and approve access in your browser.</li>
              </ol>
            )}

            {/* TAB 2: Cursor & IDEs */}
            {guideTab === "cursor" && (
              <div className="space-y-2.5 pt-1">
                <p className="text-xs text-muted-foreground">
                  Add this to <code className="bg-muted px-1.5 py-0.5 rounded text-foreground font-mono">.cursor/mcp.json</code> (or <strong>Cursor Settings &gt; Tools &amp; MCP</strong>). Your IDE will prompt you to sign in via your browser:
                </p>
                <div className="relative">
                  <pre className="p-3.5 bg-muted/40 rounded-md border text-xs font-mono overflow-x-auto text-foreground leading-relaxed">
                    {oauthHttpConfig}
                  </pre>
                  <div className="absolute top-2.5 right-2.5">
                    <CopyButton value={oauthHttpConfig} label="Cursor config copied" />
                  </div>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Also works with <strong>VS Code</strong> (<code className="font-mono">.vscode/mcp.json</code>), <strong>Windsurf</strong>, and <strong>Goose</strong>.
                </p>
              </div>
            )}

            {/* TAB 3: Antigravity */}
            {guideTab === "antigravity" && (
              <div className="space-y-2.5 pt-1">
                <p className="text-xs text-muted-foreground">
                  Register Maakura in <strong>Google Antigravity (AGY)</strong> with one command:
                </p>
                <div className="relative">
                  <pre className="p-3 bg-muted/40 rounded-md border text-xs font-mono overflow-x-auto text-foreground">
                    {antigravityCli}
                  </pre>
                  <div className="absolute top-2.5 right-2.5">
                    <CopyButton value={antigravityCli} label="Antigravity CLI command copied" />
                  </div>
                </div>
              </div>
            )}

            {/* TAB 4: ChatGPT & Codex */}
            {guideTab === "codex" && (
              <div className="space-y-2.5 pt-1">
                <p className="text-xs text-muted-foreground">
                  In <strong>ChatGPT</strong>, open <strong>Settings &gt; Apps &amp; Connectors &gt; Create</strong> and paste the MCP Server URL above. For <strong>Codex CLI</strong>, run:
                </p>
                <div className="relative">
                  <pre className="p-3 bg-muted/40 rounded-md border text-xs font-mono overflow-x-auto text-foreground">
                    {codexCli}
                  </pre>
                  <div className="absolute top-2.5 right-2.5">
                    <CopyButton value={codexCli} label="Codex CLI command copied" />
                  </div>
                </div>
              </div>
            )}

            {/* TAB 5: CLIs */}
            {guideTab === "clis" && (
              <div className="space-y-2.5 pt-1">
                <p className="text-xs text-muted-foreground">
                  Add Maakura to <strong>Claude Code</strong>, then run <code className="bg-muted px-1 rounded font-mono">/mcp</code> to sign in via your browser:
                </p>
                <div className="relative">
                  <pre className="p-3 bg-muted/40 rounded-md border text-xs font-mono overflow-x-auto text-foreground">
                    {claudeCodeCli}
                  </pre>
                  <div className="absolute top-2.5 right-2.5">
                    <CopyButton value={claudeCodeCli} label="Claude Code CLI command copied" />
                  </div>
                </div>
              </div>
            )}

            {/* TAB 6: n8n & Web */}
            {guideTab === "web" && (
              <ol className="list-decimal list-inside text-xs text-muted-foreground space-y-1.5 pt-1">
                <li>Add an <strong>MCP Client Tool</strong> node to your AI Agent workflow in <strong>n8n</strong>.</li>
                <li>Set <strong>Server Transport</strong> to <code className="bg-muted px-1 rounded font-mono text-foreground">HTTP Streamable</code> and paste the <strong>MCP Server URL</strong> above.</li>
                <li>Select <strong>OAuth2</strong> (or Header Auth with a key from{" "}
                  <Link href="/api-keys" className="underline underline-offset-2 text-foreground hover:text-primary">
                    API Keys
                  </Link>
                  ) and connect.
                </li>
              </ol>
            )}

            {/* TAB 7: Python SDK */}
            {guideTab === "python" && (
              <div className="space-y-2.5 pt-1">
                <p className="text-xs text-muted-foreground">
                  Connect with <code className="font-mono">pip install mcp</code> using a token from{" "}
                  <Link href="/api-keys" className="underline underline-offset-2 text-foreground hover:text-primary">
                    API Keys
                  </Link>
                  :
                </p>
                <div className="relative">
                  <pre className="p-3.5 bg-muted/40 rounded-md border text-xs font-mono overflow-x-auto text-foreground leading-relaxed">
                    {pythonScript}
                  </pre>
                  <div className="absolute top-2.5 right-2.5">
                    <CopyButton value={pythonScript} label="Python snippet copied" />
                  </div>
                </div>
              </div>
            )}

            {/* TAB 8: Node.js SDK */}
            {guideTab === "node" && (
              <div className="space-y-2.5 pt-1">
                <p className="text-xs text-muted-foreground">
                  Connect with <code className="font-mono">npm install @modelcontextprotocol/sdk</code> using a token from{" "}
                  <Link href="/api-keys" className="underline underline-offset-2 text-foreground hover:text-primary">
                    API Keys
                  </Link>
                  :
                </p>
                <div className="relative">
                  <pre className="p-3.5 bg-muted/40 rounded-md border text-xs font-mono overflow-x-auto text-foreground leading-relaxed">
                    {nodeScript}
                  </pre>
                  <div className="absolute top-2.5 right-2.5">
                    <CopyButton value={nodeScript} label="Node.js snippet copied" />
                  </div>
                </div>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Connected Clients */}
      <Card className="rounded-sm border-border/80">
        <CardHeader className="py-4 border-b">
          <CardTitle className="text-base flex items-center justify-between gap-2">
            <span>Connected Clients</span>
            <Badge variant="secondary" className="font-mono text-xs">
              {connections.length}
            </Badge>
          </CardTitle>
          <CardDescription className="text-xs">
            AI clients currently authorized via browser sign-in.
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-4">
          {connections.length === 0 ? (
            <div className="rounded-md border border-dashed border-border/80 px-4 py-4 text-xs text-muted-foreground">
              No clients connected yet. Add the Server URL above in your AI client to connect.
            </div>
          ) : (
            <div className="overflow-x-auto border rounded-md">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b bg-muted/40 text-muted-foreground font-medium">
                    <th className="py-2.5 px-3">Client</th>
                    <th className="py-2.5 px-3">Authorized As</th>
                    <th className="py-2.5 px-3">Role</th>
                    <th className="py-2.5 px-3">Connected</th>
                    <th className="py-2.5 px-3">Last Used</th>
                    {canManage && <th className="py-2.5 px-3 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {connections.map((c) => (
                    <tr key={c.id} className="hover:bg-muted/20 transition-colors">
                      <td className="py-2.5 px-3 font-medium text-foreground">{c.clientName}</td>
                      <td className="py-2.5 px-3 text-muted-foreground">
                        {c.userEmail || c.userName || "User"}
                      </td>
                      <td className="py-2.5 px-3">
                        <Badge variant="outline" className="capitalize text-[11px]">
                          {c.role}
                        </Badge>
                      </td>
                      <td className="py-2.5 px-3 text-muted-foreground">
                        {new Date(c.createdAt).toLocaleDateString()}
                      </td>
                      <td className="py-2.5 px-3 text-muted-foreground">
                        {c.lastUsedAt ? new Date(c.lastUsedAt).toLocaleString() : "Never"}
                      </td>
                      {canManage && (
                        <td className="py-2.5 px-3 text-right">
                          <Button
                            variant="ghost"
                            size="xs"
                            disabled={revokingConnId === c.id}
                            onClick={() => handleRevokeConnection(c.id, c.clientName)}
                            className="text-xs text-muted-foreground hover:text-destructive cursor-pointer"
                          >
                            Disconnect
                          </Button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Available Tools Catalog (Collapsible) */}
      <Card className="rounded-sm border-border/80">
        <button
          type="button"
          onClick={() => setToolsOpen((prev) => !prev)}
          aria-expanded={toolsOpen}
          className="w-full text-left cursor-pointer hover:bg-muted/20 transition-colors"
        >
          <CardHeader className="py-4">
            <CardTitle className="text-base flex items-center justify-between gap-2">
              <span className="flex items-center gap-2">
                {toolsOpen ? (
                  <ChevronDown className="size-4 text-muted-foreground shrink-0" />
                ) : (
                  <ChevronRight className="size-4 text-muted-foreground shrink-0" />
                )}
                <span>Available MCP Tools</span>
              </span>
              <Badge variant="secondary" className="font-mono text-xs">
                {tools.length} Tools
              </Badge>
            </CardTitle>
            <CardDescription className="text-xs pl-6">
              Tools exposed to connected AI agents for project management, spider inspection, crawl runs, and item retrieval.
            </CardDescription>
          </CardHeader>
        </button>
        {toolsOpen && (
          <CardContent className="pt-0">
            <div className="divide-y border rounded-md">
              {tools.map((tool) => {
                const isExpanded = Boolean(expandedTools[tool.name])
                const propEntries = Object.entries(tool.inputSchema?.properties || {}) as Array<[string, any]>
                const requiredList: string[] = tool.inputSchema?.required || []
                return (
                  <div key={tool.name} className="transition-colors">
                    <button
                      type="button"
                      onClick={() => toggleTool(tool.name)}
                      aria-expanded={isExpanded}
                      className="w-full p-3 text-left flex items-center justify-between gap-2 hover:bg-muted/20 transition-colors cursor-pointer"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        {isExpanded ? (
                          <ChevronDown className="size-3.5 text-muted-foreground shrink-0" />
                        ) : (
                          <ChevronRight className="size-3.5 text-muted-foreground shrink-0" />
                        )}
                        <span className="font-mono font-medium text-xs text-foreground truncate">
                          {tool.name}
                        </span>
                      </span>
                      <span className="text-[10px] text-muted-foreground font-mono shrink-0">
                        {requiredList.length > 0
                          ? `required: ${requiredList.join(", ")}`
                          : propEntries.length > 0
                            ? `${propEntries.length} optional`
                            : "no parameters"}
                      </span>
                    </button>
                    {isExpanded && (
                      <div className="px-3 pb-3 pl-8 space-y-2 border-t border-border/40 bg-muted/10 pt-2">
                        <p className="text-xs text-muted-foreground">{tool.description}</p>
                        {propEntries.length > 0 && (
                          <div className="space-y-1">
                            {propEntries.map(([prop, schema]) => {
                              const isReq = requiredList.includes(prop)
                              return (
                                <div key={prop} className="flex items-baseline gap-2 text-[11px]">
                                  <span
                                    className={`font-mono px-1.5 py-0.5 rounded shrink-0 ${
                                      isReq
                                        ? "bg-muted font-medium text-foreground"
                                        : "bg-muted/50 text-muted-foreground"
                                    }`}
                                  >
                                    {prop}
                                    {isReq ? "*" : ""}
                                  </span>
                                  {schema?.type && (
                                    <span className="font-mono text-[10px] text-muted-foreground/80 shrink-0">
                                      {schema.type}
                                    </span>
                                  )}
                                  {schema?.description && (
                                    <span className="text-muted-foreground">{schema.description}</span>
                                  )}
                                </div>
                              )
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </CardContent>
        )}
      </Card>
    </div>
  )
}
