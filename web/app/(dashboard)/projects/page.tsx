import { redirect } from "next/navigation"
import { auth } from "@/auth"
import { getDefaultWorkspace, getWorkspaceMember, getWorkspacePermissions, hasPermission } from "@/lib/rbac"
import { Permissions } from "@/lib/rbac/permissions"
import { PageHeader } from "@/components/layout/page-header"
import { getProjects } from "@/features/projects/queries/get-projects"
import { ProjectCard } from "@/features/projects/components/project-card"
import { ProjectActions } from "@/features/projects/components/project-actions"
import { EmptyState } from "@/components/shared/empty-state"
import { FolderGit2 } from "lucide-react"

export const dynamic = "force-dynamic"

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
        title="Crawler Projects"
        description="Workspaces for organizing spider implementations, Docker deployments, and crawl schedules."
        actions={<ProjectActions />}
      />

      {projects.length === 0 ? (
        <EmptyState
          icon={FolderGit2}
          title="No projects found"
          description="Create your first crawler project to register Docker deployments and run Scrapy spiders."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {projects.map((project) => (
            <ProjectCard key={project.id} project={project} />
          ))}
        </div>
      )}
    </div>
  )
}
