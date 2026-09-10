import { notFound, redirect } from "next/navigation"
import Link from "next/link"
import { auth } from "@/auth"
import { getDefaultWorkspace, getWorkspaceMember, getProjectMember, getEffectivePermissions, hasPermission } from "@/lib/rbac"
import { Permissions } from "@/lib/rbac/permissions"
import { getProjectById } from "@/features/projects/queries/get-projects"
import { getSpidersByProject } from "@/features/spiders/queries/get-spiders"
import { getDeploymentsByProject } from "@/features/deployments/queries/get-deployments"
import { getStoragesByProject } from "@/features/storage/queries/get-storages"
import { ProjectHeader } from "@/features/projects/components/project-header"
import { ProjectTabs } from "@/features/projects/components/project-tabs"
import { CreateSpiderDialog } from "@/features/spiders/components/create-spider-dialog"
import { RunSpiderDialog } from "@/features/runs/components/run-spider-dialog"
import { SpiderCard } from "@/features/spiders/components/spider-card"
import { StatTile } from "@/components/shared/stat-tile"
import { EmptyState } from "@/components/shared/empty-state"
import { sectionHeader } from "@/lib/ui-classes"
import { ArrowRight, Bug, GitBranch, Cloud } from "lucide-react"
import { Badge } from "@/components/ui/badge"

export const dynamic = "force-dynamic"

interface ProjectOverviewPageProps {
  params: Promise<{ projectId: string }>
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

  const [project, spiders, deployments, storages] = await Promise.all([
    getProjectById(projectId),
    getSpidersByProject(projectId),
    getDeploymentsByProject(projectId),
    getStoragesByProject(projectId),
  ])

  if (!project) {
    notFound()
  }

  const enabledSpiders = spiders.filter((s) => s.enabled).length
  const isZyte = project.provider === "zyte" && Boolean(project.zyteProjectId)

  return (
    <div className="space-y-6 w-full">
      {/* Project Header with Project-Level Actions */}
      <ProjectHeader
        project={project}
        actionSlot={
          <div className="flex items-center gap-2">
            <CreateSpiderDialog projectId={projectId} triggerVariant="outline" />
            {spiders.length > 0 && (
              <RunSpiderDialog
                projectId={projectId}
                crawlers={spiders}
                deployments={deployments}
                storages={storages}
                triggerLabel="Run Spider"
              />
            )}
          </div>
        }
        backHref="/projects"
      />

      {/* Unified project sub-view tabs */}
      <ProjectTabs
        projectId={projectId}
        spidersCount={spiders.length}
      />

      {/* Project Stats Summary Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <StatTile
          label="Spiders"
          value={spiders.length}
        />

        <StatTile
          label="Enabled"
          value={enabledSpiders}
        />

        <StatTile
          label={isZyte ? "Cloud Infrastructure" : "GitHub Repository"}
          icon={isZyte ? Cloud : GitBranch}
          value={
            isZyte ? (
              <Badge variant="info">
                Zyte #{project.zyteProjectId}
              </Badge>
            ) : (
              project.githubRepositoryFullName || "Not connected"
            )
          }
        />

        <StatTile
          label="Storage Engine"
          value={storages.length > 0 ? storages[0].name : "PostgreSQL (Default)"}
        />
      </div>

      {/* Spiders Section — the core of a project */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className={sectionHeader}>
              <Bug className="size-4 text-primary" />
              <span>Spiders ({spiders.length})</span>
            </h2>
            <p className="text-xs text-muted-foreground">
              The actual crawlers of this project — runs, versions and schedules live on each spider.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <Link
              href={`/projects/${projectId}/spiders`}
              className="text-xs font-semibold text-primary hover:underline flex items-center gap-1"
            >
              <span>All Spiders</span>
              <ArrowRight className="size-3" />
            </Link>
          </div>
        </div>

        {spiders.length === 0 ? (
          <EmptyState
            icon={Bug}
            title="No spiders created yet"
            description="Spiders are the actual scrapers that extract data inside this project."
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {spiders.map((spider) => (
              <SpiderCard key={spider.id} spider={spider} projectId={projectId} />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
