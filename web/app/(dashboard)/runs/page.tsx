import { redirect } from "next/navigation"
import { auth } from "@/auth"
import { getDefaultWorkspace, getWorkspaceMember, getWorkspacePermissions, hasPermission } from "@/lib/rbac"
import { Permissions } from "@/lib/rbac/permissions"
import { PageHeader } from "@/components/layout/page-header"
import { StatTile } from "@/components/shared/stat-tile"
import { getRuns } from "@/features/runs/queries/get-runs"
import { getProjects } from "@/features/projects/queries/get-projects"
import { RunTableWithPolling } from "@/features/runs/components/run-table-with-polling"
import { Play, Activity, CheckCircle2, AlertTriangle, Database } from "lucide-react"

export const dynamic = "force-dynamic"

export const metadata = {
  title: "Runs",
}

export default async function RunsPage() {
  const session = await auth()
  if (!session?.user?.id) redirect("/login")

  const workspace = await getDefaultWorkspace()
  if (!workspace) redirect("/login")

  let workspaceRole = "viewer"
  if (workspace.ownerId === session.user.id) {
    workspaceRole = "super_admin"
  } else {
    const membership = await getWorkspaceMember(workspace.id, session.user.id)
    if (!membership) redirect("/")
    workspaceRole = membership.role
  }

  const permissions = getWorkspacePermissions(workspaceRole)
  if (!hasPermission(permissions, Permissions.RUN_VIEW)) redirect("/")

  const [{ runs }, projects] = await Promise.all([
    getRuns({ limit: 1000 }),
    getProjects(),
  ])

  const totalCrawls = runs.length
  const activeRunsCount = runs.filter((r) =>
    r.status === "QUEUED" || r.status === "STARTING" || r.status === "RUNNING"
  ).length
  const succeededCount = runs.filter((r) => r.status === "SUCCEEDED").length
  const failedCount = runs.filter((r) =>
    r.status === "FAILED" || r.status === "TIMEOUT" || r.status === "LOST" || r.status === "STARTUP_FAILED"
  ).length
  const totalFinished = succeededCount + failedCount
  const successRate = totalFinished > 0 ? Math.round((succeededCount / totalFinished) * 100) : 100
  const failRate = totalFinished > 0 ? Math.round((failedCount / totalFinished) * 100) : 0
  const totalItems = runs.reduce((acc, r) => acc + (r.itemsCount ?? r.itemCount ?? 0), 0)

  const projectOptions = projects.map((p) => ({
    id: p.id,
    name: p.name,
  }))

  return (
    <div className="space-y-6 w-full">
      <PageHeader
        title="Crawl Runs"
        description="Comprehensive execution history and real-time telemetry across all projects."
      />

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
        <StatTile
          label="Total Crawls"
          value={totalCrawls.toLocaleString("en-US")}
          icon={Play}
          iconClassName="text-primary"
          description="All recorded executions"
        />
        <StatTile
          label="Active Runs"
          value={activeRunsCount}
          icon={Activity}
          iconClassName="text-emerald-500"
          description={
            activeRunsCount > 0
              ? `${activeRunsCount} active crawler${activeRunsCount === 1 ? "" : "s"}`
              : "No active crawler runs"
          }
          valueClassName={activeRunsCount > 0 ? "text-emerald-600 dark:text-emerald-400" : undefined}
        />
        <StatTile
          label="Succeeded"
          value={succeededCount.toLocaleString("en-US")}
          icon={CheckCircle2}
          iconClassName="text-emerald-500"
          description={`${successRate}% completion rate`}
          valueClassName="text-emerald-600 dark:text-emerald-400"
        />
        <StatTile
          label="Failed"
          value={failedCount.toLocaleString("en-US")}
          icon={AlertTriangle}
          iconClassName="text-rose-500"
          description={`${failRate}% failure rate`}
          valueClassName={failedCount > 0 ? "text-rose-600 dark:text-rose-400" : undefined}
        />
        <StatTile
          label="Items Scraped"
          value={totalItems.toLocaleString("en-US")}
          icon={Database}
          iconClassName="text-blue-500"
          description="Total records extracted"
        />
      </div>

      <div className="space-y-4">
        <RunTableWithPolling
          runs={runs}
          projects={projectOptions}
          showProjectColumn={true}
          showSpiderColumn={true}
          showProjectFilter={true}
          showTimeFilter={true}
          defaultPageSize={25}
          pageSizeOptions={[10, 25, 50, 100]}
          emptyMessage="No crawl runs found matching your filter criteria."
        />
      </div>
    </div>
  )
}
