"use client"

import { useState, useRef, useMemo, useCallback } from "react"
import {
  Terminal,
  Search,
  Download,
  RefreshCw,
  ArrowDownUp,
  Copy,
  Check,
  X,
  Database,
  AlertCircle,
  AlertTriangle,
  Info,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { formatTime } from "@/lib/utils"
import { toast } from "sonner"
import type { CrawlLog } from "../types"

export interface RunLogsToolbarProps {
  logs: CrawlLog[]
  runId?: string
  search: string
  onSearchChange: (s: string) => void
  levelFilter: "all" | "error" | "warning" | "info"
  onLevelFilterChange: (l: "all" | "error" | "warning" | "info") => void
  sortOrder: "desc" | "asc"
  onToggleSortOrder: () => void
  displayLimit: number
  onDisplayLimitChange: (limit: number) => void
  onRefresh?: () => void
}

export function RunLogsToolbar({
  logs,
  runId,
  search,
  onSearchChange,
  levelFilter,
  onLevelFilterChange,
  sortOrder,
  onToggleSortOrder,
  displayLimit,
  onDisplayLimitChange,
  onRefresh,
}: RunLogsToolbarProps) {
  const [copied, setCopied] = useState(false)

  // Log level counters
  const counts = useMemo(() => {
    let errors = 0
    let warnings = 0
    let info = 0
    for (const l of logs) {
      const msg = l.message.toLowerCase()
      if (l.stream === "stderr" || msg.includes("error") || msg.includes("critical") || msg.includes("traceback")) {
        errors++
      } else if (msg.includes("warning")) {
        warnings++
      } else {
        info++
      }
    }
    return { all: logs.length, errors, warnings, info }
  }, [logs])

  // Filter logs for copy/download based on level and search
  const filteredForExport = useMemo(() => {
    let list = logs
    if (levelFilter === "error") {
      list = list.filter((l) => l.stream === "stderr" || /error|critical|traceback/i.test(l.message))
    } else if (levelFilter === "warning") {
      list = list.filter((l) => /warning/i.test(l.message))
    } else if (levelFilter === "info") {
      list = list.filter((l) => l.stream !== "stderr" && !/error|critical|traceback|warning/i.test(l.message))
    }
    if (!search.trim()) return list
    const q = search.toLowerCase()
    return list.filter((l) => l.message.toLowerCase().includes(q))
  }, [logs, levelFilter, search])

  const handleCopyLogs = async () => {
    if (filteredForExport.length === 0) {
      toast.error("No logs to copy")
      return
    }
    try {
      const chronological = sortOrder === "desc" ? [...filteredForExport].reverse() : filteredForExport
      const text = chronological.map((l) => `[${l.timestamp}] [${l.stream}] ${l.message}`).join("\n")
      await navigator.clipboard.writeText(text)
      setCopied(true)
      toast.success(`Copied ${filteredForExport.length} log lines`)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      toast.error("Failed to copy logs to clipboard")
    }
  }

  const handleDownloadLogs = () => {
    if (logs.length === 0) {
      toast.error("No logs to download")
      return
    }
    const text = logs.map((l) => `[${l.timestamp}] [${l.stream}] ${l.message}`).join("\n")
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = `run-${runId || "logs"}.log`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
    toast.success("Logs downloaded")
  }

  return (
    <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
      {/* Search Input */}
      <div className="relative w-32 sm:w-44">
        <Search className="absolute left-2 top-2 size-3 text-muted-foreground" />
        <Input
          placeholder="Search logs..."
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          className="pl-6.5 pr-6 h-7 text-xs bg-background border-border text-foreground placeholder:font-sans placeholder:text-[11px] placeholder:text-muted-foreground"
        />
        {search && (
          <button
            type="button"
            onClick={() => onSearchChange("")}
            className="absolute right-1.5 top-1.5 text-muted-foreground hover:text-foreground p-0.5 rounded cursor-pointer"
          >
            <X className="size-3" />
          </button>
        )}
      </div>

      {/* Level Filter Buttons */}
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => onLevelFilterChange("all")}
          className={`px-2 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer ${
            levelFilter === "all"
              ? "bg-foreground text-background"
              : "bg-muted hover:bg-muted/80 text-muted-foreground hover:text-foreground"
          }`}
          title="Show all logs"
        >
          All ({counts.all.toLocaleString()})
        </button>

        <button
          type="button"
          onClick={() => onLevelFilterChange("error")}
          className={`px-2 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer flex items-center gap-1 ${
            levelFilter === "error"
              ? "bg-rose-600 text-white"
              : counts.errors > 0
                ? "bg-rose-500/15 text-rose-600 dark:text-rose-400 hover:bg-rose-500/25"
                : "bg-muted hover:bg-muted/80 text-muted-foreground hover:text-foreground"
          }`}
          title="Filter errors"
        >
          <AlertCircle className="size-3 shrink-0" />
          <span>Errors ({counts.errors.toLocaleString()})</span>
        </button>

        <button
          type="button"
          onClick={() => onLevelFilterChange("warning")}
          className={`px-2 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer flex items-center gap-1 ${
            levelFilter === "warning"
              ? "bg-amber-600 text-white"
              : counts.warnings > 0
                ? "bg-amber-500/15 text-amber-600 dark:text-amber-400 hover:bg-amber-500/25"
                : "bg-muted hover:bg-muted/80 text-muted-foreground hover:text-foreground"
          }`}
          title="Filter warnings"
        >
          <AlertTriangle className="size-3 shrink-0" />
          <span>Warn ({counts.warnings.toLocaleString()})</span>
        </button>

        <button
          type="button"
          onClick={() => onLevelFilterChange("info")}
          className={`px-2 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer hidden md:flex items-center gap-1 ${
            levelFilter === "info"
              ? "bg-foreground text-background"
              : "bg-muted hover:bg-muted/80 text-muted-foreground hover:text-foreground"
          }`}
          title="Filter info"
        >
          <Info className="size-3 shrink-0" />
          <span>Info ({counts.info.toLocaleString()})</span>
        </button>
      </div>

      {/* Sort Order Toggle */}
      <Button
        variant="outline"
        size="xs"
        onClick={onToggleSortOrder}
        className="h-7 text-xs text-muted-foreground hover:text-foreground gap-1.5 cursor-pointer font-medium"
        title={sortOrder === "desc" ? "Switch to Oldest on Top (Chronological)" : "Switch to Newest on Top"}
      >
        <ArrowDownUp className="size-3 text-primary" />
        <span className="hidden lg:inline">
          {sortOrder === "desc" ? "Newest First" : "Oldest First"}
        </span>
      </Button>

      {/* Display Limit Dropdown - replace Show all with All */}
      <Select
        value={displayLimit === Infinity ? "all" : String(displayLimit)}
        onValueChange={(val: any) => {
          if (!val) return
          if (val === "all") {
            onDisplayLimitChange(Infinity)
          } else {
            onDisplayLimitChange(parseInt(val, 10))
          }
        }}
      >
        <SelectTrigger size="sm" className="h-7 text-xs font-mono px-2 gap-1 w-[76px]">
          <SelectValue placeholder="Limit" />
        </SelectTrigger>
        <SelectContent className="font-mono text-xs">
          <SelectItem value="250">250</SelectItem>
          <SelectItem value="500">500</SelectItem>
          <SelectItem value="1000">1,000</SelectItem>
          <SelectItem value="2500">2,500</SelectItem>
          <SelectItem value="all">All</SelectItem>
        </SelectContent>
      </Select>

      {/* Copy Button - identical outline styling */}
      <Button
        variant="outline"
        size="xs"
        onClick={handleCopyLogs}
        className="h-7 px-2.5 text-xs text-muted-foreground hover:text-foreground gap-1.5 cursor-pointer font-medium"
        title="Copy visible logs to clipboard"
      >
        {copied ? <Check className="size-3 text-emerald-500" /> : <Copy className="size-3" />}
        <span>{copied ? "Copied" : "Copy"}</span>
      </Button>

      {/* Download Button - identical outline styling */}
      <Button
        variant="outline"
        size="xs"
        onClick={handleDownloadLogs}
        className="h-7 px-2.5 text-xs text-muted-foreground hover:text-foreground gap-1.5 cursor-pointer font-medium"
        title="Download full crawler logs"
      >
        <Download className="size-3" />
        <span>Download</span>
      </Button>

      {/* Refresh Button - identical outline styling */}
      {onRefresh && (
        <Button
          variant="outline"
          size="xs"
          onClick={onRefresh}
          className="h-7 px-2.5 text-xs text-muted-foreground hover:text-foreground gap-1.5 cursor-pointer font-medium"
          title="Refresh logs"
        >
          <RefreshCw className="size-3" />
          <span>Refresh</span>
        </Button>
      )}
    </div>
  )
}

