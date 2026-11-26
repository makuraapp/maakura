import type { DashboardMetrics } from "../queries/get-dashboard-metrics"
import { StatTile } from "@/components/shared/stat-tile"
import {
  FolderGit2,
  Activity,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Database,
} from "lucide-react"

export function MetricCards({ metrics }: { metrics: DashboardMetrics }) {
  const totalFinished = metrics.succeededRuns + metrics.failedRuns
  const successRate = totalFinished > 0 ? `${Math.round((metrics.succeededRuns / totalFinished) * 100)}%` : "100%"
  const failRate = totalFinished > 0 ? `${Math.round((metrics.failedRuns / totalFinished) * 100)}%` : "0%"

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 md:gap-5">
      <StatTile
        label="Total Projects"
        value={metrics.totalProjects}
        icon={FolderGit2}
        iconClassName="text-blue-500"
        description={`${metrics.totalProjects} active workspace${metrics.totalProjects === 1 ? "" : "s"}`}
      />
      <StatTile
        label="Active Runs"
        value={metrics.activeRuns}
        icon={Activity}
        iconClassName="text-emerald-500"
        description={
          metrics.activeRuns > 0
            ? `${metrics.activeRuns} crawler${metrics.activeRuns === 1 ? "" : "s"} executing`
            : "No active crawler runs"
        }
        valueClassName={metrics.activeRuns > 0 ? "text-emerald-600 dark:text-emerald-400" : undefined}
      />
      <StatTile
        label="Queued Runs"
        value={metrics.queuedRuns}
        icon={Clock}
        iconClassName="text-amber-500"
        description={
          metrics.queuedRuns > 0
            ? `${metrics.queuedRuns} waiting for execution slot`
            : "Queue is clear, workers ready"
        }
      />
      <StatTile
        label="Succeeded Runs"
        value={metrics.succeededRuns.toLocaleString("en-US")}
        icon={CheckCircle2}
        iconClassName="text-emerald-500"
        description={`${successRate} success rate (${metrics.succeededRuns} of ${totalFinished})`}
        valueClassName="text-emerald-600 dark:text-emerald-400"
      />
      <StatTile
        label="Failed Runs"
        value={metrics.failedRuns.toLocaleString("en-US")}
        icon={AlertTriangle}
        iconClassName="text-rose-500"
        description={
          metrics.failedRuns > 0
            ? `${failRate} fail rate (${metrics.failedRuns} failures)`
            : "Zero execution errors"
        }
        valueClassName={metrics.failedRuns > 0 ? "text-rose-600 dark:text-rose-400" : undefined}
      />
      <StatTile
        label="Total Items Scraped"
        value={metrics.totalItems.toLocaleString("en-US")}
        icon={Database}
        iconClassName="text-indigo-500"
        description="Total records extracted across all spiders"
      />
    </div>
  )
}
