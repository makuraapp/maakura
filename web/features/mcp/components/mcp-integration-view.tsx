"use client"

import { useState } from "react"
import {
  Key,
  Trash2,
  Check,
  Globe,
  Terminal,
  Cpu,
  Code2,
  Laptop,
  Workflow,
  Sparkles,
} from "lucide-react"
import { McpIcon } from "@/components/icons/mcp-icon"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { toast } from "sonner"
import { PageHeader } from "@/components/layout/page-header"
import { CopyButton } from "@/components/shared/copy-button"
import { createApiKeyAction, revokeApiKeyAction } from "@/features/api-keys/actions/api-key-actions"
import type { ApiKeyRecord } from "@/lib/services/api-key-service"

interface McpIntegrationViewProps {
  initialKeys: ApiKeyRecord[]
  baseUrl: string
  tools: Array<{ name: string; description: string; inputSchema: any }>
  canManage?: boolean
}

type GuideTab = "claude" | "cursor" | "antigravity" | "codex" | "clis" | "web" | "python" | "node"

export function McpIntegrationView({
  initialKeys = [],
  baseUrl,
  tools = [],
  canManage = true,
}: McpIntegrationViewProps) {
  const [keys, setKeys] = useState<ApiKeyRecord[]>(initialKeys)
  const [guideTab, setGuideTab] = useState<GuideTab>("claude")

  // API Key Form State
  const [createKeyOpen, setCreateKeyOpen] = useState(false)
  const [keyName, setKeyName] = useState("")
  const [keyRole, setKeyRole] = useState("admin")
  const [keyExpiry, setKeyExpiry] = useState("0")
  const [submittingKey, setSubmittingKey] = useState(false)
  const [createdKeyData, setCreatedKeyData] = useState<{ rawKey: string; name: string } | null>(null)
  const [revokingKeyId, setRevokingKeyId] = useState<string | null>(null)

  const cleanBaseUrl = baseUrl.replace(/\/$/, "")
  const mcpEndpointUrl = `${cleanBaseUrl}/api/mcp`

  // Create API Key Handler
  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!keyName.trim()) {
      toast.error("Please provide a name for the API key")
      return
    }

    setSubmittingKey(true)
    try {
      const expiresInDays = Number(keyExpiry) > 0 ? Number(keyExpiry) : undefined
      const res = await createApiKeyAction({
        name: keyName.trim(),
        role: keyRole,
        expiresInDays,
      })

      if (res.success && res.data) {
        setKeys([res.data.apiKey, ...keys])
        setCreatedKeyData({ rawKey: res.data.rawKey, name: res.data.apiKey.name })
        setCreateKeyOpen(false)
        setKeyName("")
        toast.success("API Key generated successfully")
      } else {
        toast.error(res.error || "Failed to create API key")
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to create API key")
    } finally {
      setSubmittingKey(false)
    }
  }

  // Revoke API Key Handler
  const handleRevokeKey = async (id: string, name: string) => {
    if (!confirm(`Are you sure you want to revoke the API key "${name}"? Any agent using this key will lose access immediately.`)) {
      return
    }

    setRevokingKeyId(id)
    try {
      const res = await revokeApiKeyAction(id)
      if (res.success) {
        setKeys(keys.filter((k) => k.id !== id))
        toast.success(`API key "${name}" revoked`)
      } else {
        toast.error(res.error || "Failed to revoke key")
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to revoke key")
    } finally {
      setRevokingKeyId(null)
    }
  }

  const sampleKey = createdKeyData?.rawKey || (keys.length > 0 ? `${keys[0].keyPrefix}...` : "<YOUR_ACCESS_TOKEN_HERE>")

  // Standard JSON snippet matching HTTP transport
  const standardHttpConfig = JSON.stringify(
    {
      mcpServers: {
        maakura: {
          type: "http",
          url: mcpEndpointUrl,
          headers: {
            Authorization: `Bearer ${sampleKey}`,
          },
        },
      },
    },
    null,
    2
  )

  const claudeCodeCli = `claude mcp add --transport http maakura ${mcpEndpointUrl} --header "Authorization: Bearer ${sampleKey}"`

  const antigravityCli = `agy mcp add maakura ${mcpEndpointUrl} --header "Authorization: Bearer ${sampleKey}"`

  const codexCurl = `curl -X POST "${mcpEndpointUrl}" \\
  -H "Authorization: Bearer ${sampleKey}" \\
  -H "Content-Type: application/json" \\
  -d '{
    "jsonrpc": "2.0",
    "method": "tools/call",
    "params": {
      "name": "trigger_spider_run",
      "arguments": {
        "projectId": "YOUR_PROJECT_ID",
        "spiderName": "quotes",
        "spiderArgs": {}
      }
    },
    "id": 1
  }'`

  const pythonScript = `import asyncio
from mcp import ClientSession
from mcp.client.sse import sse_client

async def main():
    headers = {"Authorization": "Bearer ${sampleKey}"}
    endpoint = "${mcpEndpointUrl}?apiKey=${sampleKey}"
    async with sse_client(endpoint, headers=headers) as (read, write):
        async with ClientSession(read, write) as session:
            await session.initialize()
            
            # List all scrapers
            spiders = await session.call_tool("list_spiders", {"projectId": "YOUR_PROJECT_ID"})
            print("Available spiders:", spiders.content[0].text)
            
            # Trigger a crawl run
            result = await session.call_tool("trigger_spider_run", {
                "projectId": "YOUR_PROJECT_ID",
                "spiderName": "quotes"
            })
            print("Run status:", result.content[0].text)

asyncio.run(main())`

  const nodeScript = `import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { SSEClientTransport } from "@modelcontextprotocol/sdk/client/sse.js";

const transport = new SSEClientTransport(
  new URL("${mcpEndpointUrl}?apiKey=${sampleKey}"),
  {
    eventSourceInit: {
      headers: { Authorization: "Bearer ${sampleKey}" },
    },
  }
);

const client = new Client({ name: "maakura-agent", version: "1.0.0" }, { capabilities: {} });
await client.connect(transport);

const tools = await client.listTools();
console.log("Tools available:", tools.tools.map(t => t.name));`

  return (
    <div className="space-y-6 w-full">
      {/* Page Header (Single Primary Action) */}
      <PageHeader
        title="Model Context Protocol (MCP)"
        description="Connect AI coding assistants, IDEs, and automation platforms to Maakura to inspect scrapers, trigger crawl runs, view logs, and retrieve scraped data."
        actions={
          canManage && (
            <Button
              size="sm"
              onClick={() => setCreateKeyOpen(true)}
              className="gap-1.5 font-medium cursor-pointer"
            >
              <Key className="size-4" />
              <span>Create API Key</span>
            </Button>
          )
        }
      />

      {/* API Access Keys Card */}
      <Card className="rounded-sm border-border/80">
        <CardHeader className="py-4 border-b">
          <CardTitle className="text-base">API Access Keys</CardTitle>
          <CardDescription className="text-xs">
            Authentication tokens used by external AI clients and agents to communicate with your MCP endpoint.
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-4">
          {keys.length === 0 ? (
            <div className="py-8 text-center text-muted-foreground border border-dashed rounded-md">
              <Key className="size-7 mx-auto mb-2 opacity-40" />
              <p className="text-sm font-medium text-foreground">No API keys created yet</p>
              <p className="text-xs mt-1 text-muted-foreground max-w-sm mx-auto">
                Click <span className="font-semibold text-foreground">Create API Key</span> in the top right to generate your first access token.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto border rounded-md">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b bg-muted/40 text-muted-foreground font-medium">
                    <th className="py-2.5 px-3">Name</th>
                    <th className="py-2.5 px-3 font-mono">Key Prefix</th>
                    <th className="py-2.5 px-3">Role</th>
                    <th className="py-2.5 px-3">Created</th>
                    <th className="py-2.5 px-3">Last Used</th>
                    {canManage && <th className="py-2.5 px-3 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {keys.map((k) => (
                    <tr key={k.id} className="hover:bg-muted/20 transition-colors">
                      <td className="py-2.5 px-3 font-medium text-foreground">{k.name}</td>
                      <td className="py-2.5 px-3 font-mono text-muted-foreground">
                        <span className="bg-muted px-1.5 py-0.5 rounded text-[11px]">{k.keyPrefix}...</span>
                      </td>
                      <td className="py-2.5 px-3">
                        <Badge variant="outline" className="capitalize text-[11px]">
                          {k.role}
                        </Badge>
                      </td>
                      <td className="py-2.5 px-3 text-muted-foreground">
                        {new Date(k.createdAt).toLocaleDateString()}
                      </td>
                      <td className="py-2.5 px-3 text-muted-foreground">
                        {k.lastUsedAt ? new Date(k.lastUsedAt).toLocaleString() : "Never"}
                      </td>
                      {canManage && (
                        <td className="py-2.5 px-3 text-right">
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            disabled={revokingKeyId === k.id}
                            onClick={() => handleRevokeKey(k.id, k.name)}
                            className="text-muted-foreground hover:text-destructive cursor-pointer"
                            title="Revoke API Key"
                          >
                            <Trash2 className="size-3.5" />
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

      {/* Client Connection & Setup Guides (Single Consolidated Guide) */}
      <Card className="rounded-sm border-border/80">
        <CardHeader className="py-4 border-b">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base">Client Setup Guides</CardTitle>
              <CardDescription className="text-xs">
                Copy-paste configuration blocks and commands for your preferred environment.
              </CardDescription>
            </div>
            {/* Clean Segmented Tabs */}
            <div className="flex items-center gap-1 border rounded-md p-0.5 bg-muted/50 overflow-x-auto self-start sm:self-auto max-w-full">
              {[
                { id: "claude", label: "Claude Desktop", icon: Laptop },
                { id: "cursor", label: "Cursor / IDEs", icon: Code2 },
                { id: "antigravity", label: "Antigravity", icon: Sparkles },
                { id: "codex", label: "Codex & OpenAI", icon: Cpu },
                { id: "clis", label: "CLIs", icon: Terminal },
                { id: "web", label: "Web & n8n", icon: Workflow },
                { id: "python", label: "Python SDK", icon: McpIcon },
                { id: "node", label: "Node.js SDK", icon: Globe },
              ].map((tab) => {
                const Icon = tab.icon
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setGuideTab(tab.id as GuideTab)}
                    className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                      guideTab === tab.id
                        ? "bg-background text-foreground shadow-xs font-semibold"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <Icon className="size-3" />
                    <span>{tab.label}</span>
                  </button>
                )
              })}
            </div>
          </div>
        </CardHeader>

        <CardContent className="pt-4 space-y-4">
          {/* Quick Endpoint Info Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded-md border bg-muted/25 text-xs text-muted-foreground">
            <div className="flex items-center gap-2 truncate">
              <McpIcon className="size-3.5 text-muted-foreground shrink-0" />
              <span className="font-semibold text-foreground">Endpoint:</span>
              <span className="font-mono text-foreground select-all truncate">{mcpEndpointUrl}</span>
              <CopyButton value={mcpEndpointUrl} label="Endpoint URL copied" />
            </div>
            <div className="flex items-center gap-2 text-[11px] shrink-0">
              <span className="bg-muted px-1.5 py-0.5 rounded font-mono">HTTP POST / SSE</span>
              <span className="bg-muted px-1.5 py-0.5 rounded font-mono">Bearer Token</span>
            </div>
          </div>

          {/* TAB 1: Claude Desktop */}
          {guideTab === "claude" && (
            <div className="space-y-3">
              <p className="text-xs text-muted-foreground">
                Paste this into your <code className="bg-muted px-1.5 py-0.5 rounded text-foreground font-mono">claude_desktop_config.json</code> under the <code className="font-mono">mcpServers</code> key:
              </p>
              <div className="relative">
                <pre className="p-3.5 bg-muted/40 rounded-md border text-xs font-mono overflow-x-auto text-foreground leading-relaxed">
                  {standardHttpConfig}
                </pre>
                <div className="absolute top-2.5 right-2.5">
                  <CopyButton value={standardHttpConfig} label="Claude Desktop config copied" />
                </div>
              </div>
              <div className="text-[11px] text-muted-foreground space-y-1 pt-1 border-t">
                <p><strong>Config file path:</strong></p>
                <p>&bull; Windows: <code className="font-mono select-all">%APPDATA%\Claude\claude_desktop_config.json</code></p>
                <p>&bull; macOS: <code className="font-mono select-all">~/Library/Application Support/Claude/claude_desktop_config.json</code></p>
                <p>&bull; Linux: <code className="font-mono select-all">~/.config/Claude/claude_desktop_config.json</code></p>
              </div>
            </div>
          )}

          {/* TAB 2: Cursor & IDEs */}
          {guideTab === "cursor" && (
            <div className="space-y-3">
              <p className="text-xs text-muted-foreground">
                In <strong>Cursor</strong>, add this block to <code className="bg-muted px-1.5 py-0.5 rounded text-foreground font-mono">.cursor/mcp.json</code> at the root of your project, or navigate to <strong>Cursor Settings &gt; Features &gt; MCP</strong>:
              </p>
              <div className="relative">
                <pre className="p-3.5 bg-muted/40 rounded-md border text-xs font-mono overflow-x-auto text-foreground leading-relaxed">
                  {standardHttpConfig}
                </pre>
                <div className="absolute top-2.5 right-2.5">
                  <CopyButton value={standardHttpConfig} label="Cursor config copied" />
                </div>
              </div>
              <p className="text-[11px] text-muted-foreground pt-1">
                Also compatible with <strong>VS Code</strong> (via MCP extensions), <strong>Windsurf</strong> (<code className="font-mono">~/.codeium/windsurf/mcp_config.json</code>), and <strong>Goose</strong>.
              </p>
            </div>
          )}

          {/* TAB 3: Antigravity */}
          {guideTab === "antigravity" && (
            <div className="space-y-3">
              <p className="text-xs text-muted-foreground">
                For <strong>Google Antigravity (AGY)</strong>, configure via the Antigravity CLI or add to your Antigravity IDE configuration:
              </p>
              <div className="space-y-1.5">
                <span className="text-[11px] font-semibold text-muted-foreground">Option A: Antigravity CLI Command</span>
                <div className="relative">
                  <pre className="p-3 bg-muted/40 rounded-md border text-xs font-mono overflow-x-auto text-foreground">
                    {antigravityCli}
                  </pre>
                  <div className="absolute top-2.5 right-2.5">
                    <CopyButton value={antigravityCli} label="Antigravity CLI command copied" />
                  </div>
                </div>
              </div>
              <div className="space-y-1.5 pt-2">
                <span className="text-[11px] font-semibold text-muted-foreground">Option B: Antigravity Settings (<code className="font-mono">~/.antigravity/config.json</code>)</span>
                <div className="relative">
                  <pre className="p-3.5 bg-muted/40 rounded-md border text-xs font-mono overflow-x-auto text-foreground leading-relaxed">
                    {standardHttpConfig}
                  </pre>
                  <div className="absolute top-2.5 right-2.5">
                    <CopyButton value={standardHttpConfig} label="Antigravity config copied" />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: Codex & OpenAI */}
          {guideTab === "codex" && (
            <div className="space-y-3">
              <p className="text-xs text-muted-foreground">
                Codex agents, OpenAI Custom Actions, or automated HTTP callers invoke Maakura via standard JSON-RPC 2.0 requests:
              </p>
              <div className="relative">
                <pre className="p-3.5 bg-muted/40 rounded-md border text-xs font-mono overflow-x-auto text-foreground leading-relaxed">
                  {codexCurl}
                </pre>
                <div className="absolute top-2.5 right-2.5">
                  <CopyButton value={codexCurl} label="cURL command copied" />
                </div>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Specify any of the {tools.length} available tools under <code className="font-mono">params.name</code> along with its arguments.
              </p>
            </div>
          )}

          {/* TAB 5: CLIs */}
          {guideTab === "clis" && (
            <div className="space-y-3">
              <p className="text-xs text-muted-foreground">
                Connect terminal-based coding agents like <strong>Claude Code</strong> with one command:
              </p>
              <div className="relative">
                <pre className="p-3 bg-muted/40 rounded-md border text-xs font-mono overflow-x-auto text-foreground">
                  {claudeCodeCli}
                </pre>
                <div className="absolute top-2.5 right-2.5">
                  <CopyButton value={claudeCodeCli} label="Claude Code CLI command copied" />
                </div>
              </div>
              <div className="pt-2 text-xs text-muted-foreground">
                <p className="font-medium text-foreground">Legacy Stdio Bridge Script:</p>
                <p className="text-[11px] mt-0.5">
                  If using a client that only supports local child processes, execute <code className="font-mono bg-muted px-1 rounded text-foreground">node scripts/mcp-server.js</code> with environment variables <code className="font-mono">MAAKURA_URL</code> and <code className="font-mono">MAAKURA_API_KEY</code>.
                </p>
              </div>
            </div>
          )}

          {/* TAB 6: Web & n8n */}
          {guideTab === "web" && (
            <div className="space-y-3">
              <p className="text-xs text-muted-foreground">
                In <strong>n8n</strong>, <strong>Dify</strong>, or <strong>Flowise</strong>, configure an MCP or HTTP Node:
              </p>
              <div className="space-y-1.5">
                <span className="text-[11px] font-semibold text-muted-foreground">n8n MCP Configuration Object:</span>
                <div className="relative">
                  <pre className="p-3.5 bg-muted/40 rounded-md border text-xs font-mono overflow-x-auto text-foreground leading-relaxed">
                    {standardHttpConfig}
                  </pre>
                  <div className="absolute top-2.5 right-2.5">
                    <CopyButton value={standardHttpConfig} label="n8n MCP config copied" />
                  </div>
                </div>
              </div>
              <div className="p-2.5 rounded-md border bg-muted/20 text-xs text-muted-foreground space-y-1 pt-2">
                <p className="font-semibold text-foreground">HTTP Webhook / Workflow Request Node Settings:</p>
                <p>&bull; <strong>Method:</strong> <code className="font-mono text-foreground">POST</code></p>
                <p>&bull; <strong>URL:</strong> <code className="font-mono text-foreground">{mcpEndpointUrl}</code></p>
                <p>&bull; <strong>Headers:</strong> <code className="font-mono text-foreground">Authorization: Bearer {sampleKey}</code>, <code className="font-mono text-foreground">Content-Type: application/json</code></p>
              </div>
            </div>
          )}

          {/* TAB 7: Python SDK */}
          {guideTab === "python" && (
            <div className="space-y-3">
              <p className="text-xs text-muted-foreground">
                Connect programmatically with the official Python <code className="bg-muted px-1 rounded font-mono">mcp</code> library (<code className="font-mono">pip install mcp</code>):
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
            <div className="space-y-3">
              <p className="text-xs text-muted-foreground">
                Connect using the official TypeScript/Node.js SDK (<code className="font-mono">npm install @modelcontextprotocol/sdk</code>):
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
        </CardContent>
      </Card>

      {/* Available Tools Catalog */}
      <Card className="rounded-sm border-border/80">
        <CardHeader className="py-4">
          <CardTitle className="text-base flex items-center justify-between">
            <span>Available MCP Tools</span>
            <Badge variant="secondary" className="font-mono text-xs">
              {tools.length} Tools
            </Badge>
          </CardTitle>
          <CardDescription className="text-xs">
            Tools exposed to connected AI agents for project management, spider inspection, crawl runs, and item retrieval.
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-0">
          <div className="divide-y border rounded-md">
            {tools.map((tool) => (
              <div key={tool.name} className="p-3 hover:bg-muted/15 transition-colors space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-medium text-xs text-foreground">{tool.name}</span>
                  {tool.inputSchema.required?.length ? (
                    <span className="text-[10px] text-muted-foreground font-mono">
                      required: {tool.inputSchema.required.join(", ")}
                    </span>
                  ) : (
                    <span className="text-[10px] text-muted-foreground font-mono">optional parameters</span>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">{tool.description}</p>
                {tool.inputSchema.properties && Object.keys(tool.inputSchema.properties).length > 0 && (
                  <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                    {Object.keys(tool.inputSchema.properties).map((prop) => (
                      <span
                        key={prop}
                        className={`text-[10px] font-mono px-1 py-0.2 rounded ${
                          tool.inputSchema.required?.includes(prop)
                            ? "bg-muted font-medium text-foreground"
                            : "text-muted-foreground"
                        }`}
                      >
                        {prop}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Create API Key Dialog */}
      <Dialog open={createKeyOpen} onOpenChange={setCreateKeyOpen}>
        <DialogContent className="sm:max-w-md">
          <form onSubmit={handleCreateKey}>
            <DialogHeader>
              <DialogTitle>Generate API Key</DialogTitle>
              <DialogDescription className="text-xs">
                Create an API key for your AI assistant or agent to access the MCP server.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold">Key Name</label>
                <Input
                  placeholder="e.g. Claude Desktop Agent"
                  value={keyName}
                  onChange={(e) => setKeyName(e.target.value)}
                  className="text-xs"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold">Role & Permissions</label>
                <Select value={keyRole} onValueChange={setKeyRole}>
                  <SelectTrigger className="text-xs">
                    <SelectValue placeholder="Select role" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="admin" className="text-xs">Admin (Full Control)</SelectItem>
                    <SelectItem value="developer" className="text-xs">Developer (Trigger runs, inspect crawlers)</SelectItem>
                    <SelectItem value="viewer" className="text-xs">Viewer (Read-only status & logs)</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold">Expiration</label>
                <Select value={keyExpiry} onValueChange={setKeyExpiry}>
                  <SelectTrigger className="text-xs">
                    <SelectValue placeholder="Select expiration" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="0" className="text-xs">Never expires</SelectItem>
                    <SelectItem value="30" className="text-xs">30 days</SelectItem>
                    <SelectItem value="90" className="text-xs">90 days</SelectItem>
                    <SelectItem value="365" className="text-xs">1 year</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" size="sm" onClick={() => setCreateKeyOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={submittingKey || !keyName.trim()}>
                {submittingKey ? "Generating..." : "Generate Key"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Newly Created Key Modal */}
      <Dialog open={Boolean(createdKeyData)} onOpenChange={() => setCreatedKeyData(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-foreground">
              <Check className="size-4 text-emerald-600" />
              <span>API Key Generated</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-destructive font-medium pt-1">
              Copy your API key or the pre-configured JSON block below. For security, the secret cannot be displayed again.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2">
            <div className="space-y-1">
              <span className="text-xs font-semibold text-muted-foreground">Raw API Key:</span>
              <div className="p-2.5 bg-muted rounded-md border font-mono text-xs text-foreground break-all flex items-center justify-between gap-2">
                <span className="select-all font-semibold">{createdKeyData?.rawKey}</span>
                <CopyButton value={createdKeyData?.rawKey || ""} label="API Key copied" />
              </div>
            </div>

            <div className="space-y-1 pt-1">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-muted-foreground">Ready-to-Paste Configuration:</span>
                <CopyButton
                  value={JSON.stringify(
                    {
                      mcpServers: {
                        maakura: {
                          type: "http",
                          url: mcpEndpointUrl,
                          headers: {
                            Authorization: `Bearer ${createdKeyData?.rawKey || ""}`,
                          },
                        },
                      },
                    },
                    null,
                    2
                  )}
                  label="Configuration JSON copied"
                />
              </div>
              <pre className="p-2.5 bg-muted rounded-md border font-mono text-[11px] text-foreground overflow-x-auto leading-relaxed">
                {JSON.stringify(
                  {
                    mcpServers: {
                      maakura: {
                        type: "http",
                        url: mcpEndpointUrl,
                        headers: {
                          Authorization: `Bearer ${createdKeyData?.rawKey || ""}`,
                        },
                      },
                    },
                  },
                  null,
                  2
                )}
              </pre>
            </div>
          </div>

          <DialogFooter>
            <Button size="sm" onClick={() => setCreatedKeyData(null)} className="cursor-pointer">
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
