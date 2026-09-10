"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { Terminal, Wifi, WifiOff, Loader2, Copy, Check } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { toast } from "sonner"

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
      setLogs(event.data)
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

  useEffect(() => {
    if (containerRef.current && logs) {
      containerRef.current.scrollTop = containerRef.current.scrollHeight
    }
  }, [logs])

  const copyLogs = () => {
    if (!logs) return
    navigator.clipboard.writeText(logs)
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

          {logs && (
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
        {logs || (
          <span className="text-muted-foreground flex items-center gap-2">
            {isLive && <Loader2 className="size-3 animate-spin" />}
            {isLive ? "Waiting for container build logs..." : "No build logs recorded."}
          </span>
        )}
      </div>
    </div>
  )
}


