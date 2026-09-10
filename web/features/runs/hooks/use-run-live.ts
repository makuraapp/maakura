"use client"

import { useQuery } from "@tanstack/react-query"
import { isTerminalStatus } from "@/lib/status"
import type { CrawlItem, CrawlLog, CrawlRun, CrawlStat } from "../types"

export function useRunLive(initialRun: CrawlRun) {
  const isTerminal = isTerminalStatus(initialRun.status)

  // 1. Run Details Polling
  const encodedId = encodeURIComponent(initialRun.id)
  const runQuery = useQuery({
    queryKey: ["run", initialRun.id],
    queryFn: async (): Promise<CrawlRun> => {
      const res = await fetch(`/api/runs/${encodedId}`)
      if (!res.ok) throw new Error("Failed to fetch run")
      const json = await res.json()
      return json.data
    },
    initialData: initialRun,
    refetchInterval: (query) => {
      const data = query.state.data
      if (!data || isTerminalStatus(data.status)) {
        return false
      }
      return 1500
    },
  })

  const currentRun = runQuery.data || initialRun
  const isCurrentTerminal = isTerminalStatus(currentRun.status)

  // 2. Logs Polling
  const logsQuery = useQuery({
    queryKey: ["run-logs", initialRun.id],
    queryFn: async (): Promise<CrawlLog[]> => {
      const res = await fetch(`/api/runs/${encodedId}/logs?limit=5000`)
      if (!res.ok) throw new Error("Failed to fetch logs")
      const json = await res.json()
      return json.data || []
    },
    refetchInterval: isCurrentTerminal ? false : 1000,
  })

  // 3. Stats Polling
  const statsQuery = useQuery({
    queryKey: ["run-stats", initialRun.id],
    queryFn: async (): Promise<CrawlStat | null> => {
      const res = await fetch(`/api/runs/${encodedId}/stats`)
      if (!res.ok) return null
      const json = await res.json()
      return json.data || null
    },
    refetchInterval: isCurrentTerminal ? false : 2000,
  })

  // 4. Items Polling
  const itemsQuery = useQuery({
    queryKey: ["run-items", initialRun.id],
    queryFn: async (): Promise<{ items: CrawlItem[]; total: number }> => {
      const res = await fetch(`/api/runs/${encodedId}/items?limit=500`)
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
    refetchInterval: isCurrentTerminal ? false : 2000,
  })

  const itemsData = itemsQuery.data?.items || []
  const itemsTotal = itemsQuery.data?.total ?? currentRun.itemsCount ?? itemsData.length

  return {
    run: currentRun,
    logs: logsQuery.data || [],
    stats: statsQuery.data,
    items: itemsData,
    itemsTotal,
    isLoadingLogs: logsQuery.isLoading,
    isLive: !isCurrentTerminal,
    refetchAll: () => {
      runQuery.refetch()
      logsQuery.refetch()
      statsQuery.refetch()
      itemsQuery.refetch()
    },
  }
}