interface RunLogsProps {
  logs: CrawlLog[]
  runId?: string
  isLive?: boolean
  search?: string
  levelFilter?: "all" | "error" | "warning" | "info"
  sortOrder?: "desc" | "asc"
  displayLimit?: number
  onDisplayLimitChange?: (limit: number) => void
  onResetFilters?: () => void
  onRefresh?: () => void
  purged?: boolean
  hideToolbar?: boolean
}

const DEFAULT_LIMIT = 500
const STEP_SIZE = 500

export function RunLogs({
  logs,
  runId,
  search: externalSearch,
  levelFilter: externalLevelFilter,
  sortOrder: externalSortOrder,
  displayLimit: externalDisplayLimit,
  onDisplayLimitChange: externalOnDisplayLimitChange,
  onResetFilters: externalOnResetFilters,
  onRefresh,
  purged = false,
  hideToolbar = false,
}: RunLogsProps) {
  const [internalSearch, setInternalSearch] = useState("")
  const [internalLevelFilter, setInternalLevelFilter] = useState<"all" | "error" | "warning" | "info">("all")
  const [internalSortOrder, setInternalSortOrder] = useState<"desc" | "asc">("desc")
  const [internalDisplayLimit, setInternalDisplayLimit] = useState<number>(DEFAULT_LIMIT)

  const search = externalSearch !== undefined ? externalSearch : internalSearch
  const levelFilter = externalLevelFilter !== undefined ? externalLevelFilter : internalLevelFilter
  const sortOrder = externalSortOrder !== undefined ? externalSortOrder : internalSortOrder
  const displayLimit = externalDisplayLimit !== undefined ? externalDisplayLimit : internalDisplayLimit

  const setDisplayLimit = (val: number) => {
    if (externalOnDisplayLimitChange) {
      externalOnDisplayLimitChange(val)
    } else {
      setInternalDisplayLimit(val)
    }
  }

  const scrollContainerRef = useRef<HTMLDivElement>(null)

  // 1. Filter logs based on level and search
  const filteredLogs = useMemo(() => {
    let list = logs

    if (levelFilter === "error") {
      list = list.filter((l) => l.stream === "stderr" || /error|critical|traceback/i.test(l.message))
    } else if (levelFilter === "warning") {
      list = list.filter((l) => /warning/i.test(l.message))
    } else if (levelFilter === "info") {
      list = list.filter((l) => l.stream !== "stderr" && !/error|critical|traceback|warning/i.test(l.message))
    }

    if (!search.trim()) return list
    const q = search.toLowerCase()
    return list.filter((l) => l.message.toLowerCase().includes(q))
  }, [logs, levelFilter, search])

  // 2. Sort logs according to sortOrder (desc = newest first at top, asc = oldest first)
  const sortedLogs = useMemo(() => {
    if (sortOrder === "desc") {
      return [...filteredLogs].reverse()
    }
    return filteredLogs
  }, [filteredLogs, sortOrder])

  // 3. Slice according to displayLimit for memory efficiency
  const visibleLogs = useMemo(() => {
    if (displayLimit >= sortedLogs.length) {
      return sortedLogs
    }
    return sortedLogs.slice(0, displayLimit)
  }, [sortedLogs, displayLimit])

  // Infinite scroll past max size
  const handleScroll = useCallback(() => {
    const el = scrollContainerRef.current
    if (!el) return

    if (displayLimit < sortedLogs.length) {
      const scrollBottom = el.scrollHeight - el.scrollTop - el.clientHeight
      if (scrollBottom < 150) {
        setDisplayLimit(Math.min(displayLimit + STEP_SIZE, sortedLogs.length))
      }
    }
  }, [displayLimit, sortedLogs.length])

  const handleLoadMore = () => {
    setDisplayLimit(Math.min(displayLimit + STEP_SIZE, sortedLogs.length))
  }

  const handleShowAll = () => {
    setDisplayLimit(sortedLogs.length)
  }

  const getLineStyle = (message: string) => {
    if (message.includes("ERROR") || message.includes("CRITICAL") || message.includes("Traceback")) {
      return "text-rose-600 dark:text-rose-400 font-semibold bg-rose-500/10 px-1 py-0.5 rounded"
    }
    if (message.includes("WARNING")) {
      return "text-amber-600 dark:text-amber-400 font-medium"
    }
    if (message.includes("Dumping Scrapy stats")) {
      return "text-emerald-600 dark:text-emerald-400 font-bold"
    }
    if (message.includes("Scraped from") || message.includes("Scraped item") || message.includes("item_scraped_count")) {
      return "text-blue-600 dark:text-blue-400 font-semibold"
    }
    return "text-foreground/90"
  }

  const hasMore = displayLimit < sortedLogs.length

  return (
    <div className="border border-border bg-card text-foreground overflow-hidden rounded-md shadow-xs font-mono text-xs flex flex-col transition-all duration-200 h-full flex-1 min-h-0 w-full">
      {purged && (
        <div className="flex items-center gap-2 px-4 py-2.5 bg-amber-500/5 border-b border-amber-500/20 text-amber-600 dark:text-amber-400 text-xs shrink-0">
          <Database className="size-3.5 shrink-0" />
          <span>Logs have been automatically deleted based on the data retention policy.</span>
        </div>
      )}

      {/* Internal Toolbar if not hoisted to tabs level */}
      {!hideToolbar && (
        <div className="p-3 bg-muted/40 border-b border-border shrink-0">
          <RunLogsToolbar
            logs={logs}
            runId={runId}
            search={internalSearch}
            onSearchChange={setInternalSearch}
            levelFilter={internalLevelFilter}
            onLevelFilterChange={setInternalLevelFilter}
            sortOrder={internalSortOrder}
            onToggleSortOrder={() => setInternalSortOrder((o) => (o === "desc" ? "asc" : "desc"))}
            displayLimit={internalDisplayLimit}
            onDisplayLimitChange={setInternalDisplayLimit}
            onRefresh={onRefresh}
          />
        </div>
      )}

      {/* Terminal Content: Full height flex-1, only this container scrolls */}
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="flex-1 min-h-0 p-3 sm:p-4 overflow-y-auto overflow-x-auto space-y-0.5 select-text font-mono leading-relaxed bg-muted/20 dark:bg-card/40"
      >
        {visibleLogs.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-muted-foreground text-xs py-12 gap-2">
            <Terminal className="size-6 text-muted-foreground/60" />
            <span>
              {search
                ? "No log lines matching search"
                : levelFilter !== "all"
                  ? `No ${levelFilter} logs found`
                  : "No logs available yet. Waiting for crawler output..."}
            </span>
            {(search || levelFilter !== "all") && (
              <Button
                variant="ghost"
                size="xs"
                onClick={() => {
                  if (externalOnResetFilters) {
                    externalOnResetFilters()
                  } else {
                    setInternalSearch("")
                    setInternalLevelFilter("all")
                  }
                }}
                className="text-primary text-xs cursor-pointer"
              >
                Reset filters
              </Button>
            )}
          </div>
        ) : (
          <>
            {visibleLogs.map((log) => {
              const isStderr = log.stream === "stderr"
              return (
                <div
                  key={log.id}
                  className="flex items-start gap-2 sm:gap-3 hover:bg-muted/60 py-0.5 px-1 rounded transition-colors"
                >
                  <span className="text-muted-foreground select-none shrink-0 text-[11px] font-mono">
                    {formatTime(log.timestamp)}
                  </span>
                  <span
                    className={`select-none shrink-0 text-[10px] uppercase font-bold px-1 py-0.2 rounded border ${
                      isStderr
                        ? "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30"
                        : "bg-muted text-muted-foreground border-border/40"
                    }`}
                  >
                    {log.stream}
                  </span>
                  <span className={`whitespace-pre-wrap break-all ${getLineStyle(log.message)}`}>
                    {log.message}
                  </span>
                </div>
              )
            })}

            {/* Load More Banner when limit is reached */}
            {hasMore && (
              <div className="pt-3 pb-1 flex items-center justify-between gap-3 border-t border-border/40 text-xs text-muted-foreground">
                <span>
                  Showing {visibleLogs.length} of {sortedLogs.length} lines (memory saver active)
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="xs"
                    onClick={handleLoadMore}
                    className="h-6 text-xs gap-1 cursor-pointer"
                  >
                    <span>Load +{STEP_SIZE} More</span>
                  </Button>
                  <Button
                    variant="ghost"
                    size="xs"
                    onClick={handleShowAll}
                    className="h-6 text-xs text-primary hover:underline cursor-pointer"
                  >
                    <span>All</span>
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
