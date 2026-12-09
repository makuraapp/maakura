import { notFound, redirect } from "next/navigation"
import { auth } from "@/auth"
import { getDefaultWorkspace, getWorkspaceMember, getProjectMember, getEffectivePermissions, hasPermission } from "@/lib/rbac"
import { Permissions } from "@/lib/rbac/permissions"
import { getProjectById } from "@/features/projects/queries/get-projects"
import { ProjectHeader } from "@/features/projects/components/project-header"
import { ProjectTabs } from "@/features/projects/components/project-tabs"
import { ProjectSettingsForm } from "@/features/projects/components/project-settings-form"

export const dynamic = "force-dynamic"

interface ProjectSettingsPageProps {
  params: Promise<{ projectId: string }>
}

export async function generateMetadata({ params }: ProjectSettingsPageProps) {
  const { projectId } = await params
  const project = await getProjectById(projectId)
  return {
    title: project ? `Settings - ${project.name}` : "Settings",
  }
}

export default async function ProjectSettingsPage({ params }: ProjectSettingsPageProps) {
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

  if (!hasPermission(permissions, Permissions.PROJECT_UPDATE)) redirect("/")

  const project = await getProjectById(projectId)

  if (!project) {
    notFound()
  }

  return (
    <div className="space-y-6 w-full">
      <ProjectHeader project={project} />

      <ProjectTabs projectId={projectId} />

      <div className="space-y-3">
        <div>
          <h2 className="text-base font-semibold text-foreground tracking-tight">
            Project Settings
          </h2>
          <p className="text-sm text-muted-foreground">
            Manage project parameters and resource access
          </p>
        </div>

        <ProjectSettingsForm project={project} />
      </div>
    </div>
  )
}
