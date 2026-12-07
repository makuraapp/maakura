"use client"

import { useQuery } from "@tanstack/react-query"
import { isTerminalStatus } from "@/lib/status"
import type { CrawlItem, CrawlLog, CrawlRequest, CrawlRun, CrawlStat } from "../types"

export function useRunLive(initialRun: CrawlRun) {
  // 1. Run Details Polling
  const encodedId = encodeURIComponent(initialRun.id)
  const runQuery = useQuery({
    queryKey: ["run", initialRun.id],
    queryFn: async (): Promise<CrawlRun> => {
      const res = await fetch(`/api/runs/${encodedId}`, { cache: "no-store" })
      if (!res.ok) throw new Error("Failed to fetch run")
      const json = await res.json()
      return json.data
    },
    initialData: initialRun,
    refetchInterval: (query) => {
      const data = query.state.data || initialRun
      if (!data || isTerminalStatus(data.status)) {
        return false
      }
      return 2000
    },
    refetchIntervalInBackground: false,
  })

  const currentRun = runQuery.data || initialRun
  const isCurrentTerminal = isTerminalStatus(currentRun.status)

  // 2. Logs Polling
  const logsQuery = useQuery({
    queryKey: ["run-logs", initialRun.id],
    queryFn: async (): Promise<CrawlLog[]> => {
      const res = await fetch(`/api/runs/${encodedId}/logs?limit=1000`, { cache: "no-store" })
      if (!res.ok) throw new Error("Failed to fetch logs")
      const json = await res.json()
      return json.data || []
    },
    refetchInterval: () => {
      const runData = runQuery.data || initialRun
      if (isTerminalStatus(runData.status)) return false
      return 2500
    },
    refetchIntervalInBackground: false,
  })

  // 3. Stats Polling
  const statsQuery = useQuery({
    queryKey: ["run-stats", initialRun.id],
    queryFn: async (): Promise<CrawlStat | null> => {
      const res = await fetch(`/api/runs/${encodedId}/stats`, { cache: "no-store" })
      if (!res.ok) return null
      const json = await res.json()
      return json.data || null
    },
    refetchInterval: () => {
      const runData = runQuery.data || initialRun
      if (isTerminalStatus(runData.status)) return false
      return 3000
    },
    refetchIntervalInBackground: false,
  })

  // 4. Items Polling
  const itemsQuery = useQuery({
    queryKey: ["run-items", initialRun.id],
    queryFn: async (): Promise<{ items: CrawlItem[]; total: number }> => {
      const res = await fetch(`/api/runs/${encodedId}/items?limit=200`, { cache: "no-store" })
      if (!res.ok) return { items: [], total: 0 }
      const json = await res.json()
      
      const itemsList: CrawlItem[] = Array.isArray(json.data)
        ? json.data
        : Array.isArray(json.data?.items)
        ? json.data.items
        : Array.isArray(json.items)
        ? json.items
        : []
      
      const totalCount: number = json.total ?? json.data?.total ?? itemsList.length

      return { items: itemsList, total: totalCount }
    },
    refetchInterval: () => {
      const runData = runQuery.data || initialRun
      if (isTerminalStatus(runData.status)) return false
      return 3000
    },
    refetchIntervalInBackground: false,
  })

  const itemsData = itemsQuery.data?.items || []
  const itemsTotal = Math.max(
    itemsQuery.data?.total ?? 0,
    currentRun.itemCount ?? 0,
    currentRun.itemsCount ?? 0,
    itemsData.length
  )

  // 5. Requests & Endpoints Polling
  const requestsQuery = useQuery({
    queryKey: ["run-requests", initialRun.id],
    queryFn: async (): Promise<{ requests: CrawlRequest[]; total: number; summary: any }> => {
      const res = await fetch(`/api/runs/${encodedId}/requests?limit=500`, { cache: "no-store" })
      if (!res.ok) return { requests: [], total: 0, summary: null }
      const json = await res.json()
      return {
        requests: json.data?.requests || json.requests || [],
        total: json.data?.total || json.total || 0,
        summary: json.data?.summary || json.summary || null,
      }
    },
    refetchInterval: () => {
      const runData = runQuery.data || initialRun
      if (isTerminalStatus(runData.status)) return false
      return 3000
    },
    refetchIntervalInBackground: false,
  })

  const requestsData = requestsQuery.data?.requests || []
  const requestsTotal = requestsQuery.data?.total ?? requestsData.length

  return {
    run: currentRun,
    logs: logsQuery.data || [],
    stats: statsQuery.data,
    items: itemsData,
    itemsTotal,
    requests: requestsData,
    requestsTotal,
    requestsSummary: requestsQuery.data?.summary || null,
    isLoadingLogs: logsQuery.isLoading,
    isLive: !isCurrentTerminal,
    refetchAll: () => {
      runQuery.refetch()
      logsQuery.refetch()
      statsQuery.refetch()
      itemsQuery.refetch()
      requestsQuery.refetch()
    },
  }
}
