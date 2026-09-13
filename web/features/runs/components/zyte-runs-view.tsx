"use client"

import { useState, useEffect } from "react"
import Link from "next/link"
import {
  Play,
  Clock,
  CheckCircle2,
  AlertCircle,
  XCircle,
  RefreshCw,
  Loader2,
  ExternalLink,
  Layers,
  FileText,
  Filter,
} from "lucide-react"
import { Button, buttonVariants } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { tableShell } from "@/lib/ui-classes"
import type { ZyteJobqRun } from "@/lib/zyte/client"

interface ZyteRunsViewProps {
  projectId: string
  zyteProjectId: string
  spiderName?: string
}

type RunFilterState = "all" | "finished" | "running" | "pending" | "deleted"

export function ZyteRunsView({
  projectId,
  zyteProjectId,
  spiderName,
}: ZyteRunsViewProps) {
  const [selectedState, setSelectedState] = useState<RunFilterState>("all")
  const [loading, setLoading] = useState(true)
  const [runs, setRuns] = useState<ZyteJobqRun[]>([])
  const [totalCount, setTotalCount] = useState(0)

  const fetchRuns = async (state: RunFilterState) => {
    setLoading(true)
    try {
      const res = await fetch(
        `/api/projects/${projectId}/runs/zyte-summary?state=${state}&count=50`
      )
      const data = await res.json()
      if (data.success && Array.isArray(data.groups)) {
        const allRuns: ZyteJobqRun[] = []
        let count = 0
        for (const g of data.groups) {
          count += g.count || 0
          if (Array.isArray(g.runs)) {
            allRuns.push(...g.runs)
          }
        }
        // Filter by spiderName if provided
        const filtered = spiderName
          ? allRuns.filter((r) => r.spider === spiderName)
          : allRuns
        setRuns(filtered)
        setTotalCount(count)
      } else {
        setRuns([])
        setTotalCount(0)
      }
    } catch {
      setRuns([])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchRuns(selectedState)
  }, [projectId, selectedState, spiderName])

  // Auto-refresh when there are running jobs
  const hasRunning = runs.some((r) => r.state === "running")
  useEffect(() => {
    if (!hasRunning) return
    const timer = setInterval(() => fetchRuns(selectedState), 5000)
    return () => clearInterval(timer)
  }, [hasRunning, selectedState])

  const getStateBadge = (state: string) => {
    switch (state) {
      case "running":
        return (
          <Badge variant="info">
            <Loader2 className="size-3 animate-spin" />
            Running
          </Badge>
        )
      case "finished":
        return (
          <Badge variant="success">
            <CheckCircle2 className="size-3" />
            Finished
          </Badge>
        )
      case "pending":
        return (
          <Badge variant="warning">
            <Clock className="size-3" />
            Pending
          </Badge>
        )
      case "deleted":
        return (
          <Badge variant="muted" className="text-xs font-semibold gap-1">
            <XCircle className="size-3" />
            Deleted
          </Badge>
        )
      default:
        return (
          <Badge variant="outline" className="text-xs">
            {state}
          </Badge>
        )
    }
  }

  const formatDuration = (elapsedMs?: number) => {
    if (!elapsedMs) return "—"
    const totalSecs = Math.round(elapsedMs / 1000)
    if (totalSecs < 60) return `${totalSecs}s`
    const mins = Math.floor(totalSecs / 60)
    const secs = totalSecs % 60
    return `${mins}m ${secs}s`
  }

  return (
    <div className="space-y-4 w-full">
      {/* State Filter Tabs & Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 p-1 rounded-md bg-muted/40 border border-border">
          {(["all", "running", "finished", "pending", "deleted"] as RunFilterState[]).map(
            (st) => (
              <button
                key={st}
                type="button"
                onClick={() => setSelectedState(st)}
                className={`px-3 py-1 text-xs font-medium rounded capitalize cursor-pointer transition-colors ${
                  selectedState === st
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {st}
              </button>
            )
          )}
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={() => fetchRuns(selectedState)}
          disabled={loading}
          className="gap-1.5 cursor-pointer text-xs self-end sm:self-auto"
        >
          {loading ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
          <span>Refresh Runs</span>
        </Button>
      </div>

      {/* Runs Table */}
      <div className={`${tableShell} w-full`}>
        <div className="overflow-x-auto w-full">
          <table className="w-full text-sm text-left">
            <thead className="bg-muted/40 text-muted-foreground font-semibold border-b border-border">
              <tr>
                <th className="px-4 py-3">Run Job Key</th>
                <th className="px-4 py-3">Spider</th>
                <th className="px-4 py-3">State</th>
                <th className="px-4 py-3">Priority / Units</th>
                <th className="px-4 py-3">Version</th>
                <th className="px-4 py-3">Elapsed</th>
                <th className="px-4 py-3">Logs & Errors</th>
                <th className="px-4 py-3">Finished</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {loading ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-muted-foreground text-xs">
                    <Loader2 className="size-4 animate-spin inline mr-2 text-primary" />
                    Loading Zyte Cloud runs...
                  </td>
                </tr>
              ) : runs.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-muted-foreground text-xs">
                    No Zyte runs found matching state "{selectedState}".
                  </td>
                </tr>
              ) : (
                runs.map((r) => (
                  <tr key={r.key} className="hover:bg-muted/30 transition-colors group">
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-foreground">
                      {r.key}
                    </td>
                    <td className="px-4 py-3 font-medium text-foreground">
                      {r.spider}
                    </td>
                    <td className="px-4 py-3">
                      {getStateBadge(r.state)}
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground font-mono">
                      p:{r.priority ?? 2} · u:{r.units ?? 1}
                    </td>
                    <td className="px-4 py-3">
                      {r.version ? (
                        <Badge variant="outline" className="font-mono text-xs">
                          {r.version}
                        </Badge>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground font-mono">
                      {formatDuration(r.elapsed)}
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">
                      <span className="font-mono">{r.logs ?? 0} logs</span>
                      {r.errors && r.errors > 0 ? (
                        <span className="ml-2 text-destructive font-semibold font-mono">
                          ({r.errors} err)
                        </span>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">
                      {r.finished_time ? new Date(r.finished_time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "—"}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <a
                        href={`https://app.zyte.com/p/${r.key}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={buttonVariants({ variant: "ghost", size: "sm", className: "h-7 px-2 text-xs gap-1" })}
                      >
                        <span>Zyte Job</span>
                        <ExternalLink className="size-3 opacity-60" />
                      </a>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
