import { notFound, redirect } from "next/navigation"
import Link from "next/link"
import { auth } from "@/auth"
import { getDefaultWorkspace, getWorkspaceMember, getProjectMember, getEffectivePermissions, hasPermission } from "@/lib/rbac"
import { Permissions } from "@/lib/rbac/permissions"
import {
  Bug,
  Play,
  Layers,
  Clock,
  Calendar,
  CheckCircle2,
  FileText,
  Activity,
  History,
  ArrowRight,
  Database,
  Shield,
  RotateCw,
  Loader2,
} from "lucide-react"

import { getProjectById } from "@/features/projects/queries/get-projects"
import { getSpiderById } from "@/features/spiders/queries/get-spiders"
import { getDeployments } from "@/features/deployments/queries/get-deployments"
import { getRuns } from "@/features/runs/queries/get-runs"
import { getStoragesByProject } from "@/features/storage/queries/get-storages"
import { getSchedulesBySpider } from "@/features/schedules/queries/get-schedules"
import { SpiderHeader } from "@/features/spiders/components/spider-header"
import { SpiderSettingsView } from "@/features/spiders/components/spider-settings-view"
import { SpiderTabs } from "@/features/spiders/components/spider-tabs"
import { QaPage } from "@/features/qa/components/qa-page"
import { RunSpiderDialog } from "@/features/runs/components/run-spider-dialog"
import { RunTableWithPolling } from "@/features/runs/components/run-table-with-polling"
import { DeploymentTable } from "@/features/deployments/components/deployment-table"
import { DeploymentBuildLogs } from "@/features/deployments/components/deployment-build-logs"
import { DeploySpiderButton } from "@/features/spiders/components/deploy-spider-button"
import { Badge } from "@/components/ui/badge"
import { CopyButton } from "@/components/shared/copy-button"
import { RelativeTime } from "@/components/shared/relative-time"
import { StatTile } from "@/components/shared/stat-tile"
import { sectionHeader } from "@/lib/ui-classes"
import { getStatusPillStyle } from "@/lib/status-styles"
import { cn, formatRelativeTime, truncateId } from "@/lib/utils"

export const dynamic = "force-dynamic"

interface SpiderDetailPageProps {
  params: Promise<{ projectId: string; spiderId: string }>
  searchParams?: Promise<{ tab?: string }>
}

