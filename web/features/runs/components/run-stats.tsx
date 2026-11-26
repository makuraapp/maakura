"use client"

import {
  BarChart3,
  Clock,
  RotateCw,
  Database,
  ArrowDownToLine,
  ArrowUpFromLine,
  CheckCircle2,
} from "lucide-react"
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
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
        <StatTile
          label="Items Scraped"
          value={itemsScraped.toLocaleString()}
          description="Total records extracted"
          icon={Database}
          iconClassName="text-indigo-500"
        />
        <StatTile
          label="Requests"
          value={requestCount.toLocaleString()}
          description="HTTP requests dispatched"
          icon={ArrowDownToLine}
          iconClassName="text-blue-500"
        />
        <StatTile
          label="Responses"
          value={responseCount.toLocaleString()}
          description="HTTP responses received"
          icon={ArrowUpFromLine}
          iconClassName="text-teal-500"
        />
        <StatTile
          label="200 Status"
          value={status200Count.toLocaleString()}
          description={`${status200Count} of ${responseCount} healthy`}
          icon={CheckCircle2}
          iconClassName="text-emerald-500"
        />
        <StatTile
          label="Retries"
          icon={RotateCw}
          iconClassName="text-amber-500"
          value={retryCount}
          description={retryCount === 0 ? "Zero error retries" : "Transient retries"}
        />
        <StatTile
          label="Elapsed Time"
          icon={Clock}
          iconClassName="text-rose-500"
          value={elapsedSeconds ? `${parseFloat(elapsedSeconds).toFixed(1)}s` : "—"}
          description="Total crawl execution"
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
