import { notFound, redirect } from "next/navigation"
import { auth } from "@/auth"
import { getDefaultWorkspace, getWorkspaceMember, getProjectMember, getEffectivePermissions, hasPermission } from "@/lib/rbac"
import { Permissions } from "@/lib/rbac/permissions"
import { getProjectById } from "@/features/projects/queries/get-projects"
import { getSpidersByProject } from "@/features/spiders/queries/get-spiders"
import { getSchedulesByProject } from "@/features/schedules/queries/get-schedules"
import { ProjectHeader } from "@/features/projects/components/project-header"
import { ProjectTabs } from "@/features/projects/components/project-tabs"
import { ZyteSchedulesView } from "@/features/schedules/components/zyte-schedules-view"
import { SchedulesView } from "@/features/schedules/components/schedules-view"

export const dynamic = "force-dynamic"

interface SchedulesPageProps {
  params: Promise<{ projectId: string }>
}

export default async function ProjectSchedulesPage({ params }: SchedulesPageProps) {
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

  if (!hasPermission(permissions, Permissions.SCHEDULE_VIEW)) redirect("/")

  const [project, spiders, schedules] = await Promise.all([
    getProjectById(projectId),
    getSpidersByProject(projectId),
    getSchedulesByProject(projectId),
  ])

  if (!project) {
    notFound()
  }

  const isZyte = project.provider === "zyte" && Boolean(project.zyteProjectId)
  const crawlers = spiders.map((s) => ({ spiderName: s.spiderName, name: s.name }))

  return (
    <div className="space-y-6">
      <ProjectHeader project={project} />

      <ProjectTabs projectId={projectId} spidersCount={spiders.length} />

      {isZyte ? (
        <ZyteSchedulesView
          projectId={projectId}
          zyteProjectId={project.zyteProjectId!}
          crawlers={crawlers}
        />
      ) : (
        <SchedulesView
          projectId={projectId}
          schedules={schedules}
          crawlers={crawlers}
        />
      )}
    </div>
  )
}
