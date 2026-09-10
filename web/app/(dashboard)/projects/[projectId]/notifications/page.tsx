import { notFound, redirect } from "next/navigation"
import { auth } from "@/auth"
import { getDefaultWorkspace, getWorkspaceMember, getProjectMember, getEffectivePermissions, hasPermission } from "@/lib/rbac"
import { Permissions } from "@/lib/rbac/permissions"
import { getProjectById } from "@/features/projects/queries/get-projects"
import { ProjectHeader } from "@/features/projects/components/project-header"
import { ProjectTabs } from "@/features/projects/components/project-tabs"
import { ProjectNotificationsForm } from "@/features/projects/components/project-notifications-form"

export const dynamic = "force-dynamic"

interface ProjectNotificationsPageProps {
  params: Promise<{ projectId: string }>
}

export default async function ProjectNotificationsPage({ params }: ProjectNotificationsPageProps) {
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

  const project = await getProjectById(projectId)

  if (!project) {
    notFound()
  }

  return (
    <div className="space-y-6">
      <ProjectHeader project={project} />

      <ProjectTabs projectId={projectId} />

      <ProjectNotificationsForm projectId={projectId} />
    </div>
  )
}
