"use client"

import { useState, useMemo, useRef, useEffect } from "react"
import {
  Search,
  X,
  Copy,
  Download,
  Check,
  Wifi,
  WifiOff,
  AlertCircle,
  AlertTriangle,
  Loader2,
  Terminal,
  ArrowDownUp,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { toast } from "sonner"
import { cn } from "@/lib/utils"

interface DeploymentLogsToolbarProps {
  logs: string
  search: string
  onSearchChange: (val: string) => void
  levelFilter: "all" | "error" | "warn"
  onLevelFilterChange: (val: "all" | "error" | "warn") => void
  sortOrder?: "desc" | "asc"
  onToggleSortOrder?: () => void
  deploymentId: string
  version?: string
  isBuilding?: boolean
  isConnected?: boolean
}

export function normalizeLogText(rawLogs: string | null | undefined): string {
  if (!rawLogs) return ""
  let text = rawLogs

  // If string arrived as a quoted JSON literal
  if (text.startsWith('"') && text.endsWith('"')) {
    try {
      const parsed = JSON.parse(text)
      if (typeof parsed === "string") text = parsed
    } catch {}
  }

  // Handle literal escaped newlines ("\n")
  if (text.includes("\\n")) {
    text = text.replace(/\\r\\n/g, "\n").replace(/\\n/g, "\n")
  }

  return text
}

export function parseLogLines(rawLogs: string | null | undefined): string[] {
  const text = normalizeLogText(rawLogs)
  if (!text) return []
  return text.split(/\r?\n/)
}

export function DeploymentLogsToolbar({
  logs,
  search,
  onSearchChange,
  levelFilter,
  onLevelFilterChange,
  sortOrder = "desc",
  onToggleSortOrder,
  deploymentId,
  version,
  isBuilding = false,
  isConnected = false,
}: DeploymentLogsToolbarProps) {
  const [copied, setCopied] = useState(false)

  const lines = useMemo(() => parseLogLines(logs), [logs])

  const counts = useMemo(() => {
    let errors = 0
    let warnings = 0
    for (const line of lines) {
      const lower = line.toLowerCase()
      if (lower.includes("error") || lower.includes("failed") || lower.includes("err:")) {
        errors++
      } else if (lower.includes("warn") || lower.includes("warning")) {
        warnings++
      }
    }
    return { all: lines.length, errors, warnings }
  }, [lines])

  const handleCopy = () => {
    const text = normalizeLogText(logs)
    if (!text) return
    navigator.clipboard.writeText(text)
    setCopied(true)
    toast.success("Build logs copied to clipboard")
    setTimeout(() => setCopied(false), 2000)
  }

  const handleDownload = () => {
    const text = normalizeLogText(logs)
    if (!text) return
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = `deployment-${version || deploymentId.slice(0, 8)}-build.log`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
    toast.success("Build logs downloaded")
  }

  return (
    <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
      {/* Search Filter */}
      <div className="relative w-36 sm:w-48">
        <Search className="absolute left-2.5 top-2 size-3 text-muted-foreground" />
        <Input
          placeholder="Search build logs..."
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          className="pl-7 pr-6 h-7 text-xs bg-background border-border text-foreground placeholder:font-sans placeholder:text-xs placeholder:text-muted-foreground font-mono"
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

      {/* Level Filters */}
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => onLevelFilterChange("all")}
          className={cn(
            "px-2 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer",
            levelFilter === "all"
              ? "bg-foreground text-background"
              : "bg-muted hover:bg-muted/80 text-muted-foreground hover:text-foreground"
          )}
        >
          All ({counts.all.toLocaleString()})
        </button>

        <button
          type="button"
          onClick={() => onLevelFilterChange("error")}
          className={cn(
            "px-2 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer flex items-center gap-1",
            levelFilter === "error"
              ? "bg-rose-600 text-white"
              : counts.errors > 0
              ? "bg-rose-500/15 text-rose-600 dark:text-rose-400 hover:bg-rose-500/25"
              : "bg-muted hover:bg-muted/80 text-muted-foreground hover:text-foreground"
          )}
        >
          <AlertCircle className="size-3 shrink-0" />
          <span>Errors ({counts.errors.toLocaleString()})</span>
        </button>

        <button
          type="button"
          onClick={() => onLevelFilterChange("warn")}
          className={cn(
            "px-2 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer flex items-center gap-1",
            levelFilter === "warn"
              ? "bg-amber-600 text-white"
              : counts.warnings > 0
              ? "bg-amber-500/15 text-amber-600 dark:text-amber-400 hover:bg-amber-500/25"
              : "bg-muted hover:bg-muted/80 text-muted-foreground hover:text-foreground"
          )}
        >
          <AlertTriangle className="size-3 shrink-0" />
          <span>Warn ({counts.warnings.toLocaleString()})</span>
        </button>
      </div>

      {/* SSE Connection Indicator if building */}
      {isBuilding && (
        <div className="flex items-center gap-1.5 px-2 py-0.5 rounded border border-border bg-card text-[11px] font-sans text-muted-foreground">
          {isConnected ? (
            <Wifi className="size-3 text-emerald-500 shrink-0" />
          ) : (
            <WifiOff className="size-3 text-amber-500 shrink-0" />
          )}
          <span>{isConnected ? "Live Build SSE" : "Connecting..."}</span>
        </div>
      )}

      {/* Sort Order Toggle */}
      {onToggleSortOrder && (
        <Button
          variant="outline"
          size="xs"
          onClick={onToggleSortOrder}
          className="h-7 text-xs text-muted-foreground hover:text-foreground gap-1.5 cursor-pointer font-medium"
          title={sortOrder === "desc" ? "Switch to Oldest on Top (Chronological)" : "Switch to Newest on Top"}
        >
          <ArrowDownUp className="size-3 text-primary" />
          <span className="hidden sm:inline">
            {sortOrder === "desc" ? "Newest First" : "Oldest First"}
          </span>
        </Button>
      )}

      {/* Copy Button */}
      <Button
        variant="outline"
        size="xs"
        onClick={handleCopy}
        disabled={!logs}
        className="h-7 px-2.5 text-xs text-muted-foreground hover:text-foreground gap-1.5 cursor-pointer font-medium"
      >
        {copied ? <Check className="size-3 text-emerald-500" /> : <Copy className="size-3" />}
        <span>Copy</span>
      </Button>

      {/* Download Button */}
      <Button
        variant="outline"
        size="xs"
        onClick={handleDownload}
        disabled={!logs}
        className="h-7 px-2.5 text-xs text-muted-foreground hover:text-foreground gap-1.5 cursor-pointer font-medium"
      >
        <Download className="size-3" />
        <span>Download</span>
      </Button>
    </div>
  )
}

