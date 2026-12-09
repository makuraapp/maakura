"use client"

import { useState, useEffect, useRef, useMemo } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { useQuery } from "@tanstack/react-query"
import {
  ArrowLeft,
  Terminal,
  Database,
  Sliders,
  Info,
  Clock,
  Layers,
  FolderGit2,
  Play,
  RotateCcw,
  Ban,
  Loader2,
  LayoutDashboard,
  FileText,
  ShieldCheck,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Download,
  Globe,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { StatusBadge } from "@/components/shared/status-badge"
import { QaStatusBadge } from "@/features/qa/components/qa-status-badge"
import { CopyButton } from "@/components/shared/copy-button"
import { DownloadDialog } from "@/features/exports/components/download-dialog"
import { RunExportsTab, RunExportsToolbar } from "@/features/exports/components/run-exports-tab"
import { getExportsAction } from "@/features/exports/actions/export-actions"
import { RunOverview } from "./run-overview"
import { RunRequests, RunRequestsToolbar } from "./run-requests"
import { RunLogs, RunLogsToolbar } from "./run-logs"
import { RunItems, RunItemsToolbar, type ItemViewFormat } from "./run-items"
import { RunLifecycleTimeline } from "./run-lifecycle-timeline"
import { useRunLive } from "../hooks/use-run-live"
import { cancelRunAction, rerunAction } from "../actions/run-actions"
import { formatDuration, formatRelativeTime, truncateId } from "@/lib/utils"
import { isTerminalStatus } from "@/lib/status"
import { cn } from "@/lib/utils"
import { pageTitle } from "@/lib/ui-classes"
import { RelativeTime } from "@/components/shared/relative-time"
import { toast } from "sonner"
import type { CrawlRun } from "../types"
import type { QaRun, QaRuleResult } from "@/features/qa/types"

import { ConfirmDialog } from "@/components/shared/confirm-dialog"

interface RunDetailsViewProps {
  initialRun: CrawlRun
  logsPurged?: boolean
  itemsPurged?: boolean
  backHref?: string
}

type RunTabKey = "overview" | "requests" | "logs" | "items" | "qa" | "exports"

export function RunDetailsView({ initialRun, logsPurged = false, itemsPurged = false, backHref }: RunDetailsViewProps) {
  const router = useRouter()
  const searchParams = useSearchParams()

  const tabParam = searchParams.get("tab") as RunTabKey | null
  const activeTab: RunTabKey =
    tabParam && ["overview", "requests", "logs", "items", "qa", "exports"].includes(tabParam)
      ? tabParam
      : "overview"

  const { run, logs, stats, items, itemsTotal, requests, requestsTotal, requestsSummary, isLive, refetchAll } = useRunLive(initialRun)

  const exportsQuery = useQuery({
    queryKey: ["exports", run.id],
    queryFn: async () => {
      const res = await getExportsAction(run.id)
      return res.success ? (res.data || []) : []
    },
    refetchInterval: (query) => {
      const data = query.state.data as any[] | undefined
      if (!data) return false
      const hasProcessing = data.some((e) => e.status === "QUEUED" || e.status === "PROCESSING")
      return hasProcessing ? 2000 : false
    },
  })

  // QA data query
  const qaQuery = useQuery({
    queryKey: ["run-qa", run.id],
    queryFn: async (): Promise<{ qaRun: QaRun & { ruleResults: QaRuleResult[] } } | null> => {
      const res = await fetch(`/api/runs/${encodeURIComponent(run.id)}/qa`)
      if (!res.ok) return null
      const json = await res.json()
      return json.data || null
    },
    refetchInterval: run.qaStatus === "RUNNING" ? 2000 : false,
  })
  const qaData = qaQuery.data
  const [cancelling, setCancelling] = useState(false)
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false)
  const [rerunning, setRerunning] = useState(false)
  const [runningQa, setRunningQa] = useState(false)
  // Check if run was already exported in database (server-backed, survives cache clear & refreshes)
  const isAlreadyExported = Boolean(run.hasExport || initialRun.hasExport || run.exported || initialRun.exported)
  const wasTerminalOnMount = useRef(isTerminalStatus(initialRun.status) || isAlreadyExported)
  const prevStatusRef = useRef(initialRun.status)
  const hasAutoExported = useRef(isAlreadyExported)

  useEffect(() => {
    const prevStatus = prevStatusRef.current
    prevStatusRef.current = run.status

    // Never trigger if already marked as exported in DB, or if was already terminal on mount
    if (run.hasExport || run.exported || wasTerminalOnMount.current || hasAutoExported.current) return
    // Only trigger on the exact transition into SUCCEEDED
    if (prevStatus === "SUCCEEDED" || run.status !== "SUCCEEDED") return
    hasAutoExported.current = true

    const triggerAutoExport = async () => {
      try {
        const { autoExportRunAction } = await import("@/features/exports/actions/export-actions")
        const res = await autoExportRunAction(run.id)
        if (res.success && res.created) {
          toast.success("Dataset export ready for download")
        }
      } catch (err) {
        console.error("Auto-export failed:", err)
      }
    }
    triggerAutoExport()
  }, [run.status, run.id, run.hasExport, run.exported])

  const isRunningOrQueued = ["QUEUED", "STARTING", "RUNNING"].includes(run.status)

  const handleTabChange = (v: string) => {
    const params = new URLSearchParams(searchParams.toString())
    if (v === "overview") {
      params.delete("tab")
    } else {
      params.set("tab", v)
    }
    const qs = params.toString()
    router.push(`/runs/${run.id}${qs ? `?${qs}` : ""}`)
  }

  const handleConfirmCancel = async () => {
    setCancelling(true)
    try {
      const res = await cancelRunAction(run.id)
      if (res.success) {
        toast.success("Cancellation requested")
        refetchAll()
      } else {
        toast.error(res.error || "Failed to cancel run")
      }
    } catch {
      toast.error("Failed to cancel run")
    } finally {
      setCancelling(false)
      setConfirmCancelOpen(false)
    }
  }

  const canRunQa = (run.status === "SUCCEEDED" || run.status === "FAILED") && !isRunningOrQueued

  const handleRerun = async () => {
    setRerunning(true)
    try {
      const res = await rerunAction(run.id)
      if (res.success && res.data?.id) {
        toast.success("New crawl run enqueued")
        router.push(`/runs/${res.data.id}`)
      } else {
        toast.error(res.error || "Failed to re-run crawl")
      }
    } catch {
      toast.error("Failed to re-run crawl")
    } finally {
      setRerunning(false)
    }
  }

  const handleRunQa = async () => {
    setRunningQa(true)
    try {
      const { rerunQaAction } = await import("@/features/qa/actions/qa-actions")
      const res = await rerunQaAction(run.id)
      if (res.success) {
        toast.success(`QA completed: ${res.data?.status}`)
        refetchAll()
        qaQuery.refetch()
      } else {
        toast.error(res.error || "Failed to run QA")
      }
    } catch {
      toast.error("Failed to run QA")
    } finally {
      setRunningQa(false)
    }
  }

  // Tab-level Requests toolbar state
  const [requestsSearch, setRequestsSearch] = useState("")
  const [requestsStatusFilter, setRequestsStatusFilter] = useState("ALL")
  const [requestsMethodFilter, setRequestsMethodFilter] = useState("ALL")

  // Tab-level Logs toolbar state
  const [logsSearch, setLogsSearch] = useState("")
  const [logsLevelFilter, setLogsLevelFilter] = useState<"all" | "error" | "warning" | "info">("all")
  const [logsSortOrder, setLogsSortOrder] = useState<"desc" | "asc">("desc")
  const [logsDisplayLimit, setLogsDisplayLimit] = useState<number>(500)

  // Tab-level Items toolbar state
  const defaultItemsFormat: ItemViewFormat = useMemo(() => {
    const fmt = (run.outputFormat || "").toLowerCase()
    if (fmt === "csv") return "csv"
    if (fmt === "jsonl") return "jsonl"
    return "json"
  }, [run.outputFormat])

  const [itemsFormat, setItemsFormat] = useState<ItemViewFormat>(defaultItemsFormat)
  const [itemsSearch, setItemsSearch] = useState("")
  const [itemsDisplayLimit, setItemsDisplayLimit] = useState<number>(100)
  const [itemsIsAllExpanded, setItemsIsAllExpanded] = useState(true)
  const [itemsExpandAllSignal, setItemsExpandAllSignal] = useState(0)
  const [itemsCollapseAllSignal, setItemsCollapseAllSignal] = useState(0)

  useEffect(() => {
    setItemsFormat(defaultItemsFormat)
  }, [defaultItemsFormat])

  const handleToggleItemsExpandCollapse = () => {
    if (itemsIsAllExpanded) {
      setItemsCollapseAllSignal((s) => s + 1)
      setItemsIsAllExpanded(false)
    } else {
      setItemsExpandAllSignal((s) => s + 1)
      setItemsIsAllExpanded(true)
    }
  }

  const isConstrainedHeight = activeTab === "logs" || activeTab === "items" || activeTab === "exports"

  return (
    <div
      className={cn(
        "space-y-4",
        isConstrainedHeight && "h-[calc(100vh-6.5rem)] max-h-[calc(100vh-6.5rem)] flex flex-col overflow-hidden"
      )}
    >
      {/* Top Navigation & Header */}
      <div className="space-y-3 shrink-0 pb-3 border-b border-border">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-3">
              {backHref && (
                <Link
                  href={backHref}
                  className="inline-flex items-center text-xs text-muted-foreground hover:text-foreground font-medium transition-colors cursor-pointer rounded hover:bg-muted/50"
                >
                  <ArrowLeft className="size-4" />
                </Link>
              )}
              <h1 className={cn(pageTitle, "font-mono")}>
                {run.spiderName}
              </h1>
              <StatusBadge status={run.status} size="lg" showIcon />
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-muted-foreground font-mono">
              <div className="flex items-center gap-1.5">
                <span>Run ID:</span>
                <span className="text-foreground font-semibold">{truncateId(run.id, 8)}</span>
                <CopyButton value={run.id} label="Run ID copied" />
              </div>
              <div className="flex items-center gap-1.5">
                <FolderGit2 className="size-3.5 text-muted-foreground" />
                <Link
                  href={`/projects/${run.projectId}`}
                  className="hover:underline text-foreground"
                >
                  {run.projectName || run.projectId}
                </Link>
              </div>
              <div className="flex items-center gap-1.5">
                <Layers className="size-3.5 text-muted-foreground" />
                <span className="truncate max-w-[220px]">{run.deploymentImage || "N/A"}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <Clock className="size-3.5 text-muted-foreground" />
                <RelativeTime date={run.startedAt} fallback="Queued" />
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isRunningOrQueued && (
              <Button
                variant="destructive"
                size="sm"
                onClick={() => setConfirmCancelOpen(true)}
                disabled={cancelling}
                className="gap-1.5 cursor-pointer"
              >
                {cancelling ? <Loader2 className="size-3.5 animate-spin" /> : <Ban className="size-3.5" />}
                <span>Cancel</span>
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={handleRerun}
              disabled={rerunning}
              className="gap-1.5 cursor-pointer"
            >
              {rerunning ? <Loader2 className="size-3.5 animate-spin" /> : <RotateCcw className="size-3.5" />}
              <span>Re-run</span>
            </Button>
            {canRunQa && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleRunQa}
                disabled={runningQa}
                className="gap-1.5 cursor-pointer"
              >
                {runningQa ? <Loader2 className="size-3.5 animate-spin" /> : <ShieldCheck className="size-3.5" />}
                <span>Run QA</span>
              </Button>
            )}
            <DownloadDialog
              runId={run.id}
              runStatus={run.status}
              itemsTotal={itemsTotal}
              onViewAllExports={() => handleTabChange("exports")}
            />
          </div>
        </div>
      </div>

      {/* Execution Lifecycle Status Timeline */}
      <RunLifecycleTimeline
        run={run}
        stats={stats}
        qaData={qaData}
        runningQa={runningQa}
        itemsCount={itemsTotal}
        onSelectTab={handleTabChange}
        variant="compact"
        className="shrink-0"
      />

      {/* Main Tab Controls & Tab-Level Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 shrink-0">
        <Tabs
          value={activeTab}
          onValueChange={handleTabChange}
        >
          <TabsList className="bg-muted/50 p-1 border border-border rounded-md h-9">
            <TabsTrigger value="overview" className="gap-1.5">
              <LayoutDashboard className="size-3.5" />
              <span>Overview</span>
            </TabsTrigger>
            <TabsTrigger value="requests" className="gap-1.5">
              <Globe className="size-3.5" />
              <span>Requests</span>
              {requestsTotal > 0 && (
                <span className="ml-0.5 px-1.5 py-0.2 rounded-full text-xs bg-muted-foreground/15 font-mono">
                  {requestsTotal}
                </span>
              )}
            </TabsTrigger>
            <TabsTrigger value="logs" className="gap-1.5">
              <FileText className="size-3.5" />
              <span>Logs</span>
            </TabsTrigger>
            <TabsTrigger value="items" className="gap-1.5">
              <Database className="size-3.5" />
              <span>Items</span>
              {itemsTotal > 0 && (
                <span className="ml-0.5 px-1.5 py-0.2 rounded-full text-xs bg-muted-foreground/15 font-mono">
                  {itemsTotal}
                </span>
              )}
            </TabsTrigger>
            <TabsTrigger value="exports" className="gap-1.5">
              <Download className="size-3.5" />
              <span>Exports</span>
            </TabsTrigger>
            <TabsTrigger value="qa" className="gap-1.5">
              <ShieldCheck className="size-3.5" />
              <span>Validation</span>
            </TabsTrigger>
          </TabsList>
        </Tabs>

        {/* Tab-Level Toolbar Controls */}
        {activeTab === "requests" && (
          <RunRequestsToolbar
            search={requestsSearch}
            onSearchChange={setRequestsSearch}
            statusFilter={requestsStatusFilter}
            onStatusFilterChange={setRequestsStatusFilter}
            methodFilter={requestsMethodFilter}
            onMethodFilterChange={setRequestsMethodFilter}
            summary={requestsSummary}
            onRefresh={refetchAll}
          />
        )}

        {/* Tab-Level Toolbar Controls */}
        {activeTab === "logs" && (
          <RunLogsToolbar
            logs={logs}
            runId={run.id}
            search={logsSearch}
            onSearchChange={setLogsSearch}
            levelFilter={logsLevelFilter}
            onLevelFilterChange={setLogsLevelFilter}
            sortOrder={logsSortOrder}
            onToggleSortOrder={() => setLogsSortOrder((o) => (o === "desc" ? "asc" : "desc"))}
            displayLimit={logsDisplayLimit}
            onDisplayLimitChange={setLogsDisplayLimit}
            onRefresh={refetchAll}
          />
        )}

        {activeTab === "items" && (
          <RunItemsToolbar
            search={itemsSearch}
            onSearchChange={setItemsSearch}
            format={itemsFormat}
            onFormatChange={setItemsFormat}
            isAllExpanded={itemsIsAllExpanded}
            onToggleExpandCollapse={handleToggleItemsExpandCollapse}
            totalCount={itemsTotal}
            onRefresh={refetchAll}
          />
        )}

        {activeTab === "exports" && (
          <RunExportsToolbar
            runId={run.id}
            onRefresh={refetchAll}
          />
        )}
      </div>

      {/* Tab Panels */}
      <div className={cn("w-full", isConstrainedHeight && "flex-1 min-h-0 flex flex-col overflow-hidden")}>
        {activeTab === "overview" && (
          <RunOverview
            run={run}
            stats={stats}
            logs={logs}
            items={items}
            itemsCount={itemsTotal}
            requests={requests}
            requestsTotal={requestsTotal}
            qaData={qaData}
            runningQa={runningQa}
            onRunQa={handleRunQa}
            onSelectTab={handleTabChange}
          />
        )}
        {activeTab === "requests" && (
          <RunRequests
            requests={requests}
            totalCount={requestsTotal}
            isLive={isLive}
            search={requestsSearch}
            onSearchChange={setRequestsSearch}
            statusFilter={requestsStatusFilter}
            onStatusFilterChange={setRequestsStatusFilter}
            methodFilter={requestsMethodFilter}
            onMethodFilterChange={setRequestsMethodFilter}
            onRefresh={refetchAll}
            hideToolbar
          />
        )}
        {activeTab === "logs" && (
          <RunLogs
            logs={logs}
            runId={run.id}
            isLive={isLive}
            search={logsSearch}
            levelFilter={logsLevelFilter}
            sortOrder={logsSortOrder}
            displayLimit={logsDisplayLimit}
            onDisplayLimitChange={setLogsDisplayLimit}
            onResetFilters={() => {
              setLogsSearch("")
              setLogsLevelFilter("all")
            }}
            onRefresh={refetchAll}
            purged={logsPurged}
            hideToolbar
          />
        )}
        {activeTab === "items" && (
          <RunItems
            runId={run.id}
            items={items}
            totalCount={itemsTotal}
            search={itemsSearch}
            format={itemsFormat}
            onFormatChange={setItemsFormat}
            displayLimit={itemsDisplayLimit}
            expandAllSignal={itemsExpandAllSignal}
            collapseAllSignal={itemsCollapseAllSignal}
            onDisplayLimitChange={setItemsDisplayLimit}
            outputLocation={run.outputLocation}
            outputFormat={run.outputFormat || undefined}
            storageType={run.storage?.type || run.storageType || undefined}
            storageName={run.storage?.name || run.storageName || undefined}
            onRefresh={refetchAll}
            purged={itemsPurged}
            hideToolbar
          />
        )}
        {activeTab === "exports" && (
          <RunExportsTab
            runId={run.id}
            runStatus={run.status}
            itemsTotal={itemsTotal}
            onRefresh={refetchAll}
            hideToolbar
          />
        )}
        {activeTab === "qa" && <RunQaPanel qaData={qaData} qaStatus={run.qaStatus} runningQa={runningQa} />}
      </div>


      {/* Cancel Confirmation Dialog */}
      <ConfirmDialog
        open={confirmCancelOpen}
        onOpenChange={setConfirmCancelOpen}
        title="Stop Crawl Run"
        description="Are you sure you want to stop and cancel this active crawl execution? The crawler container will be gracefully stopped and terminated."
        confirmText="Cancel Execution"
        variant="destructive"
        loading={cancelling}
        onConfirm={handleConfirmCancel}
      />
    </div>
  )
}

