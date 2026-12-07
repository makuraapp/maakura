"use client"

import { useEffect } from "react"
import { useRouter } from "next/navigation"
import { RunTable, type RunTableProjectOption } from "./run-table"
import type { CrawlRun } from "../types"

const ACTIVE_STATUSES = new Set(["QUEUED", "STARTING", "RUNNING"])

interface RunTableWithPollingProps {
  runs: CrawlRun[]
  projects?: RunTableProjectOption[]
  showProjectColumn?: boolean
  showSpiderColumn?: boolean
  showProjectFilter?: boolean
  showTimeFilter?: boolean
  initialProjectFilter?: string
  initialTimeFilter?: string
  emptyMessage?: string
  defaultPageSize?: number
  pageSizeOptions?: number[]
  disablePagination?: boolean
  hideFilters?: boolean
  validatingRunIds?: Set<string>
  pollIntervalMs?: number
}

export function RunTableWithPolling({
  runs,
  pollIntervalMs = 5000,
  ...props
}: RunTableWithPollingProps) {
  const router = useRouter()
  const hasActiveRuns = runs.some((r) => ACTIVE_STATUSES.has(r.status))

  useEffect(() => {
    if (!hasActiveRuns) return
    const timer = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return
      router.refresh()
    }, pollIntervalMs)
    return () => clearInterval(timer)
  }, [hasActiveRuns, pollIntervalMs, router])

  return <RunTable runs={runs} {...props} />
}
