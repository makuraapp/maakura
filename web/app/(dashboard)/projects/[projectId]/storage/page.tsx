import { notFound, redirect } from "next/navigation"
import { auth } from "@/auth"
import { getDefaultWorkspace, getWorkspaceMember, getProjectMember, getEffectivePermissions, hasPermission } from "@/lib/rbac"
import { Permissions } from "@/lib/rbac/permissions"
import { getProjectById } from "@/features/projects/queries/get-projects"
import { getStoragesByProject } from "@/features/storage/queries/get-storages"
import { ProjectHeader } from "@/features/projects/components/project-header"
import { ProjectTabs } from "@/features/projects/components/project-tabs"
import { StorageList } from "@/features/storage/components/storage-list"

interface StoragePageProps {
  params: Promise<{ projectId: string }>
}

export async function generateMetadata({ params }: StoragePageProps) {
  const { projectId } = await params
  const project = await getProjectById(projectId)
  return {
    title: project ? `Storage - ${project.name}` : "Storage",
  }
}

export default async function ProjectStoragePage({ params }: StoragePageProps) {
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

  if (!hasPermission(permissions, Permissions.STORAGE_VIEW)) redirect("/")

  const [project, storages] = await Promise.all([
    getProjectById(projectId),
    getStoragesByProject(projectId),
  ])

  if (!project) {
    notFound()
  }

  return (
    <div className="space-y-6 w-full">
      <ProjectHeader project={project} />

      <ProjectTabs projectId={projectId} />

      <StorageList projectId={project.id} storages={storages} />
    </div>
  )
}