interface DeploymentLogsTabProps {
  logs: string
  search: string
  levelFilter: "all" | "error" | "warn"
  sortOrder?: "desc" | "asc"
  isBuilding?: boolean
}

export function DeploymentLogsTab({
  logs,
  search,
  levelFilter,
  sortOrder = "desc",
  isBuilding = false,
}: DeploymentLogsTabProps) {
  const containerRef = useRef<HTMLDivElement>(null)

  const allLines = useMemo(() => parseLogLines(logs), [logs])

  const filteredLines = useMemo(() => {
    return allLines
      .map((text, originalIndex) => ({ text, originalIndex: originalIndex + 1 }))
      .filter(({ text }) => {
        if (levelFilter === "error") {
          const lower = text.toLowerCase()
          if (!lower.includes("error") && !lower.includes("failed") && !lower.includes("err:")) {
            return false
          }
        } else if (levelFilter === "warn") {
          const lower = text.toLowerCase()
          if (!lower.includes("warn") && !lower.includes("warning")) {
            return false
          }
        }

        if (search.trim()) {
          return text.toLowerCase().includes(search.trim().toLowerCase())
        }
        return true
      })
  }, [allLines, search, levelFilter])

  const sortedLines = useMemo(() => {
    if (sortOrder === "desc") {
      return [...filteredLines].reverse()
    }
    return filteredLines
  }, [filteredLines, sortOrder])

  // Auto-scroll as new build logs stream in
  useEffect(() => {
    if (isBuilding && containerRef.current) {
      if (sortOrder === "desc") {
        containerRef.current.scrollTop = 0
      } else {
        containerRef.current.scrollTop = containerRef.current.scrollHeight
      }
    }
  }, [logs, isBuilding, sortOrder])

  return (
    <div className="flex-1 min-h-0 flex flex-col rounded-md border border-border bg-card/60 overflow-hidden shadow-2xs font-mono text-xs">
      {/* Terminal Viewport */}
      <div
        ref={containerRef}
        className="flex-1 min-h-0 overflow-y-auto p-3 bg-muted/20 dark:bg-card/30 leading-relaxed select-text space-y-0.5 scrollbar-thin"
      >
        {sortedLines.length > 0 ? (
          sortedLines.map(({ text, originalIndex }) => {
            const isErr =
              text.toLowerCase().includes("error") ||
              text.toLowerCase().includes("failed") ||
              text.toLowerCase().includes("err:")
            const isWarn =
              text.toLowerCase().includes("warn") || text.toLowerCase().includes("warning")

            return (
              <div
                key={originalIndex}
                className={cn(
                  "flex items-start gap-3 py-0.5 px-1 rounded hover:bg-muted/40 transition-colors font-mono",
                  isErr && "text-rose-600 dark:text-rose-400 bg-rose-500/5",
                  isWarn && "text-amber-600 dark:text-amber-400 bg-amber-500/5"
                )}
              >
                <span className="w-10 shrink-0 text-right select-none text-[10px] text-muted-foreground/60">
                  {originalIndex}
                </span>
                <span className="flex-1 whitespace-pre-wrap break-all">{text}</span>
              </div>
            )
          })
        ) : (
          <div className="flex flex-col items-center justify-center py-24 text-muted-foreground gap-2">
            <Terminal className="size-8 opacity-40" />
            <span className="font-sans">
              {search || levelFilter !== "all"
                ? "No log lines match the current filters"
                : isBuilding
                ? "Waiting for build logs to stream..."
                : "No build logs recorded for this deployment"}
            </span>
          </div>
        )}
      </div>
    </div>
  )
}
