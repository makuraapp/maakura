import Link from "next/link"
import { redirect } from "next/navigation"
import { auth } from "@/auth"
import { PageHeader } from "@/components/layout/page-header"
import { MetricCards } from "@/features/dashboard/components/dashboard-metrics"
import { DashboardActions } from "@/features/dashboard/components/dashboard-actions"
import { getDashboardMetrics } from "@/features/dashboard/queries/get-dashboard-metrics"
import { getProjects } from "@/features/projects/queries/get-projects"
import { RunTableWithPolling } from "@/features/runs/components/run-table-with-polling"
import { EmptyState } from "@/components/shared/empty-state"
import { StatusBadge } from "@/components/shared/status-badge"
import { RelativeTime } from "@/components/shared/relative-time"
import { sectionHeader, tableShell } from "@/lib/ui-classes"
import { FolderGit2, ArrowRight } from "lucide-react"

export const dynamic = "force-dynamic"

export const metadata = {
  title: "Operations Dashboard - Maakura",
}

export default async function DashboardPage() {
  const session = await auth()
  if (!session?.user?.id) redirect("/login")

  const [metrics, projects] = await Promise.all([
    getDashboardMetrics(),
    getProjects(),
  ])

  return (
    <div className="space-y-6 w-full">
      <PageHeader
        title="Operations Dashboard"
        description="Monitor active Scrapy spiders, container queue state, and execution telemetry."
        actions={<DashboardActions />}
      />

      <MetricCards metrics={metrics} />

      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className={sectionHeader}>Recent Crawl Runs</h2>
            <p className="text-xs text-muted-foreground">
              Latest spider executions across all projects
            </p>
          </div>
        </div>
        <RunTableWithPolling
          runs={metrics.recentRuns}
          showProjectColumn={true}
          disablePagination
          emptyMessage="No spider executions recorded yet. Create a project and start a spider run."
        />
      </div>

      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className={sectionHeader}>Active Projects ({projects.length})</h2>
            <p className="text-xs text-muted-foreground">Quick access to spider workspaces</p>
          </div>
        </div>

        {projects.length === 0 ? (
          <EmptyState
            icon={FolderGit2}
            title="No projects configured"
            description="Create your first spider project to register Docker deployments and run Scrapy spiders."
          />
        ) : (
          <div className={`${tableShell} w-full`}>
            <div className="overflow-x-auto w-full">
              <table className="w-full text-xs text-left">
                <thead className="bg-muted/40 text-muted-foreground font-semibold border-b border-border">
                  <tr>
                    <th className="px-4 py-3">Project</th>
                    <th className="px-4 py-3">Provider</th>
                    <th className="px-4 py-3">Deployments</th>
                    <th className="px-4 py-3">Spiders</th>
                    <th className="px-4 py-3">Runs</th>
                    <th className="px-4 py-3">Active</th>
                    <th className="px-4 py-3">Last Run</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {projects.map((proj) => (
                    <tr key={proj.id} className="hover:bg-muted/20 transition-colors group">
                      <td className="px-4 py-3">
                        <Link href={`/projects/${proj.id}`} className="font-semibold text-foreground group-hover:text-primary hover:text-primary hover:underline transition-colors">
                          {proj.name}
                        </Link>
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">
                        {proj.provider === "zyte" ? "Zyte" : "Docker"}
                      </td>
                      <td className="px-4 py-3 font-mono text-muted-foreground">{proj.deploymentsCount}</td>
                      <td className="px-4 py-3 font-mono text-muted-foreground">{proj.crawlersCount ?? 0}</td>
                      <td className="px-4 py-3 font-mono text-muted-foreground">{proj.runsCount}</td>
                      <td className="px-4 py-3">
                        {proj.activeRunsCount > 0 ? (
                          <StatusBadge status="RUNNING" size="sm" />
                        ) : (
                          <span className="text-muted-foreground">-</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">
                        <RelativeTime date={proj.lastRunAt} fallback="Never" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