export default async function SpiderDetailPage({ params, searchParams }: SpiderDetailPageProps) {
  const { projectId, spiderId } = await params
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

  if (!hasPermission(permissions, Permissions.SPIDER_VIEW)) redirect("/")

  const { tab = "overview" } = (await searchParams) || {}

  const [project, spider, storages] = await Promise.all([
    getProjectById(projectId),
    getSpiderById(spiderId, projectId),
    getStoragesByProject(projectId),
  ])

  if (!project || !spider) {
    notFound()
  }

  const [{ runs }, allDeployments, spiderSchedules] = await Promise.all([
    getRuns({ projectId, spiderName: spider.spiderName, limit: 15 }),
    getDeployments(projectId),
    getSchedulesBySpider(projectId, spider.spiderName),
  ])

  // Filter deployments for this spider or project-wide
  const spiderDeployments = allDeployments.filter(
    (d) => d.crawlerId === spider.id || d.spiderName === spider.spiderName || !d.crawlerId
  )

  const activeDeployment = spider.latestDeployment

  // Most recent deployment covering ALL build states (READY/BUILDING/FAILED/QUEUED)
  const latestSpiderDeployment =
    spiderDeployments.length > 0 ? spiderDeployments[0] : null
  const isLatestBuilding = latestSpiderDeployment
    ? ["QUEUED", "CLONING", "BUILDING", "STORING"].includes(latestSpiderDeployment.status)
    : false
  const isLatestFailed = latestSpiderDeployment?.status === "FAILED"

  const isZyte = project.provider === "zyte" && Boolean(project.zyteProjectId)

  return (
    <div className="space-y-6 w-full">
      {/* Spider Header with Breadcrumbs and Quick Actions */}
      <SpiderHeader
        spider={spider}
        project={project}
        backHref={`/projects/${projectId}/spiders`}
        actionSlot={
          <div className="flex items-center gap-2">
            <RunSpiderDialog
              projectId={projectId}
              deployments={spiderDeployments}
              crawlers={[spider]}
              storages={storages}
              defaultSpiderName={spider.spiderName}
            />
          </div>
        }
      />

      {/* Spider High-Level Summary Metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
        <StatTile
          label="Active Version"
          value={latestSpiderDeployment?.version || (activeDeployment ? "v-latest" : isZyte ? "Zyte Cloud" : "None")}
        />

        <StatTile
          label="Last Executed"
          value={<span className="text-sm"><RelativeTime date={spider.lastRun?.startedAt} fallback="Never" /></span>}
        />

        <StatTile
          label="Total Runs"
          value={spider.runsCount ?? 0}
        />

        <StatTile
          label="Items Scraped"
          value={(spider.itemsCount ?? 0).toLocaleString("en-US")}
        />

        <StatTile
          label="Schedule"
          className="col-span-2 sm:col-span-1"
          value={<span className="text-xs">{spider.schedule?.enabled ? spider.schedule.cron : "Disabled"}</span>}
        />
      </div>

      {/* Tabs Layout for Spider Sub-Views */}
      <SpiderTabs
        projectId={projectId}
        spiderId={spider.id}
        defaultTab={tab}
        runsCount={runs.length}
        deploymentsCount={spiderDeployments.length}
        overviewContent={
          <>
            <div className="p-5 rounded-sm border border-border bg-card flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <h3 className={sectionHeader}>
                    {latestSpiderDeployment ? (
                      <span className="font-mono">{latestSpiderDeployment.version}</span>
                    ) : isZyte ? (
                      <span className="font-mono">Zyte Scrapy Cloud</span>
                    ) : (
                      "Current Active Version"
                    )}
                  </h3>
                  {(latestSpiderDeployment || isZyte) && (
                    <Badge
                      variant="outline"
                      className={cn(
                        "text-xs capitalize font-semibold px-2 py-0.5",
                        getStatusPillStyle(latestSpiderDeployment?.status || "READY").bgClass,
                        getStatusPillStyle(latestSpiderDeployment?.status || "READY").textClass,
                        getStatusPillStyle(latestSpiderDeployment?.status || "READY").borderClass
                      )}
                    >
                      {latestSpiderDeployment?.status || "READY"}
                    </Badge>
                  )}
                </div>
                <p className="text-xs text-muted-foreground font-mono">
                  {isZyte ? (
                    <span>Platform: Zyte Scrapy Cloud · Stack: {latestSpiderDeployment?.image || "scrapy:2.11"}</span>
                  ) : latestSpiderDeployment ? (
                    <>
                      <span>Image: {latestSpiderDeployment.image}</span>
                      {latestSpiderDeployment.gitCommit && (
                        <span> · Commit: {latestSpiderDeployment.gitCommit.slice(0, 7)}</span>
                      )}
                    </>
                  ) : (
                    "No deployment built yet for this spider."
                  )}
                </p>
              </div>

              {!isZyte && (
                <div className="flex flex-wrap items-center gap-2">
                  <DeploySpiderButton
                    key={`deploy-${spider.id}-${latestSpiderDeployment?.id ?? "none"}`}
                    crawlerId={spider.id}
                    projectId={projectId}
                    spiderName={spider.spiderName}
                    variant="outline"
                  />
                </div>
              )}
            </div>

            {/* Latest build status / error alert */}
            {!isZyte && latestSpiderDeployment && isLatestFailed && latestSpiderDeployment.error && (
              <div className="p-4 rounded-sm border border-destructive/30 bg-destructive/10 text-destructive space-y-3">
                <div className="flex items-center gap-2 font-semibold text-sm">
                  <Bug className="size-4" />
                  <span>Build Failure</span>
                </div>
                <pre className="font-mono text-xs whitespace-pre-wrap leading-relaxed opacity-90">
                  {latestSpiderDeployment.error}
                </pre>
                <div>
                  <DeploySpiderButton
                    key={`retry-${latestSpiderDeployment.id}`}
                    crawlerId={spider.id}
                    projectId={projectId}
                    spiderName={spider.spiderName}
                  />
                </div>
              </div>
            )}

            {!isZyte && isLatestBuilding && (
              <div className="space-y-3">
                <div className="p-3.5 rounded-sm border border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400 text-xs flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Loader2 className="size-3.5 animate-spin" />
                    <span>
                      Deployment build in progress ({latestSpiderDeployment?.status}). Streaming live logs...
                    </span>
                  </div>
                  {latestSpiderDeployment && (
                    <Link
                      href={`/projects/${projectId}/deployments/${latestSpiderDeployment.id}`}
                      className="font-semibold underline hover:no-underline"
                    >
                      View Details →
                    </Link>
                  )}
                </div>

                {latestSpiderDeployment && (
                  <DeploymentBuildLogs
                    deploymentId={latestSpiderDeployment.id}
                    projectId={projectId}
                    initialLogs={latestSpiderDeployment.buildLogs}
                    initialStatus={latestSpiderDeployment.status}
                    maxHeight="max-h-56"
                  />
                )}
              </div>
            )}

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className={sectionHeader}>
                    <Play className="size-4 text-primary" />
                    <span>Recent Executions</span>
                  </h3>
                  <p className="text-xs text-muted-foreground">Latest crawl runs for this spider</p>
                </div>
                <Link
                  href={`/projects/${projectId}/spiders/${spider.id}?tab=runs`}
                  className="text-xs font-semibold text-primary hover:underline flex items-center gap-1"
                >
                  <span>All Runs</span>
                  <ArrowRight className="size-3" />
                </Link>
              </div>

              <RunTableWithPolling
                runs={runs.slice(0, 5)}
                showProjectColumn={false}
                emptyMessage={`No runs executed yet for ${spider.name}.`}
              />
            </div>

            <div className="space-y-3 pt-4 border-t border-border">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className={sectionHeader}>
                    <Layers className="size-4 text-primary" />
                    <span>Recent Spider Versions</span>
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    {isZyte ? "Cloud deployments and packages for this scraper" : "Immutable Docker builds for this scraper"}
                  </p>
                </div>
                <Link
                  href={`/projects/${projectId}/spiders/${spider.id}?tab=deployments`}
                  className="text-xs font-semibold text-primary hover:underline flex items-center gap-1"
                >
                  <span>All Versions</span>
                  <ArrowRight className="size-3" />
                </Link>
              </div>

              <DeploymentTable
                deployments={spiderDeployments.slice(0, 5)}
                projectId={projectId}
              />
            </div>
          </>
        }
        runsContent={
          <>
            <div className="flex items-center justify-between">
              <div>
                <h3 className={sectionHeader}>Execution History</h3>
                <p className="text-xs text-muted-foreground">Complete log of all runs for {spider.name}</p>
              </div>
            </div>

            <RunTableWithPolling
              runs={runs}
              showProjectColumn={false}
              defaultPageSize={10}
              pageSizeOptions={[10, 20, 50]}
              emptyMessage={`No runs found for ${spider.name}.`}
            />
          </>
        }
        deploymentsContent={
          <>
            <div>
              <h3 className={sectionHeader}>Spider Versions</h3>
              <p className="text-xs text-muted-foreground">
                {isZyte
                  ? "Code packages and deployments on Zyte Scrapy Cloud."
                  : "Immutable Docker images built from git pushes for this scraper."}
              </p>
            </div>

            <DeploymentTable
              deployments={spiderDeployments}
              projectId={projectId}
            />
          </>
        }
        settingsContent={
          <SpiderSettingsView
            spider={spider}
            projectId={projectId}
            schedules={spiderSchedules}
          />
        }
        qaContent={
          <QaPage spiderId={spider.id} />
        }
      />
    </div>
  )
}
