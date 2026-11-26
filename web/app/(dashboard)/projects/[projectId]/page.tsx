import { notFound, redirect } from "next/navigation"
import Link from "next/link"
import { auth } from "@/auth"
import { getDefaultWorkspace, getWorkspaceMember, getProjectMember, getEffectivePermissions, hasPermission } from "@/lib/rbac"
import { Permissions } from "@/lib/rbac/permissions"
import { getProjectById } from "@/features/projects/queries/get-projects"
import { getSpidersByProject } from "@/features/spiders/queries/get-spiders"
import { getRuns } from "@/features/runs/queries/get-runs"
import { ProjectHeader } from "@/features/projects/components/project-header"
import { ProjectTabs } from "@/features/projects/components/project-tabs"
import { CreateSpiderDialog } from "@/features/spiders/components/create-spider-dialog"
import { RunTableWithPolling } from "@/features/runs/components/run-table-with-polling"
import { StatTile } from "@/components/shared/stat-tile"
import { sectionHeader } from "@/lib/ui-classes"
import { Bot, CheckCircle2, Play, Database, Activity } from "lucide-react"

export const dynamic = "force-dynamic"

interface ProjectOverviewPageProps {
  params: Promise<{ projectId: string }>
}

export async function generateMetadata({ params }: ProjectOverviewPageProps) {
  const { projectId } = await params
  const project = await getProjectById(projectId)
  return {
    title: project ? `${project.name} - Overview` : "Project Overview",
  }
}

export default async function ProjectOverviewPage({ params }: ProjectOverviewPageProps) {
  const { projectId } = await params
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

  const projectMember = await getProjectMember(projectId, session.user.id)
  const projectRole = projectMember?.role || null
  const permissions = getEffectivePermissions(workspaceRole, projectRole)

  if (!hasPermission(permissions, Permissions.PROJECT_VIEW)) redirect("/")

  const [project, spiders, runsData] = await Promise.all([
    getProjectById(projectId),
    getSpidersByProject(projectId),
    getRuns({ projectId, limit: 10 }),
  ])

  if (!project) {
    notFound()
  }

  const deployedSpiders = spiders.filter((s) => s.latestDeployment?.status === "READY").length
  const totalSpiders = spiders.length
  const runs = runsData.runs || []
  const totalRuns = runsData.total || spiders.reduce((acc, s) => acc + (s.runsCount || 0), 0)
  const totalItems = spiders.reduce((acc, s) => acc + (s.itemsCount || 0), 0)

  return (
    <div className="space-y-6 w-full">
      {/* Project Header */}
      <ProjectHeader
        project={project}
        actionSlot={<CreateSpiderDialog projectId={projectId} triggerVariant="default" />}
        backHref="/projects"
      />

      {/* Sub-view tabs */}
      <ProjectTabs
        projectId={projectId}
        spidersCount={spiders.length}
      />

      {/* ── Top KPI Stat Cards with Related Icons ── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatTile
          label="Total Spiders"
          value={totalSpiders}
          description={`${totalSpiders} registered spider${totalSpiders === 1 ? "" : "s"}`}
          icon={Bot}
          iconClassName="text-blue-500"
        />

        <StatTile
          label="Deployed Spiders"
          value={deployedSpiders}
          description={totalSpiders > 0 ? `${deployedSpiders} of ${totalSpiders} ready to run` : "No spiders yet"}
          icon={CheckCircle2}
          iconClassName="text-emerald-500"
          valueClassName={deployedSpiders > 0 ? "text-emerald-600 dark:text-emerald-400" : undefined}
        />

        <StatTile
          label="Total Crawl Runs"
          value={totalRuns.toLocaleString("en-US")}
          description="Historical spider executions"
          icon={Play}
          iconClassName="text-amber-500"
        />

        <StatTile
          label="Items Extracted"
          value={totalItems.toLocaleString("en-US")}
          description="Total records scraped"
          icon={Database}
          iconClassName="text-indigo-500"
        />
      </div>

      {/* ── Recent Crawl Runs ── */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className={sectionHeader}>
              <Activity className="size-4 text-primary" />
              <span>Recent Project Runs</span>
            </h2>
            <p className="text-xs text-muted-foreground">
              Live crawler executions, status telemetry, and extracted records
            </p>
          </div>
          <Link
            href={`/projects/${projectId}/spiders`}
            className="text-xs font-semibold text-primary hover:underline"
          >
            Manage Spiders ({spiders.length}) &rarr;
          </Link>
        </div>

        <RunTableWithPolling
          runs={runs}
          showProjectColumn={false}
          disablePagination
          emptyMessage="No spider executions recorded in this project yet."
        />
      </div>
    </div>
  )
}
