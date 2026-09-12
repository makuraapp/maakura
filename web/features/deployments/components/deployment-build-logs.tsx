"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { Terminal, Wifi, WifiOff, Loader2, Copy, Check, ArrowDownUp } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { toast } from "sonner"

import { normalizeLogText } from "./deployment-logs-tab"

interface DeploymentBuildLogsProps {
  deploymentId: string
  projectId: string
  initialLogs?: string | null
  initialStatus?: string
  maxHeight?: string
  hideViewLink?: boolean
  onStatusComplete?: (status: string) => void
}

const BUILDING_STATUSES = ["QUEUED", "CLONING", "BUILDING", "STORING", "VALIDATING"]

export function DeploymentBuildLogs({
  deploymentId,
  projectId,
  initialLogs,
  initialStatus = "BUILDING",
  maxHeight = "max-h-64",
  hideViewLink = false,
  onStatusComplete,
}: DeploymentBuildLogsProps) {
  const [logs, setLogs] = useState<string | null>(initialLogs || null)
  const [sortOrder, setSortOrder] = useState<"desc" | "asc">("desc")
  const [isConnected, setIsConnected] = useState(false)
  const [copied, setCopied] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setLogs(initialLogs || null)
  }, [initialLogs])

  useEffect(() => {
    if (!BUILDING_STATUSES.includes(initialStatus)) return
    if (!deploymentId) return

    const es = new EventSource(`/api/deployments/${deploymentId}/logs/stream`)

    es.onopen = () => setIsConnected(true)
    es.onerror = () => setIsConnected(false)

    es.addEventListener("logs", (event) => {
      let raw = event.data
      try {
        const payload = JSON.parse(event.data)
        if (typeof payload === "string") {
          raw = payload
        } else if (payload && typeof payload.logs === "string") {
          raw = payload.logs
        }
      } catch {}
      setLogs(raw)
    })

    es.addEventListener("complete", (event) => {
      try {
        const { status } = JSON.parse(event.data)
        if (!BUILDING_STATUSES.includes(status)) {
          es.close()
          onStatusComplete?.(status)
        }
      } catch {}
    })

    return () => {
      es.close()
      setIsConnected(false)
    }
  }, [deploymentId, initialStatus, onStatusComplete])

  const parsedLines = useMemo(() => {
    const text = normalizeLogText(logs)
    if (!text) return []
    const lines = text.split(/\r?\n/)
    return sortOrder === "desc" ? [...lines].reverse() : lines
  }, [logs, sortOrder])

  const displayText = useMemo(() => parsedLines.join("\n"), [parsedLines])

  useEffect(() => {
    if (containerRef.current && logs) {
      if (sortOrder === "desc") {
        containerRef.current.scrollTop = 0
      } else {
        containerRef.current.scrollTop = containerRef.current.scrollHeight
      }
    }
  }, [logs, sortOrder])

  const copyLogs = () => {
    const text = normalizeLogText(logs)
    if (!text) return
    navigator.clipboard.writeText(text)
    setCopied(true)
    toast.success("Build logs copied")
    setTimeout(() => setCopied(false), 2000)
  }

  const isLive = BUILDING_STATUSES.includes(initialStatus)

  return (
    <div className="border border-border bg-card rounded-md overflow-hidden shadow-2xs font-mono text-xs flex flex-col w-full">
      <div className="px-4 py-2.5 bg-muted/40 border-b border-border flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 text-xs font-semibold text-foreground">
          <Terminal className="size-3.5 text-primary" />
          <span>Deployment Build Logs</span>
          {isLive && (
            <Badge variant="warning" className="text-xs px-1.5 py-0 gap-1 font-mono">
              <Loader2 className="size-2.5 animate-spin" />
              <span>Building</span>
            </Badge>
          )}
        </div>

        <div className="flex items-center gap-2">
          {isLive && (
            <div className="flex items-center gap-1.5 text-xs font-sans text-muted-foreground">
              {isConnected ? (
                <Wifi className="size-3.5 text-emerald-500" />
              ) : (
                <WifiOff className="size-3.5 text-amber-500" />
              )}
              <span>Live SSE</span>
            </div>
          )}

          {displayText && (
            <Button
              variant="ghost"
              size="xs"
              onClick={() => setSortOrder((prev) => (prev === "desc" ? "asc" : "desc"))}
              className="h-7 text-xs text-muted-foreground hover:text-foreground gap-1.5 cursor-pointer font-sans"
              title={sortOrder === "desc" ? "Switch to Oldest on Top (Chronological)" : "Switch to Newest on Top"}
            >
              <ArrowDownUp className="size-3 text-primary" />
              <span>{sortOrder === "desc" ? "Newest First" : "Oldest First"}</span>
            </Button>
          )}

          {displayText && (
            <Button
              variant="ghost"
              size="xs"
              onClick={copyLogs}
              className="h-7 text-xs text-muted-foreground hover:text-foreground gap-1 cursor-pointer font-sans"
            >
              {copied ? <Check className="size-3 text-emerald-500" /> : <Copy className="size-3" />}
              <span>Copy</span>
            </Button>
          )}

          {!hideViewLink && (
            <Link
              href={`/projects/${projectId}/deployments/${deploymentId}`}
              className="text-xs font-sans font-semibold text-primary hover:underline ml-1"
            >
              View Deployment →
            </Link>
          )}
        </div>
      </div>

      <div
        ref={containerRef}
        className={`p-4 bg-muted/20 dark:bg-card/40 text-foreground font-mono text-xs overflow-y-auto whitespace-pre-wrap leading-relaxed select-text ${maxHeight}`}
      >
        {displayText || (
          <span className="text-muted-foreground flex items-center gap-2">
            {isLive && <Loader2 className="size-3 animate-spin" />}
            {isLive ? "Waiting for container build logs..." : "No build logs recorded."}
          </span>
        )}
      </div>
    </div>
  )
}


