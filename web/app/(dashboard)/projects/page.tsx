import { redirect } from "next/navigation"
import { auth } from "@/auth"
import { getDefaultWorkspace, getWorkspaceMember, getWorkspacePermissions, hasPermission } from "@/lib/rbac"
import { Permissions } from "@/lib/rbac/permissions"
import { PageHeader } from "@/components/layout/page-header"
import { getProjects } from "@/features/projects/queries/get-projects"
import { ProjectsList } from "@/features/projects/components/projects-list"
import { ProjectActions } from "@/features/projects/components/project-actions"

export const dynamic = "force-dynamic"

export const metadata = {
  title: "Projects - Maakura",
}

export default async function ProjectsPage() {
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
  if (!hasPermission(permissions, Permissions.PROJECT_VIEW)) redirect("/")

  const projects = await getProjects()

  return (
    <div className="space-y-6">
      <PageHeader
        title="Spider Projects"
        description="Workspaces for organizing spider implementations, Docker deployments, and crawl schedules."
        actions={<ProjectActions />}
      />

      <ProjectsList projects={projects} />
    </div>
  )
}
