"use client"

import { useState, useRef, useEffect, useMemo, useCallback } from "react"
import {
  Terminal,
  Search,
  Download,
  RefreshCw,
  ArrowDownUp,
  ArrowUp,
  ArrowDown,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Switch } from "@/components/ui/switch"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { formatTime } from "@/lib/utils"
import { toast } from "sonner"
import { Database } from "lucide-react"
import type { CrawlLog } from "../types"

interface RunLogsProps {
  logs: CrawlLog[]
  runId?: string
  isLive?: boolean
  onRefresh?: () => void
  purged?: boolean
}

const DEFAULT_LIMIT = 500
const STEP_SIZE = 500

export function RunLogs({ logs, runId, isLive = false, onRefresh, purged = false }: RunLogsProps) {
  const [search, setSearch] = useState("")
  const [sortOrder, setSortOrder] = useState<"desc" | "asc">("desc") // "desc" = newest on top (default)
  const [displayLimit, setDisplayLimit] = useState<number>(DEFAULT_LIMIT)
  const [autoScroll, setAutoScroll] = useState(true)

  const scrollContainerRef = useRef<HTMLDivElement>(null)
  const isAutoScrollingRef = useRef(false)

  // 1. Filter logs based on search
  const filteredLogs = useMemo(() => {
    if (!search.trim()) return logs
    const q = search.toLowerCase()
    return logs.filter((l) => l.message.toLowerCase().includes(q))
  }, [logs, search])

  // 2. Sort logs according to sortOrder (desc = newest first at top, asc = oldest first)
  const sortedLogs = useMemo(() => {
    if (sortOrder === "desc") {
      // Newest first (reverse chronological)
      return [...filteredLogs].reverse()
    }
    // Oldest first (chronological)
    return filteredLogs
  }, [filteredLogs, sortOrder])

  // 3. Slice according to displayLimit for memory efficiency
  const visibleLogs = useMemo(() => {
    if (displayLimit >= sortedLogs.length) {
      return sortedLogs
    }
    return sortedLogs.slice(0, displayLimit)
  }, [sortedLogs, displayLimit])

  // Auto-scroll / stick to top or bottom when new logs arrive if enabled
  useEffect(() => {
    if (!autoScroll || !scrollContainerRef.current) return

    isAutoScrollingRef.current = true
    if (sortOrder === "desc") {
      // Newest logs are at the top, so keep scroll at top
      scrollContainerRef.current.scrollTop = 0
    } else {
      // Oldest logs are at the top, newest at bottom, so scroll to bottom
      scrollContainerRef.current.scrollTop = scrollContainerRef.current.scrollHeight
    }

    const timer = setTimeout(() => {
      isAutoScrollingRef.current = false
    }, 100)
    return () => clearTimeout(timer)
  }, [logs.length, autoScroll, sortOrder])

  // Infinite scroll past max size: when user scrolls near the end, load +500 more logs automatically
  const handleScroll = useCallback(() => {
    if (isAutoScrollingRef.current) return
    const el = scrollContainerRef.current
    if (!el) return

    if (displayLimit < sortedLogs.length) {
      const scrollBottom = el.scrollHeight - el.scrollTop - el.clientHeight
      if (scrollBottom < 150) {
        setDisplayLimit((prev) => Math.min(prev + STEP_SIZE, sortedLogs.length))
      }
    }
  }, [displayLimit, sortedLogs.length])

  const handleDownloadLogs = () => {
    if (logs.length === 0) {
      toast.error("No logs to download")
      return
    }
    // Export in chronological order for standard log file reading
    const chronologicalLogs = sortOrder === "desc" ? [...logs] : logs
    const text = chronologicalLogs.map((l) => `[${l.timestamp}] [${l.stream}] ${l.message}`).join("\n")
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

  const toggleSortOrder = () => {
    setSortOrder((prev) => (prev === "desc" ? "asc" : "desc"))
  }

  const handleLoadMore = () => {
    setDisplayLimit((prev) => Math.min(prev + STEP_SIZE, sortedLogs.length))
  }

  const handleShowAll = () => {
    setDisplayLimit(sortedLogs.length)
  }

  const getLineStyle = (message: string) => {
    if (message.includes("ERROR") || message.includes("CRITICAL") || message.includes("Traceback")) {
      return "text-rose-600 dark:text-rose-400 font-semibold bg-rose-500/10 px-1 rounded"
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
    return "text-foreground"
  }

  const hasMore = displayLimit < sortedLogs.length

  return (
    <div className="border border-border bg-card text-foreground overflow-hidden rounded-sm shadow-xs font-mono text-xs flex flex-col transition-all duration-200 min-h-[500px] h-[calc(100vh-16rem)] max-h-[85vh] w-full">
      {purged && (
        <div className="flex items-center gap-2 px-4 py-3 bg-amber-500/5 border-b border-amber-500/20 text-amber-600 dark:text-amber-400 text-xs shrink-0">
          <Database className="size-3.5 shrink-0" />
          <span>Logs have been automatically deleted based on the data retention policy.</span>
        </div>
      )}
      {/* Terminal Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 bg-muted/40 border-b border-border shrink-0">
        <div className="flex items-center gap-2.5 text-muted-foreground flex-wrap">
          <Terminal className="size-3.5 text-primary" />
          <span className="text-xs font-semibold text-foreground">
            Crawler Execution Logs
          </span>
          {isLive && (
            <Badge variant="success" className="text-xs px-1.5 py-0">
              Live Streaming
            </Badge>
          )}
          <span className="text-xs text-muted-foreground font-mono">
            ({logs.length} total)
          </span>
          <Badge
            variant="outline"
            className="text-xs font-mono gap-1 px-1.5 py-0 hidden sm:flex"
          >
            {sortOrder === "desc" ? (
              <>
                <ArrowDown className="size-2.5 text-primary" />
                <span>Newest on Top</span>
              </>
            ) : (
              <>
                <ArrowUp className="size-2.5 text-primary" />
                <span>Oldest on Top</span>
              </>
            )}
          </Badge>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {/* Search Input */}
          <div className="relative w-36 sm:w-48">
            <Search className="absolute left-2 top-2 size-3 text-muted-foreground" />
            <Input
              placeholder="Search logs..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-6.5 h-7 text-xs bg-background border-border text-foreground placeholder:text-muted-foreground"
            />
          </div>

          {/* Sort Order Toggle */}
          <Button
            variant="outline"
            size="xs"
            onClick={toggleSortOrder}
            className="h-7 text-xs text-muted-foreground hover:text-foreground gap-1.5 cursor-pointer font-medium"
            title={sortOrder === "desc" ? "Switch to Oldest on Top (Chronological)" : "Switch to Newest on Top"}
          >
            <ArrowDownUp className="size-3 text-primary" />
            <span className="hidden sm:inline">
              {sortOrder === "desc" ? "Newest First" : "Oldest First"}
            </span>
          </Button>

          {/* Display Limit Dropdown */}
          <Select
            value={displayLimit === Infinity ? "all" : String(displayLimit)}
            onValueChange={(val: any) => {
              if (!val) return
              if (val === "all") {
                setDisplayLimit(Infinity)
              } else {
                setDisplayLimit(parseInt(val, 10))
              }
            }}
          >
            <SelectTrigger size="sm" className="h-7 text-xs font-mono px-2 gap-1 w-[96px]">
              <SelectValue placeholder="Limit" />
            </SelectTrigger>
            <SelectContent className="font-mono text-xs">
              <SelectItem value="250">250 logs</SelectItem>
              <SelectItem value="500">500 logs</SelectItem>
              <SelectItem value="1000">1,000 logs</SelectItem>
              <SelectItem value="2500">2,500 logs</SelectItem>
              <SelectItem value="all">Show All</SelectItem>
            </SelectContent>
          </Select>

          {/* Auto-scroll Toggle */}
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground select-none">
            <Switch
              id="auto-scroll-toggle"
              checked={autoScroll}
              onCheckedChange={setAutoScroll}
              size="sm"
            />
            <label htmlFor="auto-scroll-toggle" className="cursor-pointer text-xs font-medium hidden sm:inline">
              Auto-stick
            </label>
          </div>

          {/* Download Logs Button */}
          <Button
            variant="outline"
            size="xs"
            onClick={handleDownloadLogs}
            className="h-7 text-xs text-muted-foreground hover:text-foreground gap-1 cursor-pointer"
            title="Download full crawler logs"
          >
            <Download className="size-3" />
            <span className="hidden sm:inline">Download</span>
          </Button>

          {/* Refresh Button */}
          {onRefresh && (
            <Button
              variant="ghost"
              size="icon-xs"
              onClick={onRefresh}
              className="text-muted-foreground hover:text-foreground cursor-pointer h-7 w-7"
              title="Refresh logs"
            >
              <RefreshCw className="size-3" />
            </Button>
          )}
        </div>
      </div>

      {/* Terminal Content */}
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="flex-1 p-4 overflow-y-auto overflow-x-auto space-y-0.5 select-text font-mono leading-relaxed bg-muted/20 dark:bg-card/40"
      >
        {visibleLogs.length === 0 ? (
          <div className="flex items-center justify-center h-full text-muted-foreground text-xs">
            {search ? "No log lines matching search" : "No logs available yet. Waiting for crawler output..."}
          </div>
        ) : (
          <>
            {visibleLogs.map((log) => (
              <div
                key={log.id}
                className="flex items-start gap-3 hover:bg-muted/60 py-0.5 px-1 rounded transition-colors"
              >
                <span className="text-muted-foreground select-none shrink-0 text-xs">
                  {formatTime(log.timestamp)}
                </span>
                <span
                  className={`select-none shrink-0 text-xs uppercase font-bold w-12 ${
                    log.stream === "stderr" ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground"
                  }`}
                >
                  [{log.stream}]
                </span>
                <span className={`whitespace-pre-wrap break-all ${getLineStyle(log.message)}`}>
                  {log.message}
                </span>
              </div>
            ))}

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
                    <span>Show All</span>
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
