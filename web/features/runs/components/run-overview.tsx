"use client"

import { useState } from "react"
import Link from "next/link"
import {
  CheckCircle2,
  XCircle,
  Clock,
  RotateCw,
  Cpu,
  Layers,
  HardDrive,
  Cloud,
  Database,
  FileCode,
  Shield,
  Sliders,
  Terminal,
  Box,
  Hash,
  Timer,
  Gauge,
  ArrowDownToLine,
  ArrowUpFromLine,
  RotateCcw,
  ChevronDown,
  ShieldCheck,
  AlertTriangle,
  Activity,
  ArrowRight,
  Loader2,
  FileText,
  Radio,
  Server,
  Filter,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { CopyButton } from "@/components/shared/copy-button"
import { JsonViewer } from "@/components/shared/json-viewer"
import { StatTile } from "@/components/shared/stat-tile"
import { QaStatusBadge } from "@/features/qa/components/qa-status-badge"
import { RelativeTime } from "@/components/shared/relative-time"
import {
  cardPanel,
  sectionHeader,
  statTileLabel,
  statTileValue,
} from "@/lib/ui-classes"
import { cn, formatDuration, truncateId, maskProxyUrl } from "@/lib/utils"
import type { CrawlRun, CrawlStat } from "../types"
import type { QaRun, QaRuleResult } from "@/features/qa/types"

interface RunOverviewProps {
  run: CrawlRun
  stats?: CrawlStat | null
  qaData?: { qaRun: QaRun & { ruleResults: QaRuleResult[] } } | null
  runningQa?: boolean
  onRunQa?: () => void
  onSelectTab?: (tab: string) => void
}

function formatBytes(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return "0 B"
  const k = 1024
  const sizes = ["B", "KB", "MB", "GB", "TB"]
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`
}

function formatRate(num?: number | null, unit = "/m"): string {
  if (num === undefined || num === null || isNaN(num) || num <= 0) return ""
  return `${num.toFixed(1)}${unit}`
}

export function RunOverview({
  run,
  stats,
  qaData,
  runningQa = false,
  onRunQa,
  onSelectTab,
}: RunOverviewProps) {
  const [showRawStats, setShowRawStats] = useState(false)

  const isTerminal = ["SUCCEEDED", "FAILED", "TIMEOUT", "CANCELLED", "LOST", "STARTUP_FAILED"].includes(run.status)
  const isFailed = ["FAILED", "TIMEOUT", "LOST", "STARTUP_FAILED"].includes(run.status)

  // Scrapy engine statistics
  const s = stats?.stats || {}
  const hasStats = Object.keys(s).length > 0

  const itemsScraped = Number(s["item_scraped_count"] ?? s["item_count"] ?? run.itemCount ?? run.itemsCount ?? 0)
  const itemsPerMinute = s["items_per_minute"] ? Number(s["items_per_minute"]) : null

  const requestCount = Number(s["downloader/request_count"] ?? s["request_count"] ?? 0)
  const responseCount = Number(s["downloader/response_count"] ?? s["response_count"] ?? 0)
  const responsesPerMinute = s["responses_per_minute"] ? Number(s["responses_per_minute"]) : null

  const bytesDownloaded = Number(s["downloader/response_bytes"] ?? run.outputSizeBytes ?? 0)
  const bytesUploaded = Number(s["downloader/request_bytes"] ?? 0)

  // Status code breakdown
  let status200 = 0
  let status3xx = 0
  let status4xx = 0
  let status5xx = 0

  Object.entries(s).forEach(([key, val]) => {
    const match = key.match(/downloader\/response_status_count\/(\d+)/)
    if (match) {
      const code = parseInt(match[1], 10)
      const count = Number(val) || 0
      if (code >= 200 && code < 300) status200 += count
      else if (code >= 300 && code < 400) status3xx += count
      else if (code >= 400 && code < 500) status4xx += count
      else if (code >= 500) status5xx += count
    }
  })

  // Fallback if regex didn't catch 200 OK
  if (status200 === 0 && s["downloader/response_status_count/200"]) {
    status200 = Number(s["downloader/response_status_count/200"])
  }

  const totalStatusResponses = status200 + status3xx + status4xx + status5xx
  const successRate = totalStatusResponses > 0 ? ((status200 / totalStatusResponses) * 100).toFixed(1) : null

  // Scrapy system metrics
  const dupeCount = Number(s["dupefilter/filtered"] ?? 0)
  const retryCount = Number(s["retry/count"] ?? run.retryCount ?? 0)
  const robotsReq = Number(s["robotstxt/request_count"] ?? 0)
  const peakMemoryBytes = Number(s["memusage/max"] ?? 0)
  const startupMemoryBytes = Number(s["memusage/startup"] ?? 0)
  const errorLogs = Number(s["log_count/ERROR"] ?? 0)
  const warningLogs = Number(s["log_count/WARNING"] ?? 0)
  const infoLogs = Number(s["log_count/INFO"] ?? 0)
  const finishReason = s["finish_reason"] ? String(s["finish_reason"]) : null

  // Storage details
  const storageType = run.storage?.type || run.storageType || "postgres"
  const storageName = run.storage?.name || run.storageName || "PostgreSQL (Default)"
  const outputFormat = run.outputFormat || "JSONL"
  const hasArgs = Object.keys(run.spiderArgs || {}).length > 0

  // QA metrics
  const effectiveQaStatus = runningQa ? "RUNNING" : run.qaStatus
  const qaRun = qaData?.qaRun
  const qaChecked = qaRun?.checkedCount ?? 0
  const qaPassed = qaRun?.passedCount ?? 0
  const qaFailed = qaRun?.failedCount ?? 0
  const qaWarnings = qaRun?.warningCount ?? 0
  const qaFailureRate = qaRun?.failureRate !== undefined ? Number(qaRun.failureRate).toFixed(1) : null

  // Execution steps with 5 distinct phases
  type StepState = "completed" | "running" | "failed" | "pending"

  const isQueued = run.status === "QUEUED"
  const isStarting = run.status === "STARTING"
  const isRunning = run.status === "RUNNING"
  const isSucceeded = run.status === "SUCCEEDED"
  const isQaRunning = Boolean(runningQa || run.qaStatus === "RUNNING" || (isSucceeded && qaRun?.status === "RUNNING"))
  const isQaFailed = Boolean(run.qaStatus === "FAILED" || qaRun?.status === "FAILED")
  const isQaPassed = Boolean(
    run.qaStatus === "PASSED" ||
    (run.qaStatus as string) === "WARNING" ||
    (run.qaStatus as string) === "PASSED_WITH_WARNINGS" ||
    qaRun?.status === "PASSED" ||
    qaRun?.status === "PASSED_WITH_WARNINGS"
  )

  const queuedState: StepState = isFailed && !run.startedAt && isQueued
    ? "failed"
    : isQueued
      ? "running"
      : "completed"

  const startingState: StepState = isQueued
    ? "pending"
    : isStarting
      ? (run.status === "STARTUP_FAILED" ? "failed" : "running")
      : run.status === "STARTUP_FAILED"
        ? "failed"
        : "completed"

  const crawlingState: StepState = isQueued || isStarting
    ? "pending"
    : isRunning
      ? "running"
      : isFailed && !isQaFailed && !run.startedAt
        ? "failed"
        : isFailed && !isQaFailed
          ? "failed"
          : "completed"

  const qaState: StepState = isQueued || isStarting || isRunning
    ? "pending"
    : isQaRunning
      ? "running"
      : isQaFailed
        ? "failed"
        : (isQaPassed || isSucceeded)
          ? "completed"
          : isFailed
            ? "pending"
            : "completed"

  const completionState: StepState = (isFailed || isQaFailed)
    ? "failed"
    : isSucceeded && !isQaRunning
      ? "completed"
      : "pending"

  const steps: Array<{
    id: string
    title: string
    description: string
    state: StepState
  }> = [
    {
      id: "QUEUED",
      title: "Queued",
      description: run.createdAt ? "Submitted to queue" : "Awaiting worker",
      state: queuedState,
    },
    {
      id: "STARTING",
      title: "Starting",
      description: run.startedAt ? "Container launched" : run.status === "STARTUP_FAILED" ? "Container startup failed" : "Image & container",
      state: startingState,
    },
    {
      id: "CRAWLING",
      title: "Crawling",
      description: isRunning ? "Spider active" : isTerminal ? (itemsScraped > 0 ? `${itemsScraped.toLocaleString()} items extracted` : "Crawl finished") : "Spider running",
      state: crawlingState,
    },
    {
      id: "VALIDATING_QA",
      title: "Validating QA",
      description: isQaRunning
        ? "Evaluating QA rules..."
        : isQaFailed
          ? "QA checks failed"
          : (qaChecked > 0 ? `${qaPassed}/${qaChecked} rules passed` : isQaPassed ? "QA verified" : isTerminal ? "Validation complete" : "Quality checks"),
      state: qaState,
    },
    {
      id: "COMPLETION",
      title: isSucceeded && !isQaFailed ? "Succeeded" : (isFailed || isQaFailed) ? (run.status === "TIMEOUT" ? "Timed Out" : run.status === "CANCELLED" ? "Cancelled" : "Failed") : "Completion",
      description: isSucceeded && !isQaFailed
        ? (finishReason ? `Reason: ${finishReason}` : "Completed cleanly")
        : (isFailed || isQaFailed)
          ? (run.error || "Execution error")
          : "Awaiting completion",
      state: completionState,
    },
  ]

  return (
    <div className="space-y-6">
      {/* ── 1. Top KPI Strip (Site-wide Consistent StatTiles) ── */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
        <StatTile
          label="Items Scraped"
          icon={Box}
          value={
            <span className="flex items-baseline justify-between gap-1">
              <span>{itemsScraped.toLocaleString()}</span>
              {itemsPerMinute && itemsPerMinute > 0 && (
                <span className="text-[11px] font-normal font-sans text-muted-foreground">
                  {formatRate(itemsPerMinute)}
                </span>
              )}
            </span>
          }
        />

        <StatTile
          label="Duration"
          icon={Timer}
          value={
            <span className="flex items-baseline justify-between gap-1">
              <span>{formatDuration(run.startedAt, run.finishedAt)}</span>
              {finishReason && (
                <span className="text-[10px] font-normal font-sans text-muted-foreground truncate max-w-[55px]">
                  {finishReason}
                </span>
              )}
            </span>
          }
        />

        <StatTile
          label="Requests"
          icon={ArrowUpFromLine}
          value={
            <span className="flex items-baseline justify-between gap-1">
              <span>{requestCount > 0 ? requestCount.toLocaleString() : "—"}</span>
              {bytesUploaded > 0 && (
                <span className="text-[10px] font-normal font-sans text-muted-foreground">
                  {formatBytes(bytesUploaded)}
                </span>
              )}
            </span>
          }
        />

        <StatTile
          label="Responses"
          icon={ArrowDownToLine}
          value={
            <span className="flex items-baseline justify-between gap-1">
              <span>{responseCount > 0 ? responseCount.toLocaleString() : "—"}</span>
              {successRate && (
                <span className="text-[10px] font-normal font-sans text-muted-foreground">
                  {successRate}% OK
                </span>
              )}
            </span>
          }
        />

        <StatTile
          label="Peak Memory"
          icon={Cpu}
          value={
            <span className="flex items-baseline justify-between gap-1">
              <span>{peakMemoryBytes > 0 ? formatBytes(peakMemoryBytes) : run.resourceLimits?.memory || "Default"}</span>
              {startupMemoryBytes > 0 && peakMemoryBytes > 0 && (
                <span className="text-[10px] font-normal font-sans text-muted-foreground">
                  init {formatBytes(startupMemoryBytes)}
                </span>
              )}
            </span>
          }
        />

        <StatTile
          label="QA Validation"
          icon={ShieldCheck}
          value={
            <span className="flex items-center justify-between gap-1">
              <QaStatusBadge status={effectiveQaStatus as any} size="sm" />
              {qaFailureRate !== null && effectiveQaStatus !== "RUNNING" && (
                <span className="text-[10px] font-mono font-medium text-muted-foreground">
                  {qaFailureRate}% fail
                </span>
              )}
            </span>
          }
        />
      </div>

      {/* ── 2. Error Diagnostic Banner (If Run Failed) ── */}
      {isFailed && run.error && (
        <div className="p-4 rounded-md border border-destructive/40 bg-destructive/10 text-destructive space-y-1.5 shadow-xs">
          <div className="flex items-center gap-2 font-semibold text-sm">
            <AlertTriangle className="size-4 shrink-0" />
            <span>Execution Failure Diagnostics</span>
            {run.exitCode !== null && (
              <Badge variant="destructive" className="ml-auto text-[10px] font-mono">
                Exit Code: {run.exitCode}
              </Badge>
            )}
          </div>
          <pre className="text-xs font-mono whitespace-pre-wrap break-all opacity-95 bg-background/50 p-2.5 rounded border border-destructive/20 mt-1">
            {run.error}
          </pre>
        </div>
      )}

      {/* ── 3. Execution Lifecycle Stepper ── */}
      <div className={cn(cardPanel, "p-5 space-y-4")}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <h3 className={sectionHeader}>
            <Activity className="size-4 shrink-0 text-muted-foreground" />
            <span>Execution Lifecycle</span>
          </h3>
          <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-muted-foreground">
            {run.containerId && (
              <div className="flex items-center gap-1 bg-muted/50 px-2 py-0.5 rounded border border-border/60">
                <span>Container:</span>
                <span className="text-foreground font-semibold">{truncateId(run.containerId, 10)}</span>
                <CopyButton value={run.containerId} size="icon-xs" label="Container ID copied" />
              </div>
            )}
            {run.workerId && (
              <div className="flex items-center gap-1 bg-muted/50 px-2 py-0.5 rounded border border-border/60">
                <span>Worker:</span>
                <span className="text-foreground">{run.workerId}</span>
              </div>
            )}
            {run.exitCode !== null && (
              <div className="flex items-center gap-1 bg-muted/50 px-2 py-0.5 rounded border border-border/60">
                <span>Exit Code:</span>
                <span className="font-bold text-foreground">
                  {run.exitCode}
                </span>
              </div>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {steps.map((step, idx) => {
            const isDone = step.state === "completed"
            const isActive = step.state === "running"
            const isError = step.state === "failed"
            return (
              <div
                key={step.id}
                className={cn(
                  "p-3.5 rounded-md border text-xs transition-all relative flex flex-col justify-between gap-2 shadow-2xs",
                  isDone
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-950 dark:text-emerald-200"
                    : isActive
                      ? "border-amber-500/50 bg-amber-500/10 text-amber-950 dark:text-amber-200 ring-1 ring-amber-500/30 font-medium"
                      : isError
                        ? "border-rose-500/50 bg-rose-500/10 text-rose-950 dark:text-rose-200 font-medium"
                        : "border-border/40 bg-muted/10 text-muted-foreground"
                )}
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-xs tracking-tight flex items-center gap-1.5">
                    <span
                      className={cn(
                        "size-4 rounded-full flex items-center justify-center text-[10px] font-mono font-bold shrink-0",
                        isDone
                          ? "bg-emerald-600 text-white"
                          : isActive
                            ? "bg-amber-500 text-amber-950"
                            : isError
                              ? "bg-rose-600 text-white"
                              : "bg-muted text-muted-foreground"
                      )}
                    >
                      {idx + 1}
                    </span>
                    <span className="truncate">{step.title}</span>
                  </span>
                  {isDone ? (
                    <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  ) : isActive ? (
                    <RotateCw className="size-4 text-amber-600 dark:text-amber-400 shrink-0 animate-spin" />
                  ) : isError ? (
                    <XCircle className="size-4 text-rose-600 dark:text-rose-400 shrink-0" />
                  ) : (
                    <Clock className="size-4 text-muted-foreground/40 shrink-0" />
                  )}
                </div>
                <p
                  className={cn(
                    "text-[11px] leading-snug line-clamp-2",
                    isDone
                      ? "text-emerald-800/80 dark:text-emerald-300/80"
                      : isActive
                        ? "text-amber-800/90 dark:text-amber-300/90"
                        : isError
                          ? "text-rose-800/90 dark:text-rose-300/90"
                          : "text-muted-foreground"
                  )}
                >
                  {step.description}
                </p>
              </div>
            )
          })}
        </div>
      </div>

      {/* ── 4. Scrapy Engine Traffic & Diagnostics Grid ── */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Network & HTTP Traffic */}
        <div className={cn(cardPanel, "p-5 space-y-4")}>
          <div className="flex items-center justify-between pb-2 border-b border-border">
            <h3 className={sectionHeader}>
              <Radio className="size-4 shrink-0 text-muted-foreground" />
              <span>Network & HTTP Responses</span>
            </h3>
            {totalStatusResponses > 0 && (
              <Badge variant="outline" className="font-mono text-[10px]">
                {totalStatusResponses.toLocaleString()} Total Responses
              </Badge>
            )}
          </div>

          <div className="space-y-3">
            {/* Status Code Pills */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div className="p-2.5 rounded bg-muted/30 border border-border/60 text-center">
                <span className="text-[10px] font-semibold uppercase text-muted-foreground block">
                  2xx OK
                </span>
                <span className="text-base font-bold font-mono text-foreground">
                  {status200.toLocaleString()}
                </span>
                {totalStatusResponses > 0 && (
                  <span className="text-[10px] font-mono text-muted-foreground block mt-0.5">
                    {((status200 / totalStatusResponses) * 100).toFixed(1)}%
                  </span>
                )}
              </div>
              <div className="p-2.5 rounded bg-muted/30 border border-border/60 text-center">
                <span className="text-[10px] font-semibold uppercase text-muted-foreground block">
                  3xx Redirect
                </span>
                <span className="text-base font-bold font-mono text-foreground">
                  {status3xx.toLocaleString()}
                </span>
                {totalStatusResponses > 0 && (
                  <span className="text-[10px] font-mono text-muted-foreground block mt-0.5">
                    {((status3xx / totalStatusResponses) * 100).toFixed(1)}%
                  </span>
                )}
              </div>
              <div className="p-2.5 rounded bg-muted/30 border border-border/60 text-center">
                <span className="text-[10px] font-semibold uppercase text-muted-foreground block">
                  4xx Client
                </span>
                <span className="text-base font-bold font-mono text-foreground">
                  {status4xx.toLocaleString()}
                </span>
                {totalStatusResponses > 0 && (
                  <span className="text-[10px] font-mono text-muted-foreground block mt-0.5">
                    {((status4xx / totalStatusResponses) * 100).toFixed(1)}%
                  </span>
                )}
              </div>
              <div className="p-2.5 rounded bg-muted/30 border border-border/60 text-center">
                <span className="text-[10px] font-semibold uppercase text-muted-foreground block">
                  5xx Server
                </span>
                <span className="text-base font-bold font-mono text-foreground">
                  {status5xx.toLocaleString()}
                </span>
                {totalStatusResponses > 0 && (
                  <span className="text-[10px] font-mono text-muted-foreground block mt-0.5">
                    {((status5xx / totalStatusResponses) * 100).toFixed(1)}%
                  </span>
                )}
              </div>
            </div>

            {/* Distribution Bar */}
            {totalStatusResponses > 0 && (
              <div className="space-y-1">
                <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden flex">
                  {status200 > 0 && (
                    <div
                      style={{ width: `${(status200 / totalStatusResponses) * 100}%` }}
                      className="bg-foreground/80 h-full transition-all"
                      title={`2xx OK: ${status200}`}
                    />
                  )}
                  {status3xx > 0 && (
                    <div
                      style={{ width: `${(status3xx / totalStatusResponses) * 100}%` }}
                      className="bg-muted-foreground/60 h-full transition-all"
                      title={`3xx Redirect: ${status3xx}`}
                    />
                  )}
                  {status4xx > 0 && (
                    <div
                      style={{ width: `${(status4xx / totalStatusResponses) * 100}%` }}
                      className="bg-muted-foreground/40 h-full transition-all"
                      title={`4xx Client: ${status4xx}`}
                    />
                  )}
                  {status5xx > 0 && (
                    <div
                      style={{ width: `${(status5xx / totalStatusResponses) * 100}%` }}
                      className="bg-muted-foreground/20 h-full transition-all"
                      title={`5xx Server: ${status5xx}`}
                    />
                  )}
                </div>
              </div>
            )}

            {/* Transfer Volume & Duplicates */}
            <div className="space-y-2 pt-1 font-mono text-xs">
              <div className="flex items-center justify-between p-2 rounded bg-muted/40 border border-border/60">
                <span className="text-muted-foreground flex items-center gap-1.5 font-sans">
                  <ArrowDownToLine className="size-3.5 text-muted-foreground" />
                  Bandwidth In (Downloaded)
                </span>
                <span className="font-semibold text-foreground">{formatBytes(bytesDownloaded)}</span>
              </div>
              <div className="flex items-center justify-between p-2 rounded bg-muted/40 border border-border/60">
                <span className="text-muted-foreground flex items-center gap-1.5 font-sans">
                  <ArrowUpFromLine className="size-3.5 text-muted-foreground" />
                  Bandwidth Out (Sent)
                </span>
                <span className="font-semibold text-foreground">{formatBytes(bytesUploaded)}</span>
              </div>
              <div className="flex items-center justify-between p-2 rounded bg-muted/40 border border-border/60">
                <span className="text-muted-foreground flex items-center gap-1.5 font-sans">
                  <Filter className="size-3.5 text-muted-foreground" />
                  Duplicate Requests Filtered
                </span>
                <span className="font-semibold text-foreground">{dupeCount}</span>
              </div>
              {robotsReq > 0 && (
                <div className="flex items-center justify-between p-2 rounded bg-muted/40 border border-border/60">
                  <span className="text-muted-foreground font-sans">Robots.txt Requests</span>
                  <span className="text-foreground">{robotsReq}</span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Engine Diagnostics & Logs */}
        <div className={cn(cardPanel, "p-5 space-y-4")}>
          <div className="flex items-center justify-between pb-2 border-b border-border">
            <h3 className={sectionHeader}>
              <FileText className="size-4 shrink-0 text-muted-foreground" />
              <span>Logs & Engine Diagnostics</span>
            </h3>
            {onSelectTab && (
              <Button
                variant="ghost"
                size="xs"
                onClick={() => onSelectTab("logs")}
                className="text-xs h-7 text-muted-foreground hover:text-foreground gap-1 cursor-pointer"
              >
                <span>View Full Logs</span>
                <ArrowRight className="size-3" />
              </Button>
            )}
          </div>

          <div className="space-y-3">
            {/* Log Level Counters */}
            <div className="grid grid-cols-3 gap-2">
              <div className="p-2.5 rounded bg-muted/30 border border-border/60 text-center">
                <span className="text-[10px] font-semibold uppercase text-muted-foreground block">
                  Errors
                </span>
                <span className="text-base font-bold font-mono text-foreground">
                  {errorLogs}
                </span>
              </div>
              <div className="p-2.5 rounded bg-muted/30 border border-border/60 text-center">
                <span className="text-[10px] font-semibold uppercase text-muted-foreground block">
                  Warnings
                </span>
                <span className="text-base font-bold font-mono text-foreground">
                  {warningLogs}
                </span>
              </div>
              <div className="p-2.5 rounded bg-muted/30 border border-border/60 text-center">
                <span className="text-[10px] font-semibold uppercase text-muted-foreground block">
                  Info Logs
                </span>
                <span className="text-base font-bold font-mono text-foreground">
                  {infoLogs}
                </span>
              </div>
            </div>

            {/* Performance Details */}
            <div className="space-y-2 pt-1 font-mono text-xs">
              <div className="flex items-center justify-between p-2 rounded bg-muted/40 border border-border/60">
                <span className="text-muted-foreground font-sans">Request Rate</span>
                <span className="font-semibold text-foreground">{formatRate(responsesPerMinute) || "—"}</span>
              </div>
              <div className="flex items-center justify-between p-2 rounded bg-muted/40 border border-border/60">
                <span className="text-muted-foreground font-sans">Retried Requests</span>
                <span className="font-semibold text-foreground">{retryCount}</span>
              </div>
              <div className="flex items-center justify-between p-2 rounded bg-muted/40 border border-border/60">
                <span className="text-muted-foreground font-sans">Max Request Depth</span>
                <span className="font-semibold text-foreground">
                  {s["request_depth_max"] !== undefined ? String(s["request_depth_max"]) : "—"}
                </span>
              </div>
              <div className="flex items-center justify-between p-2 rounded bg-muted/40 border border-border/60">
                <span className="text-muted-foreground font-sans">Engine Status</span>
                <span className="font-semibold text-foreground uppercase text-[11px]">
                  {finishReason || (run.status === "RUNNING" ? "Running" : "Idle")}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ── 5. QA Quality & Validation Overview ── */}
      <div className={cn(cardPanel, "p-5 space-y-4")}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-border">
          <div className="flex items-center gap-2.5">
            <h3 className={sectionHeader}>
              <ShieldCheck className="size-4 shrink-0 text-muted-foreground" />
              <span>Dataset QA & Validation</span>
            </h3>
            <QaStatusBadge status={effectiveQaStatus as any} size="default" />
            {qaRun?.configVersion && (
              <Badge variant="outline" className="font-mono text-[10px]">
                Config v{qaRun.configVersion}
              </Badge>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onRunQa && isTerminal && (
              <Button
                variant="outline"
                size="sm"
                onClick={onRunQa}
                disabled={runningQa}
                className="gap-1.5 cursor-pointer text-xs h-8"
              >
                {runningQa ? <Loader2 className="size-3.5 animate-spin" /> : <ShieldCheck className="size-3.5" />}
                <span>{effectiveQaStatus ? "Re-run QA" : "Run Validation"}</span>
              </Button>
            )}
            {onSelectTab && effectiveQaStatus && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onSelectTab("qa")}
                className="gap-1 cursor-pointer text-xs h-8 text-muted-foreground hover:text-foreground"
              >
                <span>Full QA Report</span>
                <ArrowRight className="size-3.5" />
              </Button>
            )}
          </div>
        </div>

        {qaRun ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-center">
              <div className="p-3 rounded-md border border-border bg-muted/20">
                <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider block">Checked</span>
                <span className="text-lg font-bold font-mono text-foreground">{qaChecked}</span>
              </div>
              <div className="p-3 rounded-md border border-border bg-muted/20">
                <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider block">Passed</span>
                <span className="text-lg font-bold font-mono text-foreground">{qaPassed}</span>
              </div>
              <div className="p-3 rounded-md border border-border bg-muted/20">
                <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider block">Failed</span>
                <span className="text-lg font-bold font-mono text-foreground">{qaFailed}</span>
              </div>
              <div className="p-3 rounded-md border border-border bg-muted/20">
                <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider block">Warnings</span>
                <span className="text-lg font-bold font-mono text-foreground">{qaWarnings}</span>
              </div>
              <div className="p-3 rounded-md border border-border bg-muted/20">
                <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider block">Failure Rate</span>
                <span className="text-lg font-bold font-mono text-foreground">
                  {qaFailureRate}%
                </span>
              </div>
            </div>

            {/* Failure samples preview if failures exist */}
            {qaRun.failureSamples && qaRun.failureSamples.length > 0 && (
              <div className="p-3 rounded-md bg-muted/20 border border-border/60 space-y-2">
                <div className="flex items-center justify-between text-xs font-semibold text-foreground">
                  <span>Sample Validation Failures ({qaRun.failureSamples.length})</span>
                  {onSelectTab && (
                    <button
                      type="button"
                      onClick={() => onSelectTab("qa")}
                      className="hover:underline text-[11px] font-normal cursor-pointer text-muted-foreground hover:text-foreground"
                    >
                      View all in Validation tab →
                    </button>
                  )}
                </div>
                <div className="space-y-1.5">
                  {qaRun.failureSamples.slice(0, 3).map((sample, idx) => (
                    <div key={idx} className="flex items-center gap-2 text-xs font-mono p-1.5 rounded bg-background/60 border border-border/40">
                      <span className="text-muted-foreground font-semibold shrink-0">Item #{sample.itemId}</span>
                      {sample.fieldPath && (
                        <span className="text-foreground font-semibold truncate shrink-0">
                          {sample.fieldPath}:
                        </span>
                      )}
                      <span className="text-muted-foreground truncate">{sample.message}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-col sm:flex-row items-center justify-between p-4 rounded-md bg-muted/20 border border-border/60 text-xs text-muted-foreground gap-3">
            <div className="flex items-center gap-2.5">
              <Shield className="size-4 text-muted-foreground shrink-0" />
              <span>
                {isTerminal
                  ? "This crawl run has not been validated against the spider's QA rules yet."
                  : "Validation runs automatically after the crawl finishes cleanly."}
              </span>
            </div>
            {onRunQa && isTerminal && (
              <Button
                variant="outline"
                size="xs"
                onClick={onRunQa}
                disabled={runningQa}
                className="gap-1 cursor-pointer shrink-0"
              >
                {runningQa ? <Loader2 className="size-3 animate-spin" /> : <ShieldCheck className="size-3" />}
                <span>Validate Items Now</span>
              </Button>
            )}
          </div>
        )}
      </div>

      {/* ── 6. Storage & Infrastructure Grid ── */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Storage Destination Card */}
        <div className={cn(cardPanel, "p-5 space-y-3.5")}>
          <div className="flex items-center justify-between pb-2 border-b border-border">
            <h3 className={sectionHeader}>
              {storageType === "s3" ? (
                <Cloud className="size-4 shrink-0 text-muted-foreground" />
              ) : storageType === "filesystem" ? (
                <HardDrive className="size-4 shrink-0 text-muted-foreground" />
              ) : (
                <Database className="size-4 shrink-0 text-muted-foreground" />
              )}
              <span>Storage & Export Delivery</span>
            </h3>
            {onSelectTab && (
              <Button
                variant="ghost"
                size="xs"
                onClick={() => onSelectTab("items")}
                className="text-xs h-7 text-muted-foreground hover:text-foreground gap-1 cursor-pointer"
              >
                <span>Browse Items</span>
                <ArrowRight className="size-3" />
              </Button>
            )}
          </div>

          <div className="space-y-2 font-mono text-xs">
            <div className="flex items-center justify-between p-2 rounded bg-muted/40 border border-border/60">
              <span className="text-muted-foreground font-sans">Storage Target</span>
              <div className="flex items-center gap-2">
                <span className="font-semibold text-foreground">{storageName}</span>
                <Badge variant="outline" className="text-[9px] uppercase font-mono px-1.5 py-0">
                  {storageType}
                </Badge>
              </div>
            </div>

            <div className="flex items-center justify-between p-2 rounded bg-muted/40 border border-border/60">
              <span className="text-muted-foreground font-sans">Output Format</span>
              <span className="font-semibold text-foreground uppercase">{outputFormat}</span>
            </div>

            {run.outputSizeBytes ? (
              <div className="flex items-center justify-between p-2 rounded bg-muted/40 border border-border/60">
                <span className="text-muted-foreground font-sans">Dataset File Size</span>
                <span className="font-semibold text-foreground">{formatBytes(run.outputSizeBytes)}</span>
              </div>
            ) : null}

            {run.outputLocation && (
              <div className="flex items-center justify-between p-2 rounded bg-muted/40 border border-border/60">
                <div className="flex items-center gap-1.5 truncate min-w-0 pr-2">
                  <FileCode className="size-3.5 text-muted-foreground shrink-0" />
                  <span className="text-foreground truncate text-[11px]">{run.outputLocation}</span>
                </div>
                <CopyButton value={run.outputLocation} size="icon-xs" label="Location copied" />
              </div>
            )}
          </div>
        </div>

        {/* Runtime & Infrastructure Card */}
        <div className={cn(cardPanel, "p-5 space-y-3.5")}>
          <div className="flex items-center justify-between pb-2 border-b border-border">
            <h3 className={sectionHeader}>
              <Server className="size-4 text-muted-foreground shrink-0" />
              <span>Runtime & Environment</span>
            </h3>
            <Badge variant="outline" className="text-[10px] font-mono capitalize">
              {run.provider || "Docker"}
            </Badge>
          </div>

          <div className="space-y-2 font-mono text-xs">
            <div className="flex items-center justify-between p-2 rounded bg-muted/40 border border-border/60">
              <span className="text-muted-foreground font-sans">Spider & Project</span>
              <div className="flex items-center gap-1.5 truncate">
                <span className="font-semibold text-foreground">{run.spiderName}</span>
                <span className="text-muted-foreground">in</span>
                <Link
                  href={`/projects/${run.projectId}`}
                  className="hover:underline truncate max-w-[120px] text-foreground font-medium"
                >
                  {run.projectName || truncateId(run.projectId, 8)}
                </Link>
              </div>
            </div>

            <div className="flex items-center justify-between p-2 rounded bg-muted/40 border border-border/60">
              <span className="text-muted-foreground font-sans">Docker Image</span>
              <div className="flex items-center gap-1 truncate max-w-[200px]">
                <span className="truncate text-foreground font-semibold text-[11px]">
                  {run.deploymentImage || "N/A"}
                </span>
                {run.deploymentImage && <CopyButton value={run.deploymentImage} size="icon-xs" />}
              </div>
            </div>

            <div className="flex items-center justify-between p-2 rounded bg-muted/40 border border-border/60">
              <span className="text-muted-foreground font-sans">Compute Limits</span>
              <div className="flex items-center gap-2">
                <span className="text-foreground">
                  CPU: {run.resourceLimits?.cpu ? `${run.resourceLimits.cpu}c` : "default"}
                </span>
                <span className="text-muted-foreground">·</span>
                <span className="text-foreground">
                  Mem: {run.resourceLimits?.memory || "default"}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-between p-2 rounded bg-muted/40 border border-border/60">
              <span className="text-muted-foreground font-sans">Proxy Configuration</span>
              <div className="flex items-center gap-1.5">
                <span className="font-semibold text-[11px] text-foreground">
                  {run.proxyConfig?.enabled ? "Active" : "None"}
                </span>
                {run.proxyConfig?.url && (
                  <span className="text-[10px] text-muted-foreground truncate max-w-[120px]">
                    ({maskProxyUrl(run.proxyConfig.url)})
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ── 7. Spider Arguments (If present) ── */}
      {hasArgs && (
        <div className={cn(cardPanel, "p-5 space-y-3")}>
          <div className="flex items-center justify-between pb-2 border-b border-border">
            <h3 className={sectionHeader}>
              <Sliders className="size-4 text-muted-foreground shrink-0" />
              <span>Spider Runtime Arguments</span>
            </h3>
            <Badge variant="outline" className="text-[10px] font-mono">
              {Object.keys(run.spiderArgs).length} Arguments
            </Badge>
          </div>
          <JsonViewer data={run.spiderArgs} defaultExpanded={true} />
        </div>
      )}

      {/* ── 8. Collapsible Raw Scrapy Engine Statistics ── */}
      {hasStats && (
        <div className={cn(cardPanel, "p-4 space-y-3")}>
          <button
            type="button"
            onClick={() => setShowRawStats(!showRawStats)}
            className="w-full flex items-center justify-between text-xs text-muted-foreground hover:text-foreground cursor-pointer transition-colors"
          >
            <div className="flex items-center gap-2 font-medium">
              <ChevronDown className={cn("size-4 transition-transform duration-200", showRawStats && "rotate-180")} />
              <span>Raw Scrapy Internal Counters ({Object.keys(s).length} keys)</span>
            </div>
            <span className="text-[11px] text-muted-foreground hover:text-foreground">{showRawStats ? "Hide" : "Show raw JSON"}</span>
          </button>
          {showRawStats && (
            <div className="pt-2 border-t border-border">
              <JsonViewer data={s} defaultExpanded={true} initialExpandDepth={2} maxHeight="max-h-[500px]" />
            </div>
          )}
        </div>
      )}
    </div>
  )
}
