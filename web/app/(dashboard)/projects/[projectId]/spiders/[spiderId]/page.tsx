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
import { SpiderNotificationsView } from "@/features/spiders/components/spider-notifications-view"
import { SpiderTabs } from "@/features/spiders/components/spider-tabs"
import { QaPage } from "@/features/qa/components/qa-page"
import { SchedulesView } from "@/features/schedules/components/schedules-view"
import { ZyteSchedulesView } from "@/features/schedules/components/zyte-schedules-view"
import { RunSpiderDialog } from "@/features/runs/components/run-spider-dialog"
import { RunTableWithPolling } from "@/features/runs/components/run-table-with-polling"
import { DeploymentTable } from "@/features/deployments/components/deployment-table"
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

export async function generateMetadata({ params }: SpiderDetailPageProps) {
  const { projectId, spiderId } = await params
  const [project, spider] = await Promise.all([
    getProjectById(projectId),
    getSpiderById(spiderId),
  ])
  return {
    title: spider ? `${spider.name} - ${project?.name || "Project"}` : "Spider Details",
  }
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
    getRuns({ projectId, spiderName: spider.spiderName, limit: 100 }),
    getDeployments(projectId),
    getSchedulesBySpider(projectId, spider.spiderName),
  ])

  // Filter deployments strictly for this spider
  const spiderDeployments = allDeployments.filter(
    (d) => d.crawlerId === spider.id || d.spiderName === spider.spiderName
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
            {!isZyte && (
              <DeploySpiderButton
                key={`deploy-${spider.id}-${latestSpiderDeployment?.id ?? "none"}`}
                crawlerId={spider.id}
                projectId={projectId}
                spiderName={spider.spiderName}
                variant="outline"
              />
            )}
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

      {/* Tabs Layout for Spider Sub-Views */}
      <SpiderTabs
        projectId={projectId}
        spiderId={spider.id}
        defaultTab={tab}
        runsCount={runs.length}
        deploymentsCount={spiderDeployments.length}
        schedulesCount={spiderSchedules.length}
        overviewContent={
          <>
            {/* Spider High-Level Summary Metrics */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
              <StatTile
                label="Active Version"
                value={
                  <span className="text-sm font-semibold truncate block">
                    {latestSpiderDeployment?.version || (activeDeployment ? "v-latest" : isZyte ? "Zyte Cloud" : "None")}
                  </span>
                }
                description="Deployed container tag"
                icon={Layers}
                iconClassName="text-blue-500"
              />

              <StatTile
                label="Last Executed"
                value={<span className="text-sm font-semibold"><RelativeTime date={spider.lastRun?.startedAt} fallback="Never" /></span>}
                description={spider.lastRun?.status ? `Status: ${spider.lastRun.status}` : "No runs recorded"}
                icon={Clock}
                iconClassName="text-amber-500"
              />

              <StatTile
                label="Total Runs"
                value={spider.runsCount ?? 0}
                description="Lifetime spider executions"
                icon={Play}
                iconClassName="text-emerald-500"
              />

              <StatTile
                label="Items Scraped"
                value={(spider.itemsCount ?? 0).toLocaleString("en-US")}
                description="Total harvested records"
                icon={Database}
                iconClassName="text-indigo-500"
              />

              <StatTile
                label="Schedule"
                value={<span className="text-xs font-mono">{spider.schedule?.enabled ? spider.schedule.cron : "Disabled"}</span>}
                description={spider.schedule?.enabled ? "Automated periodic crawl" : "Manual trigger only"}
                icon={Calendar}
                iconClassName="text-purple-500"
              />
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

            {!isZyte && isLatestBuilding && latestSpiderDeployment && (
              <div className="rounded-md border border-amber-500/25 bg-amber-500/5 p-3.5 text-xs">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="p-2 rounded-md bg-amber-500/15 text-amber-600 dark:text-amber-400 shrink-0">
                      <Loader2 className="size-4 animate-spin" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-foreground text-sm">
                          Deploying {spider.name}
                        </span>
                        <Badge variant="outline" className="text-[11px] font-mono border-amber-500/40 text-amber-600 dark:text-amber-400 bg-amber-500/10">
                          {latestSpiderDeployment.status}
                        </Badge>
                      </div>
                      <p className="text-muted-foreground mt-0.5 text-xs truncate">
                        Building container image
                        {latestSpiderDeployment.gitBranch ? ` from branch ${latestSpiderDeployment.gitBranch}` : ""}
                        {latestSpiderDeployment.gitCommit ? ` (${String(latestSpiderDeployment.gitCommit).slice(0, 7)})` : ""}...
                      </p>
                    </div>
                  </div>

                  <Link
                    href={`/projects/${projectId}/deployments/${latestSpiderDeployment.id}`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-foreground hover:text-foreground bg-background border border-border rounded-md shadow-2xs hover:bg-accent shrink-0 transition-colors"
                  >
                    <span>View Build & Logs</span>
                    <ArrowRight className="size-3.5" />
                  </Link>
                </div>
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
                  <span>All Executions</span>
                  <ArrowRight className="size-3" />
                </Link>
              </div>

              <RunTableWithPolling
                runs={runs.slice(0, 5)}
                showProjectColumn={false}
                showSpiderColumn={false}
                hideFilters
                disablePagination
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
              showSpiderColumn={false}
              defaultPageSize={10}
              pageSizeOptions={[10, 20, 50]}
              emptyMessage={`No runs found for ${spider.name}.`}
            />
          </>
        }
        schedulesContent={
          isZyte ? (
            <ZyteSchedulesView
              projectId={projectId}
              zyteProjectId={project.zyteProjectId!}
              crawlers={[{ spiderName: spider.spiderName, name: spider.name }]}
            />
          ) : (
            <SchedulesView
              projectId={projectId}
              schedules={spiderSchedules}
              crawlers={[{ spiderName: spider.spiderName, name: spider.name }]}
              spiderName={spider.spiderName}
            />
          )
        }
        notificationsContent={
          <SpiderNotificationsView
            projectId={projectId}
            spider={spider}
          />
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
          />
        }
        qaContent={
          <QaPage spiderId={spider.id} />
        }
      />
    </div>
  )
}
