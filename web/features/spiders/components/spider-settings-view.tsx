"use client"

import { useState, useEffect } from "react"
import { useRouter } from "next/navigation"
import {
  Save,
  Trash2,
  Loader2,
  ShieldAlert,
  Sliders,
  Plus,
  Activity,
  ShieldCheck,
  Clock,
  Shield,
  Server,
} from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Switch } from "@/components/ui/switch"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { updateSpiderAction, deleteSpiderAction } from "../actions/spider-actions"
import { cn } from "@/lib/utils"
import type { Spider, TelemetryMode } from "../types"
import { ConfirmDialog } from "@/components/shared/confirm-dialog"

interface SpiderSettingsViewProps {
  spider: Spider
  projectId: string
}

export function SpiderSettingsView({
  spider,
  projectId,
}: SpiderSettingsViewProps) {
  const router = useRouter()
  const [loading, setLoading] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false)

  const [name, setName] = useState(spider.name)
  const [spiderName, setSpiderName] = useState(spider.spiderName)
  const [path, setPath] = useState(spider.path)
  const [defaultExportFormat, setDefaultExportFormat] = useState(spider.defaultExportFormat || "json")

  const [telemetryMode, setTelemetryMode] = useState<TelemetryMode>(
    spider.telemetryConfig?.mode || "inherit"
  )
  const [maxRequests, setMaxRequests] = useState<number | null>(
    spider.telemetryConfig?.maxRequests !== undefined ? spider.telemetryConfig.maxRequests : 5000
  )
  const [redactHeaders, setRedactHeaders] = useState<boolean>(
    spider.telemetryConfig?.redactHeaders !== false
  )
  const [retentionDays, setRetentionDays] = useState<number | null>(
    spider.telemetryConfig?.retentionDays ?? null
  )
  const [defaultProxyProfileId, setDefaultProxyProfileId] = useState<string>(
    spider.defaultProxyProfileId || "__none__"
  )
  const [defaultComputeTargetId, setDefaultComputeTargetId] = useState<string>(
    spider.defaultComputeTargetId || "__local__"
  )
  const [proxyProfiles, setProxyProfiles] = useState<
    Array<{
      id: string
      name: string
      rotationStrategy: string
      activeProxies: number
    }>
  >([])
  const [computeTargets, setComputeTargets] = useState<
    Array<{
      id: string
      name: string
      type: string
      region: string
    }>
  >([])

  useEffect(() => {
    let active = true
    Promise.all([
      fetch("/api/proxies?enabledOnly=true").then((r) => r.json()).catch(() => null),
      fetch("/api/compute?enabledOnly=true").then((r) => r.json()).catch(() => null),
    ]).then(([proxyRes, computeRes]) => {
      if (!active) return
      if (proxyRes?.success && Array.isArray(proxyRes.data)) {
        setProxyProfiles(proxyRes.data)
      }
      if (computeRes?.success && Array.isArray(computeRes.data)) {
        setComputeTargets(computeRes.data)
      }
    })
    return () => {
      active = false
    }
  }, [])

  const [argsList, setArgsList] = useState<Array<{ id: string; key: string; value: string }>>(() => {
    const initial = spider.spiderArgs || {}
    const entries = Object.entries(initial)
    if (entries.length === 0) return []
    return entries.map(([k, v]) => ({
      id: Math.random().toString(36).slice(2),
      key: k,
      value: typeof v === "object" ? JSON.stringify(v) : String(v ?? ""),
    }))
  })

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    try {
      const spiderArgs: Record<string, any> = {}
      for (const item of argsList) {
        const k = item.key.trim()
        if (k) {
          let val: any = item.value
          try {
            val = JSON.parse(item.value)
          } catch {
            val = item.value
          }
          spiderArgs[k] = val
        }
      }

      const res = await updateSpiderAction(spider.id, projectId, {
        name,
        spiderName,
        path,
        defaultExportFormat,
        spiderArgs,
        defaultProxyProfileId:
          defaultProxyProfileId && defaultProxyProfileId !== "__none__"
            ? defaultProxyProfileId
            : null,
        defaultComputeTargetId:
          defaultComputeTargetId && defaultComputeTargetId !== "__local__"
            ? defaultComputeTargetId
            : null,
        telemetryConfig: {
          mode: telemetryMode,
          maxRequests,
          redactHeaders,
          retentionDays,
        },
      })

      if (res.success) {
        toast.success("Spider configuration updated")
        router.refresh()
      } else {
        toast.error(res.error || "Failed to update spider")
      }
    } catch {
      toast.error("Failed to update spider")
    } finally {
      setLoading(false)
    }
  }

  const handleConfirmDelete = async () => {
    setDeleting(true)
    try {
      const res = await deleteSpiderAction(spider.id, projectId)
      if (res.success) {
        toast.success("Spider removed")
        router.push(`/projects/${projectId}/spiders`)
      } else {
        toast.error(res.error || "Failed to delete spider")
      }
    } catch {
      toast.error("Failed to delete spider")
    } finally {
      setDeleting(false)
      setDeleteConfirmOpen(false)
    }
  }

  return (
    <div className="space-y-6 w-full">
      {/* General Settings Card */}
      <form onSubmit={handleSave} className="p-6 rounded-sm border border-border bg-card space-y-6 shadow-xs">
        <div className="pb-4 border-b border-border">
          <h2 className="text-base font-bold text-foreground">Spider Configuration</h2>
          <p className="text-xs text-muted-foreground">
            Define the identity, scraper identifier, and file location for this spider.
          </p>
        </div>

        <div className="grid gap-4">
          <div className="space-y-1.5">
            <Label htmlFor="edit-spider-name">Display Name</Label>
            <Input
              id="edit-spider-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={loading}
              required
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="edit-spider-identifier">Scrapy Spider Identifier</Label>
              <Input
                id="edit-spider-identifier"
                value={spiderName}
                onChange={(e) => setSpiderName(e.target.value)}
                disabled={loading}
                className="font-mono"
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="edit-spider-path">Source File Path</Label>
              <Input
                id="edit-spider-path"
                value={path}
                onChange={(e) => setPath(e.target.value)}
                disabled={loading}
                className="font-mono"
                required
              />
            </div>
          </div>

          <div className="space-y-2 pt-2">
            <div>
              <Label className="text-xs font-semibold text-foreground">
                Default Dataset Export Format
              </Label>
              <p className="text-xs text-muted-foreground mt-0.5">
                Automatically exported format when a crawl run for this spider completes.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {[
                { id: "json", label: "JSON", ext: ".json", desc: "Standard formatted JSON array" },
                { id: "csv", label: "CSV", ext: ".csv", desc: "Comma-separated values table" },
                { id: "jsonl", label: "JSON Lines", ext: ".jsonl", desc: "Line-delimited JSON objects" },
              ].map((fmt) => (
                <button
                  key={fmt.id}
                  type="button"
                  onClick={() => setDefaultExportFormat(fmt.id)}
                  disabled={loading}
                  className={cn(
                    "flex flex-col items-start p-3 rounded-md border text-left transition-all cursor-pointer",
                    defaultExportFormat === fmt.id
                      ? "border-primary bg-primary/10 text-foreground ring-1 ring-primary/30"
                      : "border-border bg-card text-muted-foreground hover:text-foreground hover:border-border/80"
                  )}
                >
                  <div className="flex items-center justify-between w-full">
                    <span className="font-semibold text-xs text-foreground uppercase">{fmt.label}</span>
                    <Badge variant="outline" className="text-[10px] font-mono px-1.5 py-0">
                      {fmt.ext}
                    </Badge>
                  </div>
                  <span className="text-[11px] text-muted-foreground mt-1.5">{fmt.desc}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Default Spider Arguments */}
          <div className="space-y-3 pt-4 border-t border-border">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-1.5">
                  <Sliders className="size-3.5 text-primary" />
                  <Label className="text-xs font-semibold text-foreground">
                    Default Spider Arguments
                  </Label>
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Arguments automatically applied (<code className="font-mono text-primary">-a key=value</code>) on every execution of this spider (manual runs, schedules, and workflow steps).
                </p>
              </div>

              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => {
                  setArgsList((prev) => [
                    ...prev,
                    { id: Math.random().toString(36).slice(2), key: "", value: "" },
                  ])
                }}
                className="h-7 text-xs gap-1 cursor-pointer shrink-0"
              >
                <Plus className="size-3" />
                <span>Add Argument</span>
              </Button>
            </div>

            {argsList.length === 0 ? (
              <div className="p-3.5 rounded-md border border-dashed border-border bg-muted/20 text-center">
                <p className="text-xs text-muted-foreground">
                  No default arguments configured. Click <strong>Add Argument</strong> to set arguments that will automatically apply to every run.
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {argsList.map((arg, idx) => (
                  <div key={arg.id} className="flex items-center gap-2">
                    <div className="flex-1">
                      <Input
                        placeholder="Argument name (e.g. tag, depth_limit)"
                        value={arg.key}
                        onChange={(e) => {
                          const updated = [...argsList]
                          updated[idx].key = e.target.value
                          setArgsList(updated)
                        }}
                        disabled={loading}
                        className="font-mono text-xs h-8 bg-background"
                      />
                    </div>
                    <div className="flex-1">
                      <Input
                        placeholder="Value (e.g. humor, 2)"
                        value={arg.value}
                        onChange={(e) => {
                          const updated = [...argsList]
                          updated[idx].value = e.target.value
                          setArgsList(updated)
                        }}
                        disabled={loading}
                        className="font-mono text-xs h-8 bg-background"
                      />
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => {
                        setArgsList((prev) => prev.filter((_, i) => i !== idx))
                      }}
                      className="size-8 text-muted-foreground hover:text-destructive hover:bg-destructive/10 shrink-0 cursor-pointer"
                      title="Remove argument"
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Logging & Network Telemetry Section */}
          <div className="space-y-4 pt-4 border-t border-border">
            <div>
              <div className="flex items-center gap-1.5">
                <Activity className="size-4 text-primary" />
                <Label className="text-sm font-semibold text-foreground">
                  Logging & Network Telemetry
                </Label>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">
                Configure HTTP request/response metrics capture, header redaction, and data retention specifically for this spider.
              </p>
            </div>

            {/* Mode selection */}
            <div className="space-y-2">
              <Label className="text-xs font-medium text-foreground">
                Telemetry Capture Mode
              </Label>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {[
                  {
                    id: "inherit" as TelemetryMode,
                    label: "Inherit Global",
                    badge: "Default",
                    desc: "Uses platform-wide default capture settings.",
                  },
                  {
                    id: "full" as TelemetryMode,
                    label: "Full Telemetry",
                    badge: "Recommended",
                    desc: "Full URL, headers, params, payload, and response previews.",
                  },
                  {
                    id: "errors_only" as TelemetryMode,
                    label: "Errors & Sample",
                    badge: "Optimized",
                    desc: "Full details on 4xx/5xx or failures; lightweight summary for 2xx.",
                  },
                  {
                    id: "summary" as TelemetryMode,
                    label: "Summary Only",
                    badge: "Metadata Only",
                    desc: "Method, URL, status, duration, and size only (no bodies or headers).",
                  },
                  {
                    id: "disabled" as TelemetryMode,
                    label: "Disabled",
                    badge: "Off",
                    desc: "Disable HTTP telemetry recording completely to minimize database usage.",
                  },
                ].map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => setTelemetryMode(mode.id)}
                    disabled={loading}
                    className={cn(
                      "flex flex-col items-start p-3 rounded-md border text-left transition-all cursor-pointer",
                      telemetryMode === mode.id
                        ? "border-primary bg-primary/10 text-foreground ring-1 ring-primary/30"
                        : "border-border bg-card text-muted-foreground hover:text-foreground hover:border-border/80"
                    )}
                  >
                    <div className="flex items-center justify-between w-full">
                      <span className="font-semibold text-xs text-foreground">{mode.label}</span>
                      <Badge variant="outline" className="text-[10px] px-1.5 py-0 font-normal">
                        {mode.badge}
                      </Badge>
                    </div>
                    <span className="text-[11px] text-muted-foreground mt-1.5">{mode.desc}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Limits & Options */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
              {/* Max Requests Cap */}
              <div className="space-y-2 p-3.5 rounded-md border border-border bg-muted/10">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-semibold text-foreground">
                    Max Requests Captured per Run
                  </Label>
                  <span className="text-xs font-mono font-medium text-foreground">
                    {maxRequests === 0 || maxRequests === null ? "Unlimited" : `${maxRequests.toLocaleString()} reqs`}
                  </span>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Caps recorded requests per crawl to prevent storage exhaustion on large scraping jobs.
                </p>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {[
                    { val: 500, label: "500" },
                    { val: 1000, label: "1,000" },
                    { val: 5000, label: "5,000 (Default)" },
                    { val: 10000, label: "10,000" },
                    { val: 0, label: "Unlimited" },
                  ].map((opt) => (
                    <Button
                      key={opt.val}
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => setMaxRequests(opt.val)}
                      disabled={loading}
                      className={cn(
                        "h-7 text-xs font-mono cursor-pointer",
                        (maxRequests === opt.val || (opt.val === 0 && maxRequests === null))
                          ? "border-primary bg-primary/15 text-primary font-semibold"
                          : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {opt.label}
                    </Button>
                  ))}
                </div>
              </div>

              {/* Retention Policy Override */}
              <div className="space-y-2 p-3.5 rounded-md border border-border bg-muted/10">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                    <Clock className="size-3.5 text-muted-foreground" />
                    <span>Data Retention Override</span>
                  </Label>
                  <span className="text-xs font-medium text-foreground">
                    {retentionDays ? `${retentionDays} days` : "Inherit Global"}
                  </span>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Purge requests, logs, and items for this spider after a custom period.
                </p>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {[
                    { val: null, label: "Inherit Global" },
                    { val: 3, label: "3 Days" },
                    { val: 7, label: "7 Days" },
                    { val: 14, label: "14 Days" },
                    { val: 30, label: "30 Days" },
                  ].map((opt) => (
                    <Button
                      key={String(opt.val)}
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => setRetentionDays(opt.val)}
                      disabled={loading}
                      className={cn(
                        "h-7 text-xs cursor-pointer",
                        retentionDays === opt.val
                          ? "border-primary bg-primary/15 text-primary font-semibold"
                          : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {opt.label}
                    </Button>
                  ))}
                </div>
              </div>
            </div>

            {/* Header Redaction Toggle */}
            <div className="flex items-center justify-between p-3.5 rounded-md border border-border bg-muted/10">
              <div className="space-y-0.5 pr-4">
                <div className="flex items-center gap-1.5">
                  <ShieldCheck className="size-4 text-emerald-500" />
                  <Label htmlFor="redact-headers-toggle" className="text-xs font-semibold text-foreground cursor-pointer">
                    Redact Sensitive Headers & Cookies
                  </Label>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Automatically replaces sensitive values (<code className="font-mono text-xs">Authorization</code>, <code className="font-mono text-xs">Cookie</code>, <code className="font-mono text-xs">X-Api-Key</code>) with <code className="font-mono text-xs">[REDACTED]</code> in request and response telemetry.
                </p>
              </div>
              <Switch
                id="redact-headers-toggle"
                checked={redactHeaders}
                onCheckedChange={setRedactHeaders}
                disabled={loading}
              />
            </div>
          </div>
        </div>

        {/* Default Proxy Profile Section */}
        <div className="pt-4 border-t border-border space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-foreground flex items-center gap-1.5">
                <Shield className="size-4 text-primary" />
                <span>Default Proxy Profile</span>
              </h3>
              <p className="text-xs text-muted-foreground">
                Automatically pre-selected when running this spider and inherited by its schedules (unless overridden on the run or schedule).
              </p>
            </div>
            <a
              href="/proxies"
              className="text-xs text-primary hover:underline font-medium shrink-0"
            >
              Manage Profiles
            </a>
          </div>

          <div className="max-w-md space-y-1.5">
            <Label htmlFor="spider-default-proxy" className="text-xs">
              Proxy Pool Profile
            </Label>
            <Select
              value={defaultProxyProfileId}
              onValueChange={(val: any) => setDefaultProxyProfileId(val || "__none__")}
              disabled={loading}
            >
              <SelectTrigger id="spider-default-proxy" className="h-9 text-xs">
                <SelectValue placeholder="No Proxy (Direct)">
                  {(value: any) => {
                    if (!value || value === "__none__") return "No Proxy (Direct)"
                    const p = proxyProfiles.find((pr) => pr.id === value)
                    if (!p) return spider.defaultProxyProfileName || "Selected Proxy Profile"
                    return `${p.name} (${p.activeProxies} ${p.activeProxies === 1 ? "proxy" : "proxies"} · ${p.rotationStrategy})`
                  }}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__" className="text-xs">
                  No Proxy (Direct)
                </SelectItem>
                {proxyProfiles.map((p) => (
                  <SelectItem key={p.id} value={p.id} className="text-xs">
                    {p.name} ({p.activeProxies} {p.activeProxies === 1 ? "proxy" : "proxies"} · {p.rotationStrategy})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* Default Compute Target Section */}
        <div className="pt-4 border-t border-border space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-foreground flex items-center gap-1.5">
                <Server className="size-4 text-primary" />
                <span>Default Compute Target</span>
              </h3>
              <p className="text-xs text-muted-foreground">
                Choose where this spider&apos;s containers execute by default — Local Docker, AWS ECS Fargate, or Google Cloud Run Jobs.
              </p>
            </div>
            <a
              href="/compute"
              className="text-xs text-primary hover:underline font-medium shrink-0"
            >
              Manage Compute
            </a>
          </div>

          <div className="max-w-md space-y-1.5">
            <Label htmlFor="spider-default-compute" className="text-xs">
              Execution Runner
            </Label>
            <Select
              value={defaultComputeTargetId}
              onValueChange={(val: any) => setDefaultComputeTargetId(val || "__local__")}
              disabled={loading}
            >
              <SelectTrigger id="spider-default-compute" className="h-9 text-xs">
                <SelectValue placeholder="Local Docker (Default)">
                  {(value: any) => {
                    if (!value || value === "__local__") return "Local Docker (Default)"
                    const ct = computeTargets.find((t) => t.id === value)
                    if (!ct) return spider.defaultComputeTargetName || "Selected Compute Target"
                    const providerLabel = ct.type === "aws_ecs" ? "AWS ECS" : "GCP Cloud Run"
                    return `${ct.name} (${providerLabel}${ct.region ? ` · ${ct.region}` : ""})`
                  }}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__local__" className="text-xs">
                  Local Docker (Default)
                </SelectItem>
                {computeTargets.map((ct) => {
                  const providerLabel = ct.type === "aws_ecs" ? "AWS ECS" : "GCP Cloud Run"
                  return (
                    <SelectItem key={ct.id} value={ct.id} className="text-xs">
                      {ct.name} ({providerLabel}{ct.region ? ` · ${ct.region}` : ""})
                    </SelectItem>
                  )
                })}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="flex justify-end pt-4 border-t border-border">
          <Button type="submit" disabled={loading} className="gap-1.5 shadow-xs cursor-pointer">
            {loading ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
            <span>Save Changes</span>
          </Button>
        </div>
      </form>



      {/* Danger Zone */}
      <div className="p-6 rounded-sm border border-destructive/30 bg-destructive/5 space-y-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-destructive font-bold text-sm">
            <ShieldAlert className="size-4.5" />
            <span>Danger Zone</span>
          </div>
          <p className="text-xs text-muted-foreground">
            Permanently remove this spider and its associated schedules from the project.
          </p>
        </div>

        <div>
          <Button
            type="button"
            variant="destructive"
            size="sm"
            onClick={() => setDeleteConfirmOpen(true)}
            disabled={deleting}
            className="gap-1.5 cursor-pointer"
          >
            {deleting ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
            <span>Delete Spider</span>
          </Button>
        </div>
      </div>

      {/* Delete Confirmation Dialog */}
      <ConfirmDialog
        open={deleteConfirmOpen}
        onOpenChange={setDeleteConfirmOpen}
        title="Delete Spider"
        description={`Are you sure you want to permanently delete spider "${spider.name}" from this project? All associated crawl schedules will also be removed.`}
        confirmText="Delete Spider"
        variant="destructive"
        loading={deleting}
        onConfirm={handleConfirmDelete}
      />
    </div>
  )
}
