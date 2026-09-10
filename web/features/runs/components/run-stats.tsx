"use client"

import { BarChart3, ArrowDownToLine, ArrowUpFromLine, CheckCircle2, RotateCw, Clock, Hash } from "lucide-react"
import { StatTile } from "@/components/shared/stat-tile"
import { JsonViewer } from "@/components/shared/json-viewer"
import { EmptyState } from "@/components/shared/empty-state"
import { sectionHeader } from "@/lib/ui-classes"
import type { CrawlStat } from "../types"

interface RunStatsProps {
  statsRecord: CrawlStat | null
}

export function RunStats({ statsRecord }: RunStatsProps) {
  const stats = statsRecord?.stats || {}
  const hasStats = Object.keys(stats).length > 0

  if (!hasStats) {
    return (
      <EmptyState
        icon={BarChart3}
        title="No statistics collected yet"
        description="Scrapy performance metrics and download stats will be parsed upon crawl completion."
      />
    )
  }

  const itemsScraped = stats["item_scraped_count"] ?? stats["item_count"] ?? 0
  const requestCount = stats["downloader/request_count"] ?? stats["request_count"] ?? 0
  const responseCount = stats["downloader/response_count"] ?? stats["response_count"] ?? 0
  const status200Count = stats["downloader/response_status_count/200"] ?? 0
  const retryCount = stats["retry/count"] ?? 0
  const elapsedSeconds = stats["elapsed_time_seconds"]

  return (
    <div className="space-y-6">
      {/* Metric Cards Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-4">
        <StatTile label="Items Scraped" icon={Hash} value={itemsScraped} />
        <StatTile label="Requests" icon={ArrowUpFromLine} value={requestCount} />
        <StatTile label="Responses" icon={ArrowDownToLine} value={responseCount} />
        <StatTile label="200 Status" icon={CheckCircle2} value={status200Count} />
        <StatTile label="Retries" icon={RotateCw} value={retryCount} />
        <StatTile
          label="Elapsed Time"
          icon={Clock}
          value={elapsedSeconds ? `${parseFloat(elapsedSeconds).toFixed(1)}s` : "—"}
        />
      </div>

      {/* Raw Stats JSON */}
      <div className="space-y-2">
        <h3 className={sectionHeader}>
          All Scrapy Engine Statistics
        </h3>
        <JsonViewer data={stats} defaultExpanded={true} maxHeight="max-h-[450px]" />
      </div>
    </div>
  )
}
