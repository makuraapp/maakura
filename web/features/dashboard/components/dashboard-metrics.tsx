import type { DashboardMetrics } from "../queries/get-dashboard-metrics"
import { StatTile } from "@/components/shared/stat-tile"

export function MetricCards({ metrics }: { metrics: DashboardMetrics }) {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
      <StatTile label="Projects" value={metrics.totalProjects} />
      <StatTile
        label="Active Runs"
        value={metrics.activeRuns}
        valueClassName={metrics.activeRuns > 0 ? "text-emerald-500" : undefined}
      />
      <StatTile label="Queued" value={metrics.queuedRuns} />
      <StatTile label="Succeeded" value={metrics.succeededRuns} valueClassName="text-emerald-500" />
      <StatTile label="Failed" value={metrics.failedRuns} valueClassName="text-destructive" />
      <StatTile label="Items" value={metrics.totalItems.toLocaleString("en-US")} />
    </div>
  )
}
