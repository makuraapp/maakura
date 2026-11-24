"use client"

import { useState } from "react"
import {
  Bot,
  Key,
  Plus,
  Trash2,
  Copy,
  Check,
  Terminal,
  Cpu,
  Sparkles,
  ExternalLink,
  ShieldCheck,
  AlertTriangle,
  Layers,
  Play,
  FileText,
  Clock,
  Database,
  Code2,
} from "lucide-react"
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
import { CopyButton } from "@/components/shared/copy-button"
import { createApiKeyAction, revokeApiKeyAction } from "@/features/api-keys/actions/api-key-actions"
import { ApiKeyRecord } from "@/lib/services/api-key-service"

interface McpIntegrationViewProps {
  initialKeys: ApiKeyRecord[]
  baseUrl: string
  tools: Array<{ name: string; description: string; inputSchema: any }>
}

export function McpIntegrationView({ initialKeys, baseUrl, tools }: McpIntegrationViewProps) {
  const [keys, setKeys] = useState<ApiKeyRecord[]>(initialKeys)
  const [createDialogOpen, setCreateDialogOpen] = useState(false)
  const [createdKeyData, setCreatedKeyData] = useState<{ rawKey: string; name: string } | null>(null)
  const [activeTab, setActiveTab] = useState<"claude" | "cursor" | "claude-code" | "python">("claude")

  // Form State
  const [keyName, setKeyName] = useState("")
  const [keyRole, setKeyRole] = useState("admin")
  const [keyExpiry, setKeyExpiry] = useState("0")
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [revokingId, setRevokingId] = useState<string | null>(null)

  const mcpEndpointUrl = `${baseUrl.replace(/\/$/, "")}/api/mcp`

  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!keyName.trim()) {
      toast.error("Please provide a name for the API key")
      return
    }

    setIsSubmitting(true)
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
        setCreateDialogOpen(false)
        setKeyName("")
        toast.success("API Key generated successfully")
      } else {
        toast.error(res.error || "Failed to create API key")
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to create API key")
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleRevokeKey = async (id: string, name: string) => {
    if (!confirm(`Are you sure you want to revoke the API key "${name}"? Any agent using it will lose access immediately.`)) {
      return
    }

    setRevokingId(id)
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
      setRevokingId(null)
    }
  }

  const sampleKeyDisplay = createdKeyData?.rawKey || "mk_live_YOUR_API_KEY_HERE"

  const claudeDesktopConfig = JSON.stringify(
    {
      mcpServers: {
        maakura: {
          command: "node",
          args: ["/path/to/scrapy-platform/scripts/mcp-server.js"],
          env: {
            MAAKURA_URL: baseUrl,
            MAAKURA_API_KEY: sampleKeyDisplay,
          },
        },
      },
    },
    null,
    2
  )

  const cursorConfig = JSON.stringify(
    {
      mcpServers: {
        maakura: {
          url: `${mcpEndpointUrl}?apiKey=${sampleKeyDisplay}`,
        },
      },
    },
    null,
    2
  )

  const claudeCodeCli = `claude mcp add maakura ${mcpEndpointUrl} --header "Authorization: Bearer ${sampleKeyDisplay}"`

  const pythonScript = `from mcp import ClientSession
from mcp.client.sse import sse_client

async with sse_client("${mcpEndpointUrl}?apiKey=${sampleKeyDisplay}") as (read, write):
    async with ClientSession(read, write) as session:
        await session.initialize()
        # Trigger spider run via AI agent
        result = await session.call_tool("trigger_spider_run", {
            "projectId": "YOUR_PROJECT_ID",
            "spiderName": "quotes",
            "spiderArgs": {"tag": "humor"}
        })
        print(result.content[0].text)`

  return (
    <div className="space-y-8 max-w-6xl mx-auto pb-16">
      {/* Header Banner */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b pb-6">
        <div>
          <div className="flex items-center gap-2.5 mb-1.5">
            <div className="size-9 rounded-lg bg-primary/10 flex items-center justify-center text-primary border border-primary/20">
              <Bot className="size-5" />
            </div>
            <h1 className="text-2xl font-bold tracking-tight">Model Context Protocol (MCP) & AI Agents</h1>
            <Badge variant="outline" className="text-xs bg-emerald-500/10 text-emerald-600 border-emerald-500/20 gap-1.5 font-medium">
              <span className="size-1.5 rounded-full bg-emerald-500 animate-pulse" />
              Streamable HTTP & SSE Ready
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground max-w-2xl">
            Allow AI coding assistants and autonomous agents (Claude Desktop, Cursor, Goose, Claude Code, Windsurf) to securely inspect scrapers, trigger crawl runs, view logs, and extract scraped data.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <Button onClick={() => setCreateDialogOpen(true)} className="gap-2 cursor-pointer shadow-sm">
            <Plus className="size-4" />
            <span>Generate API Key</span>
          </Button>
        </div>
      </div>

      {/* Connection Endpoint Overview */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card className="md:col-span-2 border-border/80 shadow-xs">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between">
              <CardTitle className="text-sm font-semibold flex items-center gap-2">
                <Cpu className="size-4 text-primary" />
                <span>Live MCP Server Endpoint</span>
              </CardTitle>
              <Badge variant="secondary" className="font-mono text-[11px]">
                Protocol v2024-11-05
              </Badge>
            </div>
            <CardDescription className="text-xs">
              Universal MCP endpoint supporting JSON-RPC 2.0 over standard HTTP POST and Server-Sent Events (SSE).
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-center gap-2 p-2.5 bg-muted/50 rounded-md border font-mono text-xs">
              <span className="text-muted-foreground select-none">ENDPOINT:</span>
              <span className="text-foreground font-semibold flex-1 truncate">{mcpEndpointUrl}</span>
              <CopyButton value={mcpEndpointUrl} label="Endpoint URL copied" />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 text-xs text-muted-foreground">
              <div className="flex items-center gap-1.5">
                <ShieldCheck className="size-3.5 text-emerald-500" />
                <span>Bearer Token Auth</span>
              </div>
              <div className="flex items-center gap-1.5">
                <Layers className="size-3.5 text-blue-500" />
                <span>{tools.length} Tools Available</span>
              </div>
              <div className="flex items-center gap-1.5">
                <Clock className="size-3.5 text-amber-500" />
                <span>Real-time SSE Streams</span>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="border-border/80 shadow-xs flex flex-col justify-between">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold flex items-center gap-2">
              <Terminal className="size-4 text-primary" />
              <span>Stdio CLI Bridge</span>
            </CardTitle>
            <CardDescription className="text-xs">
              Ready-to-run script for desktop agents requiring local stdio processes.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            <div className="p-2 bg-muted/60 rounded border font-mono text-[11px] text-muted-foreground truncate">
              scripts/mcp-server.js
            </div>
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              Zero extra dependencies. Forwards local stdio requests to your Maakura instance securely.
            </p>
          </CardContent>
        </Card>
      </div>

      {/* API Keys Table */}
      <Card className="border-border/80 shadow-xs">
        <CardHeader className="flex flex-row items-center justify-between pb-3">
          <div>
            <CardTitle className="text-base font-semibold flex items-center gap-2">
              <Key className="size-4 text-primary" />
              <span>API Access Keys</span>
            </CardTitle>
            <CardDescription className="text-xs">
              Keys used by AI agents to authenticate against the MCP endpoint.
            </CardDescription>
          </div>
          <Button variant="outline" size="sm" onClick={() => setCreateDialogOpen(true)} className="gap-1.5 cursor-pointer text-xs h-8">
            <Plus className="size-3.5" />
            <span>New Key</span>
          </Button>
        </CardHeader>
        <CardContent>
          {keys.length === 0 ? (
            <div className="py-8 text-center text-muted-foreground border border-dashed rounded-lg">
              <Key className="size-8 mx-auto mb-2 opacity-30" />
              <p className="text-sm font-medium">No API keys generated yet</p>
              <p className="text-xs mt-1">Create an API key to allow external AI agents to access your spiders.</p>
              <Button size="sm" variant="secondary" onClick={() => setCreateDialogOpen(true)} className="mt-4 cursor-pointer text-xs">
                Create First Key
              </Button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b text-muted-foreground font-medium">
                    <th className="py-2.5 px-3">Name</th>
                    <th className="py-2.5 px-3 font-mono">Key Prefix</th>
                    <th className="py-2.5 px-3">Role</th>
                    <th className="py-2.5 px-3">Created</th>
                    <th className="py-2.5 px-3">Last Used</th>
                    <th className="py-2.5 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {keys.map((k) => (
                    <tr key={k.id} className="hover:bg-muted/30 transition-colors">
                      <td className="py-3 px-3 font-medium text-foreground">{k.name}</td>
                      <td className="py-3 px-3 font-mono text-muted-foreground">
                        <span className="bg-muted px-1.5 py-0.5 rounded text-[11px]">{k.keyPrefix}...</span>
                      </td>
                      <td className="py-3 px-3">
                        <Badge variant="outline" className="capitalize text-[10px]">
                          {k.role}
                        </Badge>
                      </td>
                      <td className="py-3 px-3 text-muted-foreground">
                        {new Date(k.createdAt).toLocaleDateString()}
                      </td>
                      <td className="py-3 px-3 text-muted-foreground">
                        {k.lastUsedAt ? new Date(k.lastUsedAt).toLocaleString() : "Never"}
                      </td>
                      <td className="py-3 px-3 text-right">
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          disabled={revokingId === k.id}
                          onClick={() => handleRevokeKey(k.id, k.name)}
                          className="text-muted-foreground hover:text-destructive cursor-pointer"
                          title="Revoke API Key"
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Agent Configuration Guide */}
      <Card className="border-border/80 shadow-xs">
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-semibold flex items-center gap-2">
            <Sparkles className="size-4 text-primary" />
            <span>Agent Setup Guide</span>
          </CardTitle>
          <CardDescription className="text-xs">
            Copy-paste configurations to link your preferred AI assistant to Maakura in under 60 seconds.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* Tab Selector */}
          <div className="flex items-center gap-1.5 border-b pb-2">
            {[
              { id: "claude", label: "Claude Desktop" },
              { id: "cursor", label: "Cursor AI" },
              { id: "claude-code", label: "Claude Code CLI" },
              { id: "python", label: "Python / SDK" },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as any)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  activeTab === tab.id
                    ? "bg-primary text-primary-foreground font-semibold shadow-xs"
                    : "text-muted-foreground hover:bg-muted"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Tab 1: Claude Desktop */}
          {activeTab === "claude" && (
            <div className="space-y-3">
              <p className="text-xs text-muted-foreground">
                Add this to your <code className="bg-muted px-1.5 py-0.5 rounded text-foreground font-mono">claude_desktop_config.json</code> file:
              </p>
              <div className="relative">
                <pre className="p-3.5 bg-muted/60 rounded-lg border text-xs font-mono overflow-x-auto text-foreground">
                  {claudeDesktopConfig}
                </pre>
                <div className="absolute top-2.5 right-2.5">
                  <CopyButton value={claudeDesktopConfig} label="Claude Desktop config copied" />
                </div>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Tip: On macOS, this file is located at <code className="font-mono">~/Library/Application Support/Claude/claude_desktop_config.json</code>. On Windows, it is at <code className="font-mono">%APPDATA%\Claude\claude_desktop_config.json</code>.
              </p>
            </div>
          )}

          {/* Tab 2: Cursor */}
          {activeTab === "cursor" && (
            <div className="space-y-3">
              <p className="text-xs text-muted-foreground">
                In Cursor, open <strong>Settings &gt; Features &gt; MCP</strong>, click <strong>+ Add New MCP Server</strong>, and configure:
              </p>
              <div className="space-y-2 text-xs font-mono bg-muted/60 p-3.5 rounded-lg border">
                <div className="flex items-center justify-between">
                  <span><strong>Name:</strong> maakura</span>
                </div>
                <div className="flex items-center justify-between">
                  <span><strong>Type:</strong> sse</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="truncate"><strong>URL:</strong> {mcpEndpointUrl}?apiKey={sampleKeyDisplay}</span>
                  <CopyButton value={`${mcpEndpointUrl}?apiKey=${sampleKeyDisplay}`} label="Cursor URL copied" />
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                Or add directly to <code className="font-mono bg-muted px-1 rounded">.cursor/mcp.json</code> in your repository:
              </p>
              <div className="relative">
                <pre className="p-3.5 bg-muted/60 rounded-lg border text-xs font-mono overflow-x-auto text-foreground">
                  {cursorConfig}
                </pre>
                <div className="absolute top-2.5 right-2.5">
                  <CopyButton value={cursorConfig} label="Cursor config copied" />
                </div>
              </div>
            </div>
          )}

          {/* Tab 3: Claude Code CLI */}
          {activeTab === "claude-code" && (
            <div className="space-y-3">
              <p className="text-xs text-muted-foreground">
                Run this single command in your terminal to connect Claude Code CLI to Maakura:
              </p>
              <div className="relative">
                <pre className="p-3.5 bg-muted/60 rounded-lg border text-xs font-mono overflow-x-auto text-foreground">
                  {claudeCodeCli}
                </pre>
                <div className="absolute top-2.5 right-2.5">
                  <CopyButton value={claudeCodeCli} label="CLI command copied" />
                </div>
              </div>
            </div>
          )}

          {/* Tab 4: Python SDK */}
          {activeTab === "python" && (
            <div className="space-y-3">
              <p className="text-xs text-muted-foreground">
                Connect programmatically using the official <code className="bg-muted px-1 rounded font-mono">mcp</code> Python library:
              </p>
              <div className="relative">
                <pre className="p-3.5 bg-muted/60 rounded-lg border text-xs font-mono overflow-x-auto text-foreground">
                  {pythonScript}
                </pre>
                <div className="absolute top-2.5 right-2.5">
                  <CopyButton value={pythonScript} label="Python snippet copied" />
                </div>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Available Tools Catalog */}
      <Card className="border-border/80 shadow-xs">
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-semibold flex items-center gap-2">
            <Code2 className="size-4 text-primary" />
            <span>Available MCP Tools Catalog ({tools.length})</span>
          </CardTitle>
          <CardDescription className="text-xs">
            These tools are automatically discovered and invokable by your connected AI agent.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {tools.map((tool) => (
              <div key={tool.name} className="p-3 rounded-lg border bg-muted/20 hover:bg-muted/40 transition-colors space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-mono font-semibold text-xs text-primary">{tool.name}</span>
                  {tool.inputSchema.required?.length ? (
                    <Badge variant="outline" className="text-[10px] font-mono">
                      {tool.inputSchema.required.length} required
                    </Badge>
                  ) : null}
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">{tool.description}</p>
                {tool.inputSchema.properties && Object.keys(tool.inputSchema.properties).length > 0 && (
                  <div className="flex items-center gap-1.5 flex-wrap pt-1">
                    {Object.keys(tool.inputSchema.properties).map((prop) => (
                      <span
                        key={prop}
                        className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                          tool.inputSchema.required?.includes(prop)
                            ? "bg-primary/10 text-primary border border-primary/20"
                            : "bg-muted text-muted-foreground"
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

      {/* Create Key Dialog */}
      <Dialog open={createDialogOpen} onOpenChange={setCreateDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <form onSubmit={handleCreateKey}>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Key className="size-5 text-primary" />
                <span>Create Maakura API Key</span>
              </DialogTitle>
              <DialogDescription className="text-xs">
                Generate an API key for your AI agent to authenticate with the Model Context Protocol endpoint.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold">Key Name / Description</label>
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
                    <SelectItem value="admin" className="text-xs">Admin (Full Control — Spiders, Runs & Settings)</SelectItem>
                    <SelectItem value="developer" className="text-xs">Developer (Trigger runs, inspect crawlers)</SelectItem>
                    <SelectItem value="viewer" className="text-xs">Viewer (Read-only access to status and logs)</SelectItem>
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
              <Button type="button" variant="outline" size="sm" onClick={() => setCreateDialogOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={isSubmitting || !keyName.trim()}>
                {isSubmitting ? "Generating..." : "Generate Key"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Newly Created Key Reveal Modal */}
      <Dialog open={Boolean(createdKeyData)} onOpenChange={() => setCreatedKeyData(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-emerald-600">
              <Check className="size-5" />
              <span>API Key Created: {createdKeyData?.name}</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-destructive font-semibold flex items-center gap-1.5 pt-1">
              <AlertTriangle className="size-4 shrink-0" />
              <span>Copy this key now. For security, it will never be displayed again!</span>
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-3">
            <div className="p-3 bg-muted rounded-lg border font-mono text-xs text-foreground break-all flex items-center justify-between gap-2">
              <span className="select-all font-semibold">{createdKeyData?.rawKey}</span>
              <CopyButton value={createdKeyData?.rawKey || ""} label="API Key copied to clipboard" />
            </div>
            <p className="text-xs text-muted-foreground">
              Pass this key in your agent's config or in HTTP requests via the header: <br />
              <code className="font-mono bg-muted px-1.5 py-0.5 rounded text-[11px] text-foreground inline-block mt-1">
                Authorization: Bearer {createdKeyData?.rawKey?.slice(0, 18)}...
              </code>
            </p>
          </div>

          <DialogFooter>
            <Button size="sm" onClick={() => setCreatedKeyData(null)} className="cursor-pointer">
              I Have Saved My Key
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