function RunQaPanel({
  qaData,
  qaStatus,
  runningQa,
}: {
  qaData: { qaRun: QaRun & { ruleResults: QaRuleResult[] } } | null | undefined
  qaStatus: string | null | undefined
  runningQa: boolean
}) {
  if (runningQa || qaStatus === "RUNNING") {
    return (
      <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
        <Loader2 className="size-6 animate-spin mb-3" />
        <span className="text-sm font-medium">Validating items...</span>
        <span className="text-xs mt-1">This may take a moment for large datasets.</span>
      </div>
    )
  }

  if (!qaData?.qaRun) {
    return (
      <div className="text-center py-12 text-muted-foreground text-sm">
        No validation results available. Run QA to validate this crawl.
      </div>
    )
  }

  const { qaRun } = qaData

  // Defensive: ensure numeric fields are numbers
  const checkedCount = Number(qaRun.checkedCount) || 0
  const passedCount = Number(qaRun.passedCount) || 0
  const failedCount = Number(qaRun.failedCount) || 0
  const warningCount = Number(qaRun.warningCount) || 0
  const failureRate = Number(qaRun.failureRate) || 0
  const configVersion = Number(qaRun.configVersion) || 0
  const hasResults = Array.isArray(qaRun.ruleResults) && qaRun.ruleResults.length > 0
  const failureSamples = Array.isArray(qaRun.failureSamples) ? qaRun.failureSamples : []

  return (
    <div className="space-y-5">
      {/* Summary cards */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <div className="rounded-md border border-border p-3 text-center">
          <div className="text-lg font-bold tabular-nums text-foreground">{checkedCount}</div>
          <div className="text-xs text-muted-foreground">Checked</div>
        </div>
        <div className="rounded-md border border-emerald-200 bg-emerald-50 dark:bg-emerald-950 dark:border-emerald-800 p-3 text-center">
          <div className="text-lg font-bold tabular-nums text-emerald-700 dark:text-emerald-300">{passedCount}</div>
          <div className="text-xs text-emerald-600 dark:text-emerald-400">Passed</div>
        </div>
        <div className="rounded-md border border-red-200 bg-red-50 dark:bg-red-950 dark:border-red-800 p-3 text-center">
          <div className="text-lg font-bold tabular-nums text-red-700 dark:text-red-300">{failedCount}</div>
          <div className="text-xs text-red-600 dark:text-red-400">Failed</div>
        </div>
        <div className="rounded-md border border-amber-200 bg-amber-50 dark:bg-amber-950 dark:border-amber-800 p-3 text-center">
          <div className="text-lg font-bold tabular-nums text-amber-700 dark:text-amber-300">{warningCount}</div>
          <div className="text-xs text-amber-600 dark:text-amber-400">Warnings</div>
        </div>
        <div className="rounded-md border border-border p-3 text-center">
          <div className="text-lg font-bold tabular-nums text-foreground">{failureRate.toFixed(1)}%</div>
          <div className="text-xs text-muted-foreground">Failure Rate</div>
        </div>
      </div>

      {/* Timing */}
      <div className="flex items-center gap-4 text-xs text-muted-foreground">
        <div className="flex items-center gap-1">
          <Clock className="size-3" />
          <span>Started <RelativeTime date={typeof qaRun.startedAt === "string" ? qaRun.startedAt : null} fallback="—" /></span>
        </div>
        {qaRun.finishedAt && typeof qaRun.finishedAt === "string" && (
          <div className="flex items-center gap-1">
            <span>Finished <RelativeTime date={qaRun.finishedAt} fallback="—" /></span>
          </div>
        )}
        <Badge variant="outline" className="text-xs font-mono">
          Config v{configVersion}
        </Badge>
      </div>

      {/* Error */}
      {typeof qaRun.errorMessage === "string" && qaRun.errorMessage && (
        <div className="p-3 rounded-md bg-destructive/10 text-destructive text-xs border border-destructive/20">
          {qaRun.errorMessage}
        </div>
      )}

      {/* Rule Results */}
      {hasResults ? (
        <div className="space-y-1.5">
          <h4 className="text-xs font-semibold text-foreground">Rule Results</h4>
          {qaRun.ruleResults.map((result: any) => (
            <QaRuleResultRow key={result?.id || Math.random()} result={result} />
          ))}
        </div>
      ) : (
        <div className="text-xs text-muted-foreground text-center py-4">
          No rule results available
        </div>
      )}

      {/* Failure Samples */}
      {failureSamples.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-xs font-semibold text-foreground">Failure Samples</h4>
          <div className="max-h-64 overflow-y-auto space-y-1.5">
            {failureSamples.map((sample: any, i: number) => {
              const itemId = Number(sample?.itemId) || i
              const fieldPath = typeof sample?.fieldPath === "string" ? sample.fieldPath : null
              const message = typeof sample?.message === "string" ? sample.message : "Check failed"
              const value = sample?.value

              return (
                <div key={i} className="text-xs p-2.5 rounded-md bg-muted/30 border border-border/50 space-y-1">
                  <div className="flex items-center gap-2 text-muted-foreground">
                    <span className="font-mono">Item #{itemId}</span>
                    {fieldPath && (
                      <>
                        <span>·</span>
                        <span className="font-mono text-foreground">{fieldPath}</span>
                      </>
                    )}
                  </div>
                  <div className="text-foreground">{message}</div>
                  {value !== undefined && value !== null && typeof value !== "object" && (
                    <div className="pl-2 border-l-2 border-border">
                      <span className="font-mono text-xs text-muted-foreground">Value: </span>
                      <span className="font-mono text-xs text-foreground">{String(value)}</span>
                    </div>
                  )}
                  {value !== undefined && value !== null && typeof value === "object" && (
                    <div className="flex flex-wrap gap-x-3 gap-y-0.5 pl-2 border-l-2 border-border">
                      {Object.entries(value).map(([k, v]) => (
                        <div key={k} className="flex items-center gap-1 text-xs">
                          <span className="text-muted-foreground">{k}:</span>
                          <span className="font-mono text-foreground truncate max-w-[200px]" title={typeof v === "object" ? JSON.stringify(v) : String(v)}>
                            {typeof v === "object" ? JSON.stringify(v) : String(v)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

function QaRuleResultRow({ result }: { result: any }) {
  const status = typeof result?.status === "string" ? result.status : "UNKNOWN"
  const severity = typeof result?.ruleSeverity === "string" ? result.ruleSeverity : "error"
  const ruleName = typeof result?.ruleName === "string" ? result.ruleName : "Unknown Rule"
  const ruleOperator = typeof result?.ruleOperator === "string" ? result.ruleOperator : "—"
  const passedCount = Number(result?.passedCount) || 0
  const checkedCount = Number(result?.checkedCount) || 0

  const isPassed = status === "PASSED"
  const isFailed = status === "FAILED"
  const isWarning = isFailed && severity === "warning"
  const isInfo = isFailed && severity === "info"

  return (
    <div
      className={cn(
        "flex items-center gap-3 px-3 py-2 rounded-md border text-xs",
        isPassed && "bg-emerald-50/50 border-emerald-200 dark:bg-emerald-950/30 dark:border-emerald-800",
        isWarning && "bg-amber-50/50 border-amber-200 dark:bg-amber-950/30 dark:border-amber-800",
        isInfo && "bg-blue-50/50 border-blue-200 dark:bg-blue-950/30 dark:border-blue-800",
        isFailed && !isWarning && !isInfo && "bg-red-50/50 border-red-200 dark:bg-red-950/30 dark:border-red-800",
      )}
    >
      {isPassed ? (
        <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
      ) : isWarning ? (
        <AlertTriangle className="size-4 text-amber-600 dark:text-amber-400 shrink-0" />
      ) : isInfo ? (
        <Info className="size-4 text-blue-600 dark:text-blue-400 shrink-0" />
      ) : (
        <XCircle className="size-4 text-red-600 dark:text-red-400 shrink-0" />
      )}
      <span className="font-medium text-foreground flex-1">{ruleName}</span>
      <Badge variant="outline" className="text-xs px-1 py-0 font-mono">
        {ruleOperator}
      </Badge>
      <span className="text-muted-foreground tabular-nums">
        {passedCount}/{checkedCount}
      </span>
    </div>
  )
}
