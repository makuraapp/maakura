"use client"

import { useState, useMemo, useEffect } from "react"
import Link from "next/link"
import {
  CheckCircle2,
  XCircle,
  Clock,
  HardDrive,
  Database,
  ShieldCheck,
  AlertTriangle,
  Activity,
  ArrowDownToLine,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ArrowRight,
  Radio,
  Server,
  Filter,
  Search,
  ExternalLink,
  RotateCw,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { CopyButton } from "@/components/shared/copy-button"
import { JsonViewer } from "@/components/shared/json-viewer"
import { StatTile } from "@/components/shared/stat-tile"
import { QaStatusBadge } from "@/features/qa/components/qa-status-badge"
import { RelativeTime } from "@/components/shared/relative-time"
import { cardPanel, sectionHeader, tableShell } from "@/lib/ui-classes"
import { cn, formatDuration, truncateId, maskProxyUrl } from "@/lib/utils"
import type { CrawlRun, CrawlStat, CrawlLog, CrawlItem } from "../types"
import type { QaRun, QaRuleResult, QaRunStatus } from "@/features/qa/types"

export interface EndpointHit {
  url: string
  method: string
  endpoint: string
  host: string
  hits: number
  statusCodes: Record<number, number>
  lastStatus: number
  lastSeenAt: string | null
}

interface RunOverviewProps {
  run: CrawlRun
  stats?: CrawlStat | null
  logs?: CrawlLog[]
  items?: CrawlItem[]
  itemsCount?: number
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

// Scrapy engine and middleware regex patterns
const CRAWL_LOG_REGEX = /Crawled\s+\((\d{3})\)\s+<([A-Z]+)\s+([^>]+)>(?:\s+\(referer:\s*([^)]*)\))?/i
const REDIRECT_LOG_REGEX = /Redirecting\s+\((\d{3})\)\s+to\s+<([A-Z]+)\s+([^>]+)>/i
const SCRAPED_FROM_REGEX = /Scraped\s+from\s+<(\d{3})\s+([^>]+)>/i
const DUPLICATE_REQ_REGEX = /Filtered\s+duplicate\s+request:\s*<([A-Z]+)\s+([^>]+)>/i
const GENERIC_HTTP_REQ_REGEX = /<([A-Z]+)\s+(https?:\/\/[^>]+)>/i
const LOGSTATS_REGEX = /Crawled\s+(\d+)\s+pages\s+\(at\s+[\d.]+\s+pages\/min\),\s+scraped\s+(\d+)\s+items/i

export function RunOverview({
  run,
  stats,
  logs = [],
  items = [],
  itemsCount = 0,
  qaData,
  runningQa = false,
  onRunQa,
  onSelectTab,
}: RunOverviewProps) {
  const [showRawStats, setShowRawStats] = useState(false)
  const [endpointSearch, setEndpointSearch] = useState("")
  const [statusFilter, setStatusFilter] = useState("ALL")
  const [endpointPage, setEndpointPage] = useState(1)
  const pageSize = 10

  // 1. Live Duration Timer
  const [now, setNow] = useState<number>(Date.now())
  const isRunning =
    run.status === "RUNNING" ||
    run.status === "STARTING" ||
    (Boolean(run.startedAt) && !run.finishedAt)

  useEffect(() => {
    if (!isRunning) return
    const interval = setInterval(() => {
      setNow(Date.now())
    }, 1000)
    return () => clearInterval(interval)
  }, [isRunning])

  const liveDuration = useMemo(() => {
    if (!run.startedAt) return "Pending"
    return formatDuration(run.startedAt, run.finishedAt || now)
  }, [run.startedAt, run.finishedAt, now])

  // 2. Extract Real-Time Crawled Endpoints & Requests from Logs & Scraped Items
  const { endpointHits, logStats } = useMemo(() => {
    const map = new Map<string, EndpointHit>()
    let logRequests = 0
    let logResponses = 0
    let logScrapedCount = 0
    const statusCounts: Record<string, number> = {
      "2xx": 0,
      "3xx": 0,
      "4xx": 0,
      "5xx": 0,
    }
    const specificStatusCounts: Record<number, number> = {}

    // Helper to record an endpoint hit
    const recordHit = (
      rawUrl: string,
      method = "GET",
      statusCode = 200,
      timestamp: string | null = null,
      incrementCounters = false
    ) => {
      let cleanUrl = rawUrl.trim()
      if (!cleanUrl.startsWith("http://") && !cleanUrl.startsWith("https://")) {
        return
      }

      let endpoint = cleanUrl
      let host = ""
      try {
        const parsed = new URL(cleanUrl)
        endpoint = parsed.pathname + (parsed.search || "")
        host = parsed.host
      } catch {
        endpoint = cleanUrl
      }

      if (incrementCounters) {
        logRequests++
        logResponses++

        if (statusCode >= 200 && statusCode < 300) statusCounts["2xx"]++
        else if (statusCode >= 300 && statusCode < 400) statusCounts["3xx"]++
        else if (statusCode >= 400 && statusCode < 500) statusCounts["4xx"]++
        else if (statusCode >= 500 && statusCode < 600) statusCounts["5xx"]++

        specificStatusCounts[statusCode] = (specificStatusCounts[statusCode] || 0) + 1
      }

      const key = `${method} ${cleanUrl}`
      const existing = map.get(key)
      if (existing) {
        existing.hits++
        existing.statusCodes[statusCode] = (existing.statusCodes[statusCode] || 0) + 1
        existing.lastStatus = statusCode
        if (timestamp) existing.lastSeenAt = timestamp
      } else {
        map.set(key, {
          url: cleanUrl,
          method,
          endpoint: endpoint || "/",
          host,
          hits: 1,
          statusCodes: { [statusCode]: 1 },
          lastStatus: statusCode,
          lastSeenAt: timestamp,
        })
      }
    }

    // 2a. Parse Logs for Scrapy HTTP requests
    for (const log of logs) {
      if (!log.message) continue
      const msg = log.message

      const logstatsMatch = msg.match(LOGSTATS_REGEX)
      if (logstatsMatch) {
        const pages = parseInt(logstatsMatch[1], 10)
        const scraped = parseInt(logstatsMatch[2], 10)
        if (!isNaN(scraped)) logScrapedCount = Math.max(logScrapedCount, scraped)
        if (!isNaN(pages)) {
          logRequests = Math.max(logRequests, pages)
          logResponses = Math.max(logResponses, pages)
        }
        continue
      }

      const crawlMatch = msg.match(CRAWL_LOG_REGEX)
      if (crawlMatch) {
        const statusCode = parseInt(crawlMatch[1], 10)
        const method = crawlMatch[2].toUpperCase()
        const rawUrl = crawlMatch[3].trim()
        recordHit(rawUrl, method, statusCode, log.timestamp || null, true)
        continue
      }

      const redirectMatch = msg.match(REDIRECT_LOG_REGEX)
      if (redirectMatch) {
        const statusCode = parseInt(redirectMatch[1], 10)
        const method = redirectMatch[2].toUpperCase()
        const rawUrl = redirectMatch[3].trim()
        recordHit(rawUrl, method, statusCode, log.timestamp || null, true)
        continue
      }

      const scrapedMatch = msg.match(SCRAPED_FROM_REGEX)
      if (scrapedMatch) {
        const statusCode = parseInt(scrapedMatch[1], 10)
        const rawUrl = scrapedMatch[2].trim()
        logScrapedCount++
        recordHit(rawUrl, "GET", statusCode, log.timestamp || null, true)
        continue
      }

      const dupMatch = msg.match(DUPLICATE_REQ_REGEX)
      if (dupMatch) {
        const method = dupMatch[1].toUpperCase()
        const rawUrl = dupMatch[2].trim()
        recordHit(rawUrl, method, 200, log.timestamp || null, true)
        continue
      }

      const genericReqMatch = msg.match(GENERIC_HTTP_REQ_REGEX)
      if (genericReqMatch) {
        const method = genericReqMatch[1].toUpperCase()
        const rawUrl = genericReqMatch[2].trim()
        recordHit(rawUrl, method, 200, log.timestamp || null, true)
        continue
      }
    }

    // 2b. Extract URLs from Scraped Items (ensures URLs appear for existing runs or spiders without debug engine logs)
    const itemUrlKeys = [
      "source_url",
      "url",
      "link",
      "page_url",
      "item_url",
      "response_url",
      "target_url",
      "origin_url",
      "canonical_url",
      "href",
    ]

    for (const it of items) {
      const data = (it as any).item || (it as any).data || it
      if (!data || typeof data !== "object") continue

      let itemUrl = ""
      for (const key of itemUrlKeys) {
        if (typeof data[key] === "string" && (data[key].startsWith("http://") || data[key].startsWith("https://"))) {
          itemUrl = data[key].trim()
          break
        }
      }

      if (!itemUrl) {
        for (const val of Object.values(data)) {
          if (typeof val === "string" && (val.startsWith("http://") || val.startsWith("https://"))) {
            itemUrl = val.trim()
            break
          }
        }
      }

      if (itemUrl) {
        // If not already recorded from logs, record it from item
        const key = `GET ${itemUrl}`
        const isNew = !map.has(key)
        recordHit(itemUrl, "GET", 200, it.createdAt || null, isNew)
      }
    }

    // 2c. If still empty, check spider arguments for initial URLs
    if (map.size === 0 && run.spiderArgs) {
      for (const v of Object.values(run.spiderArgs)) {
        if (typeof v === "string" && (v.startsWith("http://") || v.startsWith("https://"))) {
          recordHit(v.trim(), "GET", 200, run.startedAt || null, true)
        }
      }
    }

    return {
      endpointHits: Array.from(map.values()).sort((a, b) => b.hits - a.hits),
      logStats: {
        requests: logRequests,
        responses: logResponses,
        scrapedCount: logScrapedCount,
        statusCounts,
        specificStatusCounts,
      },
    }
  }, [logs, items, run.spiderArgs, run.startedAt])

  // 3. Merged Engine Statistics
  const s = stats?.stats || {}
  const hasStats = Object.keys(s).length > 0

  const itemsScraped = Math.max(
    itemsCount,
    items.length,
    run.itemsCount ?? 0,
    run.itemCount ?? 0,
    Number(s["item_scraped_count"] ?? s["item_count"] ?? 0),
    logStats.scrapedCount || 0
  )

  const itemsPerMinute = s["items_per_minute"] ? Number(s["items_per_minute"]) : null

  const endpointTotalHits = endpointHits.reduce((acc, h) => acc + h.hits, 0)
  const endpointResponseCount = endpointHits.reduce(
    (acc, h) => acc + Object.values(h.statusCodes).reduce((sum, v) => sum + v, 0),
    0
  )

  const requestCount = Math.max(
    Number(s["downloader/request_count"] ?? s["request_count"] ?? 0),
    logStats.requests,
    endpointTotalHits
  )

  const responseCount = Math.max(
    Number(s["downloader/response_count"] ?? s["response_count"] ?? 0),
    logStats.responses,
    endpointResponseCount
  )

  const bytesDownloaded = Number(s["downloader/response_bytes"] ?? run.outputSizeBytes ?? 0)
  const bytesUploaded = Number(s["downloader/request_bytes"] ?? 0)

  // Status code breakdown merging stats, log counts & endpoint hits
  let status200 = Math.max(
    logStats.statusCounts["2xx"],
    endpointHits.reduce((acc, h) => {
      let sum = 0
      for (const [code, count] of Object.entries(h.statusCodes)) {
        if (code.startsWith("2")) sum += count
      }
      return acc + sum
    }, 0)
  )
  let status3xx = Math.max(
    logStats.statusCounts["3xx"],
    endpointHits.reduce((acc, h) => {
      let sum = 0
      for (const [code, count] of Object.entries(h.statusCodes)) {
        if (code.startsWith("3")) sum += count
      }
      return acc + sum
    }, 0)
  )
  let status4xx = Math.max(
    logStats.statusCounts["4xx"],
    endpointHits.reduce((acc, h) => {
      let sum = 0
      for (const [code, count] of Object.entries(h.statusCodes)) {
        if (code.startsWith("4")) sum += count
      }
      return acc + sum
    }, 0)
  )
  let status5xx = Math.max(
    logStats.statusCounts["5xx"],
    endpointHits.reduce((acc, h) => {
      let sum = 0
      for (const [code, count] of Object.entries(h.statusCodes)) {
        if (code.startsWith("5")) sum += count
      }
      return acc + sum
    }, 0)
  )

  Object.entries(s).forEach(([key, val]) => {
    const match = key.match(/downloader\/response_status_count\/(\d+)/)
    if (match) {
      const code = parseInt(match[1], 10)
      const count = Number(val) || 0
      if (code >= 200 && code < 300) status200 = Math.max(status200, count)
      else if (code >= 300 && code < 400) status3xx = Math.max(status3xx, count)
      else if (code >= 400 && code < 500) status4xx = Math.max(status4xx, count)
      else if (code >= 500) status5xx = Math.max(status5xx, count)
    }
  })

  const totalStatusResponses = status200 + status3xx + status4xx + status5xx
  const successRate =
    totalStatusResponses > 0 ? ((status200 / totalStatusResponses) * 100).toFixed(1) : null

  const dupeCount = Number(s["dupefilter/filtered"] ?? 0)
  const retryCount = Number(s["retry/count"] ?? run.retryCount ?? 0)
  const robotsReq = Number(s["robotstxt/request_count"] ?? 0)
  const finishReason = s["finish_reason"] ? String(s["finish_reason"]) : null

  // Storage details
  const storageType = run.storage?.type || run.storageType || "postgres"
  const storageName = run.storage?.name || run.storageName || "PostgreSQL (Default)"
  const outputFormat = run.outputFormat || "JSONL"

  // QA metrics
  const effectiveQaStatus = runningQa ? "RUNNING" : run.qaStatus
  const isQaRunning = Boolean(runningQa || run.qaStatus === "RUNNING")
  const isQaFailed = Boolean(run.qaStatus === "FAILED" || qaData?.qaRun?.status === "FAILED")
  const isQaPassed = Boolean(
    run.qaStatus === "PASSED" ||
    (run.qaStatus as string) === "WARNING" ||
    (run.qaStatus as string) === "PASSED_WITH_WARNINGS" ||
    qaData?.qaRun?.status === "PASSED"
  )

  const failedRules =
    qaData?.qaRun?.ruleResults?.filter((r) => r.status === "FAILED" || r.status === "ERROR") || []
  const qaFailureReason =
    failedRules.length > 0
      ? failedRules
          .map((r) =>
            r.ruleName
              ? `${r.ruleName}${r.failedCount ? ` (${r.failedCount} failed items)` : ""}`
              : "Rule failed"
          )
          .join(", ")
      : qaData?.qaRun?.errorMessage ||
        qaData?.qaRun?.failureSamples?.[0]?.message ||
        (qaData?.qaRun?.failedCount
          ? `${qaData.qaRun.failedCount} items failed validation rules`
          : null)

  const isRunFailed = ["FAILED", "TIMEOUT", "LOST", "STARTUP_FAILED"].includes(run.status)
  const isTerminal = ["SUCCEEDED", "FAILED", "TIMEOUT", "CANCELLED", "LOST", "STARTUP_FAILED"].includes(run.status)

  // Execution steps with 5 distinct phases (Queued -> Starting -> Running -> QA Checking -> Completed)
  type StepState = "completed" | "running" | "failed" | "pending"

  const isQueued = run.status === "QUEUED"
  const isStarting = run.status === "STARTING"
  const isCrawlRunning = run.status === "RUNNING"
  const isSucceeded = run.status === "SUCCEEDED"

  const qaRun = qaData?.qaRun
  const qaChecked = qaRun?.checkedCount ?? 0
  const qaPassed = qaRun?.passedCount ?? 0

  const queuedState: StepState =
    isRunFailed && !run.startedAt && isQueued
      ? "failed"
      : isQueued
      ? "running"
      : "completed"

  const startingState: StepState = isQueued
    ? "pending"
    : isStarting
    ? run.status === "STARTUP_FAILED"
      ? "failed"
      : "running"
    : run.status === "STARTUP_FAILED"
    ? "failed"
    : "completed"

  const crawlingState: StepState =
    isQueued || isStarting
      ? "pending"
      : isCrawlRunning
      ? "running"
      : isRunFailed && !isQaFailed && !run.startedAt
      ? "failed"
      : isRunFailed && !isQaFailed
      ? "failed"
      : "completed"

  const qaState: StepState =
    isQueued || isStarting || isCrawlRunning
      ? "pending"
      : isQaRunning
      ? "running"
      : isQaFailed
      ? "failed"
      : isQaPassed || isSucceeded
      ? "completed"
      : isRunFailed
      ? "pending"
      : "completed"

  const completionState: StepState =
    isRunFailed || isQaFailed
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
      description: run.createdAt
        ? isQueued
          ? "Waiting in job queue"
          : "Submitted to queue"
        : "Awaiting worker",
      state: queuedState,
    },
    {
      id: "STARTING",
      title: "Starting",
      description: run.startedAt
        ? "Container launched"
        : run.status === "STARTUP_FAILED"
        ? "Startup failed"
        : "Worker initialization",
      state: startingState,
    },
    {
      id: "CRAWLING",
      title: "Running",
      description: isCrawlRunning
        ? itemsScraped > 0
          ? `${itemsScraped.toLocaleString()} items scraped`
          : "Spider actively crawling"
        : isTerminal
        ? itemsScraped > 0
          ? `${itemsScraped.toLocaleString()} items extracted`
          : "Crawl finished"
        : "Spider execution",
      state: crawlingState,
    },
    {
      id: "QA_CHECK",
      title: "QA Checking",
      description: isQaRunning
        ? "Evaluating QA rules..."
        : isQaFailed
        ? "Validation checks failed"
        : qaChecked > 0
        ? `${qaPassed}/${qaChecked} rules passed`
        : isQaPassed
        ? "Quality verified"
        : isTerminal
        ? "Validation complete"
        : "Quality validation",
      state: qaState,
    },
    {
      id: "COMPLETION",
      title:
        isSucceeded && !isQaFailed
          ? "Completed"
          : isRunFailed || isQaFailed
          ? run.status === "TIMEOUT"
            ? "Timed Out"
            : run.status === "CANCELLED"
            ? "Cancelled"
            : "Failed"
          : "Completion",
      description:
        isSucceeded && !isQaFailed
          ? finishReason
            ? `Reason: ${finishReason}`
            : "Finished cleanly"
          : isRunFailed || isQaFailed
          ? run.error || (isQaFailed ? "QA validation failed" : "Execution error")
          : "Awaiting completion",
      state: completionState,
    },
  ]

  // Filtered & Paginated Endpoints
  const filteredEndpoints = useMemo(() => {
    const q = endpointSearch.trim().toLowerCase()
    return endpointHits.filter((item) => {
      const matchesSearch =
        !q ||
        item.endpoint.toLowerCase().includes(q) ||
        item.url.toLowerCase().includes(q) ||
        item.host.toLowerCase().includes(q)

      if (!matchesSearch) return false

      if (statusFilter === "ALL") return true
      if (statusFilter === "2xx") return Object.keys(item.statusCodes).some((c) => c.startsWith("2"))
      if (statusFilter === "3xx") return Object.keys(item.statusCodes).some((c) => c.startsWith("3"))
      if (statusFilter === "4xx") return Object.keys(item.statusCodes).some((c) => c.startsWith("4"))
      if (statusFilter === "5xx") return Object.keys(item.statusCodes).some((c) => c.startsWith("5"))

      return Boolean(item.statusCodes[parseInt(statusFilter, 10)])
    })
  }, [endpointHits, endpointSearch, statusFilter])

  const totalEndpointPages = Math.max(1, Math.ceil(filteredEndpoints.length / pageSize))
  const safeEndpointPage = Math.min(endpointPage, totalEndpointPages)
  const pagedEndpoints = filteredEndpoints.slice(
    (safeEndpointPage - 1) * pageSize,
    safeEndpointPage * pageSize
  )

  return (
    <div className="space-y-6 w-full">
      {/* ── 1. Top KPI Summary Strip ── */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 sm:gap-4">
        <StatTile
          label="Items Scraped"
          value={itemsScraped.toLocaleString("en-US")}
          description={
            itemsPerMinute && itemsPerMinute > 0
              ? `${formatRate(itemsPerMinute)} harvest rate`
              : "Total records collected"
          }
          icon={Database}
          iconClassName="text-blue-500"
        />

        <StatTile
          label="Duration"
          value={liveDuration}
          description={
            isRunning
              ? "Live execution runtime"
              : finishReason
              ? `Finished: ${finishReason}`
              : "Total execution time"
          }
          icon={Clock}
          iconClassName="text-amber-500"
          valueClassName={isRunning ? "text-amber-600 dark:text-amber-400 font-mono" : "font-mono"}
        />

        <StatTile
          label="Requests"
          value={requestCount > 0 ? requestCount.toLocaleString("en-US") : "0"}
          description={bytesUploaded > 0 ? `${formatBytes(bytesUploaded)} uploaded` : "HTTP requests dispatched"}
          icon={ArrowDownToLine}
          iconClassName="text-indigo-500"
        />

        <StatTile
          label="Responses"
          value={responseCount > 0 ? responseCount.toLocaleString("en-US") : "0"}
          description={successRate ? `${successRate}% HTTP 200 responses` : "HTTP responses received"}
          icon={CheckCircle2}
          iconClassName="text-emerald-500"
        />

        <StatTile
          label="Bandwidth"
          value={bytesDownloaded > 0 ? formatBytes(bytesDownloaded) : "0 B"}
          description="Data volume transferred"
          icon={HardDrive}
          iconClassName="text-teal-500"
        />

        <StatTile
          label="QA Validation"
          value={<QaStatusBadge status={effectiveQaStatus as any} size="sm" />}
          description={
            isQaFailed
              ? "Validation checks failed"
              : isQaPassed
              ? "Dataset quality verified"
              : isQaRunning
              ? "Evaluating QA rules..."
              : "Not validated"
          }
          icon={ShieldCheck}
          iconClassName={isQaFailed ? "text-rose-500" : isQaPassed ? "text-emerald-500" : "text-purple-500"}
        />
      </div>

      {/* ── 2. Execution Lifecycle Stepper / Timeline ── */}
      <div className={cn(cardPanel, "p-4 sm:p-5 space-y-3.5")}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-border">
          <h3 className={sectionHeader}>
            <Activity className="size-4 shrink-0 text-muted-foreground" />
            <span>Execution Lifecycle</span>
          </h3>
          <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-muted-foreground">
            {run.containerId && (
              <div className="flex items-center gap-1 bg-muted/40 px-2 py-0.5 rounded border border-border/60">
                <span className="text-muted-foreground font-sans">Container:</span>
                <span className="text-foreground font-semibold">{truncateId(run.containerId, 10)}</span>
                <CopyButton value={run.containerId} size="icon-xs" />
              </div>
            )}
            {run.workerId && (
              <div className="flex items-center gap-1 bg-muted/40 px-2 py-0.5 rounded border border-border/60">
                <span className="text-muted-foreground font-sans">Worker:</span>
                <span className="text-foreground">{run.workerId}</span>
              </div>
            )}
            {run.exitCode !== null && (
              <div className="flex items-center gap-1 bg-muted/40 px-2 py-0.5 rounded border border-border/60">
                <span className="text-muted-foreground font-sans">Exit Code:</span>
                <span
                  className={cn(
                    "font-bold",
                    run.exitCode === 0
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-rose-600 dark:text-rose-400"
                  )}
                >
                  {run.exitCode}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Stepper Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          {steps.map((step, idx) => {
            const isDone = step.state === "completed"
            const isActive = step.state === "running"
            const isError = step.state === "failed"
            return (
              <div
                key={step.id}
                className={cn(
                  "p-3 rounded-md border text-xs transition-all relative flex flex-col justify-between gap-1.5",
                  isDone
                    ? "border-emerald-500/25 bg-emerald-500/5 text-emerald-950 dark:text-emerald-200"
                    : isActive
                    ? "border-amber-500/40 bg-amber-500/10 text-amber-950 dark:text-amber-200 ring-1 ring-amber-500/25 font-medium"
                    : isError
                    ? "border-rose-500/40 bg-rose-500/10 text-rose-950 dark:text-rose-200 font-medium"
                    : "border-border/50 bg-muted/10 text-muted-foreground"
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
                    <CheckCircle2 className="size-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  ) : isActive ? (
                    <RotateCw className="size-3.5 text-amber-600 dark:text-amber-400 shrink-0 animate-spin" />
                  ) : isError ? (
                    <XCircle className="size-3.5 text-rose-600 dark:text-rose-400 shrink-0" />
                  ) : (
                    <Clock className="size-3.5 text-muted-foreground/40 shrink-0" />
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


      {/* ── 4. Failure Diagnostics (Execution error) ── */}
      {isRunFailed && run.error && (
        <div className="p-4 rounded-md border border-destructive/40 bg-destructive/10 text-destructive space-y-1.5">
          <div className="flex items-center gap-2 font-semibold text-xs">
            <AlertTriangle className="size-4 shrink-0" />
            <span>Execution Failure Diagnostics</span>
            {run.exitCode !== null && (
              <span className="ml-auto font-mono text-[11px] opacity-90">
                Exit Code: {run.exitCode}
              </span>
            )}
          </div>
          <pre className="text-xs font-mono whitespace-pre-wrap break-all opacity-95 bg-background/50 p-2.5 rounded border border-destructive/20 mt-1">
            {run.error}
          </pre>
        </div>
      )}

      {/* ── 5. QA Failure Notice (Status & Why it failed) ── */}
      {isQaFailed && (
        <div className="p-4 rounded-md border border-rose-500/30 bg-rose-500/10 text-rose-950 dark:text-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 font-semibold text-xs text-rose-700 dark:text-rose-400">
              <AlertTriangle className="size-4 shrink-0" />
              <span>QA Validation Failed</span>
            </div>
            <p className="text-xs text-muted-foreground">
              {qaFailureReason || "One or more data quality validation rules failed on scraped items."}
            </p>
          </div>
          {onSelectTab && (
            <Button
              variant="outline"
              size="xs"
              onClick={() => onSelectTab("qa")}
              className="shrink-0 text-xs h-7 gap-1 border-rose-500/30 text-rose-700 dark:text-rose-300 hover:bg-rose-500/15 cursor-pointer"
            >
              <span>View Full QA Report</span>
              <ArrowRight className="size-3" />
            </Button>
          )}
        </div>
      )}

      {/* ── 6. Request & Endpoint Activity (Real-time URLs, endpoints, hits & status codes) ── */}
      <div className={cn(cardPanel, "p-5 space-y-4")}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-border">
          <div>
            <h3 className={sectionHeader}>
              <Radio className="size-4 shrink-0 text-primary" />
              <span>Request & Endpoint Activity</span>
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Live URLs, endpoints requested, frequency counts, and HTTP status codes
            </p>
          </div>
          <span className="text-xs font-mono text-muted-foreground shrink-0">
            {endpointHits.length} endpoint{endpointHits.length === 1 ? "" : "s"} · {responseCount} total hits
          </span>
        </div>

        {/* HTTP Status Breakdown Grid & Distribution Bar */}
        <div className="space-y-2">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="p-2.5 rounded-md bg-muted/20 border border-border/60 text-center">
              <span className="text-[10px] font-semibold uppercase text-emerald-600 dark:text-emerald-400 block">
                2xx Success
              </span>
              <span className="text-base font-bold font-mono text-foreground">
                {status200.toLocaleString("en-US")}
              </span>
              {totalStatusResponses > 0 && (
                <span className="text-[10px] font-mono text-muted-foreground block mt-0.5">
                  {((status200 / totalStatusResponses) * 100).toFixed(1)}%
                </span>
              )}
            </div>

            <div className="p-2.5 rounded-md bg-muted/20 border border-border/60 text-center">
              <span className="text-[10px] font-semibold uppercase text-blue-600 dark:text-blue-400 block">
                3xx Redirect
              </span>
              <span className="text-base font-bold font-mono text-foreground">
                {status3xx.toLocaleString("en-US")}
              </span>
              {totalStatusResponses > 0 && (
                <span className="text-[10px] font-mono text-muted-foreground block mt-0.5">
                  {((status3xx / totalStatusResponses) * 100).toFixed(1)}%
                </span>
              )}
            </div>

            <div className="p-2.5 rounded-md bg-muted/20 border border-border/60 text-center">
              <span className="text-[10px] font-semibold uppercase text-amber-600 dark:text-amber-400 block">
                4xx Client Error
              </span>
              <span className="text-base font-bold font-mono text-foreground">
                {status4xx.toLocaleString("en-US")}
              </span>
              {totalStatusResponses > 0 && (
                <span className="text-[10px] font-mono text-muted-foreground block mt-0.5">
                  {((status4xx / totalStatusResponses) * 100).toFixed(1)}%
                </span>
              )}
            </div>

            <div className="p-2.5 rounded-md bg-muted/20 border border-border/60 text-center">
              <span className="text-[10px] font-semibold uppercase text-rose-600 dark:text-rose-400 block">
                5xx Server Error
              </span>
              <span className="text-base font-bold font-mono text-foreground">
                {status5xx.toLocaleString("en-US")}
              </span>
              {totalStatusResponses > 0 && (
                <span className="text-[10px] font-mono text-muted-foreground block mt-0.5">
                  {((status5xx / totalStatusResponses) * 100).toFixed(1)}%
                </span>
              )}
            </div>
          </div>

          {totalStatusResponses > 0 && (
            <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden flex">
              {status200 > 0 && (
                <div
                  style={{ width: `${(status200 / totalStatusResponses) * 100}%` }}
                  className="bg-emerald-500 h-full transition-all"
                  title={`2xx: ${status200}`}
                />
              )}
              {status3xx > 0 && (
                <div
                  style={{ width: `${(status3xx / totalStatusResponses) * 100}%` }}
                  className="bg-blue-500 h-full transition-all"
                  title={`3xx: ${status3xx}`}
                />
              )}
              {status4xx > 0 && (
                <div
                  style={{ width: `${(status4xx / totalStatusResponses) * 100}%` }}
                  className="bg-amber-500 h-full transition-all"
                  title={`4xx: ${status4xx}`}
                />
              )}
              {status5xx > 0 && (
                <div
                  style={{ width: `${(status5xx / totalStatusResponses) * 100}%` }}
                  className="bg-rose-500 h-full transition-all"
                  title={`5xx: ${status5xx}`}
                />
              )}
            </div>
          )}
        </div>

        {/* Search & Filter Toolbar */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 pt-1">
          <div className="relative flex-1 max-w-sm sm:max-w-md">
            <Search className="absolute left-3 top-2.5 size-3.5 text-muted-foreground pointer-events-none" />
            <Input
              type="search"
              placeholder="Filter endpoints by URL or path..."
              value={endpointSearch}
              onChange={(e) => {
                setEndpointSearch(e.target.value)
                setEndpointPage(1)
              }}
              className="pl-9 pr-8 text-xs h-9 font-mono bg-background border-border placeholder:font-sans placeholder:text-[11px] placeholder:text-muted-foreground"
            />
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Select
              value={statusFilter}
              onValueChange={(val) => {
                setStatusFilter(val || "ALL")
                setEndpointPage(1)
              }}
            >
              <SelectTrigger className="text-xs h-9 w-[150px] shrink-0">
                <Filter className="size-3.5 text-muted-foreground shrink-0" />
                <SelectValue placeholder="All Statuses" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL" className="text-xs">All Responses</SelectItem>
                <SelectItem value="2xx" className="text-xs">2xx Success</SelectItem>
                <SelectItem value="3xx" className="text-xs">3xx Redirects</SelectItem>
                <SelectItem value="4xx" className="text-xs">4xx Errors</SelectItem>
                <SelectItem value="5xx" className="text-xs">5xx Server Errors</SelectItem>
              </SelectContent>
            </Select>

            {(Boolean(endpointSearch.trim()) || statusFilter !== "ALL") && (
              <Button
                variant="ghost"
                size="xs"
                onClick={() => {
                  setEndpointSearch("")
                  setStatusFilter("ALL")
                  setEndpointPage(1)
                }}
                className="h-9 px-2 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
              >
                Reset
              </Button>
            )}
          </div>
        </div>

        {/* Endpoints Table */}
        {filteredEndpoints.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-10 text-center text-muted-foreground rounded-md border border-dashed border-border p-6 bg-muted/5">
            <Radio className="size-6 text-muted-foreground/40 mb-2" />
            <p className="text-xs font-medium text-foreground">No matching request endpoints</p>
            <p className="text-[11px] text-muted-foreground mt-0.5 max-w-sm">
              {endpointHits.length === 0
                ? isRunning
                  ? "HTTP requests will appear here in real-time as the crawler discovers pages."
                  : "No crawled requests were logged during this execution."
                : "No endpoints matched the active search or status filter."}
            </p>
          </div>
        ) : (
          <div className={`${tableShell} w-full overflow-x-auto`}>
            <table className="w-full text-xs text-left">
              <thead className="bg-muted/40 text-muted-foreground font-semibold border-b border-border">
                <tr>
                  <th className="px-4 py-2.5 w-20">Method</th>
                  <th className="px-4 py-2.5">Endpoint & URL</th>
                  <th className="px-4 py-2.5 text-center w-24">Hits</th>
                  <th className="px-4 py-2.5 text-center">Status Codes</th>
                  <th className="px-4 py-2.5 w-32">Last Hit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {pagedEndpoints.map((item) => (
                  <tr key={`${item.method}-${item.url}`} className="hover:bg-muted/20 transition-colors">
                    <td className="px-4 py-2.5">
                      <Badge
                        variant={item.method === "POST" ? "info" : "outline"}
                        className="font-mono text-[10px] px-1.5 py-0 uppercase"
                      >
                        {item.method}
                      </Badge>
                    </td>

                    <td className="px-4 py-2.5">
                      <div className="flex flex-col gap-0.5 max-w-md">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono font-medium text-foreground truncate" title={item.endpoint}>
                            {item.endpoint}
                          </span>
                          <CopyButton value={item.url} size="icon-xs" label="URL copied" />
                        </div>
                        {item.host && (
                          <span className="text-[11px] text-muted-foreground font-mono truncate" title={item.url}>
                            {item.host}
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="px-4 py-2.5 text-center font-mono font-bold text-foreground">
                      {item.hits}
                    </td>

                    <td className="px-4 py-2.5 text-center">
                      <div className="flex items-center justify-center gap-1.5 flex-wrap">
                        {Object.entries(item.statusCodes).map(([code, count]) => {
                          const c = parseInt(code, 10)
                          const variant =
                            c >= 200 && c < 300
                              ? "success"
                              : c >= 300 && c < 400
                              ? "info"
                              : c >= 400 && c < 500
                              ? "warning"
                              : "destructive"
                          return (
                            <Badge
                              key={code}
                              variant={variant as any}
                              className="text-[10px] font-mono px-1.5 py-0 select-none"
                            >
                              {code}
                              {count > 1 ? ` (×${count})` : ""}
                            </Badge>
                          )
                        })}
                      </div>
                    </td>

                    <td className="px-4 py-2.5 text-muted-foreground">
                      <RelativeTime date={item.lastSeenAt} fallback="—" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {filteredEndpoints.length > pageSize && (
          <div className="flex items-center justify-between text-xs text-muted-foreground pt-1">
            <span>
              Showing {(safeEndpointPage - 1) * pageSize + 1}-
              {Math.min(safeEndpointPage * pageSize, filteredEndpoints.length)} of {filteredEndpoints.length}
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                variant="outline"
                size="icon-xs"
                onClick={() => setEndpointPage((p) => Math.max(1, p - 1))}
                disabled={safeEndpointPage <= 1}
                className="cursor-pointer"
              >
                <ChevronLeft className="size-3.5" />
              </Button>
              <span className="font-semibold text-foreground px-1 tabular-nums">
                {safeEndpointPage} / {totalEndpointPages}
              </span>
              <Button
                variant="outline"
                size="icon-xs"
                onClick={() => setEndpointPage((p) => Math.min(totalEndpointPages, p + 1))}
                disabled={safeEndpointPage >= totalEndpointPages}
                className="cursor-pointer"
              >
                <ChevronRight className="size-3.5" />
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* ── 7. Telemetry & Environment Details Grid ── */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Network & Engine Telemetry */}
        <div className={cn(cardPanel, "p-5 space-y-3")}>
          <div className="pb-2 border-b border-border">
            <h3 className={sectionHeader}>
              <Server className="size-4 text-primary shrink-0" />
              <span>Crawl & Engine Telemetry</span>
            </h3>
          </div>

          <div className="space-y-2 font-mono text-xs">
            <div className="flex items-center justify-between p-2 rounded bg-muted/30 border border-border/60">
              <span className="text-muted-foreground font-sans">Bandwidth Downloaded</span>
              <span className="font-semibold text-foreground">{formatBytes(bytesDownloaded)}</span>
            </div>
            <div className="flex items-center justify-between p-2 rounded bg-muted/30 border border-border/60">
              <span className="text-muted-foreground font-sans">Bandwidth Uploaded</span>
              <span className="font-semibold text-foreground">{formatBytes(bytesUploaded)}</span>
            </div>
            <div className="flex items-center justify-between p-2 rounded bg-muted/30 border border-border/60">
              <span className="text-muted-foreground font-sans">Duplicate Requests Filtered</span>
              <span className="font-semibold text-foreground">{dupeCount}</span>
            </div>
            <div className="flex items-center justify-between p-2 rounded bg-muted/30 border border-border/60">
              <span className="text-muted-foreground font-sans">Retried Requests</span>
              <span className="font-semibold text-foreground">{retryCount}</span>
            </div>
            <div className="flex items-center justify-between p-2 rounded bg-muted/30 border border-border/60">
              <span className="text-muted-foreground font-sans">Max Request Depth</span>
              <span className="font-semibold text-foreground">
                {s["request_depth_max"] !== undefined ? String(s["request_depth_max"]) : "—"}
              </span>
            </div>
            {robotsReq > 0 && (
              <div className="flex items-center justify-between p-2 rounded bg-muted/30 border border-border/60">
                <span className="text-muted-foreground font-sans">Robots.txt Requests</span>
                <span className="font-semibold text-foreground">{robotsReq}</span>
              </div>
            )}
          </div>
        </div>

        {/* Storage & Environment Target */}
        <div className={cn(cardPanel, "p-5 space-y-3")}>
          <div className="pb-2 border-b border-border">
            <h3 className={sectionHeader}>
              <HardDrive className="size-4 text-primary shrink-0" />
              <span>Storage & Environment</span>
            </h3>
          </div>

          <div className="space-y-2 font-mono text-xs">
            <div className="flex items-center justify-between p-2 rounded bg-muted/30 border border-border/60">
              <span className="text-muted-foreground font-sans">Storage Target</span>
              <div className="flex items-center gap-1.5">
                <span className="font-semibold text-foreground">{storageName}</span>
                <span className="text-muted-foreground uppercase text-[10px]">({storageType})</span>
              </div>
            </div>

            <div className="flex items-center justify-between p-2 rounded bg-muted/30 border border-border/60">
              <span className="text-muted-foreground font-sans">Output Format</span>
              <span className="font-semibold text-foreground uppercase">{outputFormat}</span>
            </div>

            <div className="flex items-center justify-between p-2 rounded bg-muted/30 border border-border/60">
              <span className="text-muted-foreground font-sans">Docker Image</span>
              <span className="truncate max-w-[200px] text-foreground font-medium text-[11px]" title={run.deploymentImage}>
                {run.deploymentImage || "N/A"}
              </span>
            </div>

            <div className="flex items-center justify-between p-2 rounded bg-muted/30 border border-border/60">
              <span className="text-muted-foreground font-sans">Compute Limits</span>
              <span className="text-foreground">
                CPU: {run.resourceLimits?.cpu ? `${run.resourceLimits.cpu}c` : "default"} · RAM: {run.resourceLimits?.memory || "default"}
              </span>
            </div>

            {run.containerId && (
              <div className="flex items-center justify-between p-2 rounded bg-muted/30 border border-border/60">
                <span className="text-muted-foreground font-sans">Container ID</span>
                <div className="flex items-center gap-1">
                  <span className="text-foreground">{truncateId(run.containerId, 12)}</span>
                  <CopyButton value={run.containerId} size="icon-xs" />
                </div>
              </div>
            )}

            {run.proxyConfig?.enabled && (
              <div className="flex items-center justify-between p-2 rounded bg-muted/30 border border-border/60">
                <span className="text-muted-foreground font-sans">Proxy</span>
                <span className="text-foreground text-[11px] truncate max-w-[150px]">
                  {run.proxyConfig.url ? maskProxyUrl(run.proxyConfig.url) : "Enabled"}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ── 8. Collapsible Raw Scrapy Counters ── */}
      {hasStats && (
        <div className={cn(cardPanel, "p-4 space-y-3")}>
          <button
            type="button"
            onClick={() => setShowRawStats(!showRawStats)}
            className="w-full flex items-center justify-between text-xs text-muted-foreground hover:text-foreground cursor-pointer transition-colors"
          >
            <div className="flex items-center gap-2 font-medium">
              <ChevronDown className={cn("size-4 transition-transform duration-200", showRawStats && "rotate-180")} />
              <span>Raw Scrapy Internal Counters ({Object.keys(s).length} metrics)</span>
            </div>
            <span className="text-[11px] text-muted-foreground hover:text-foreground">
              {showRawStats ? "Hide" : "Show JSON"}
            </span>
          </button>
          {showRawStats && (
            <div className="pt-2 border-t border-border">
              <JsonViewer data={s} defaultExpanded={true} initialExpandDepth={2} maxHeight="max-h-[400px]" />
            </div>
          )}
        </div>
      )}
    </div>
  )
}
