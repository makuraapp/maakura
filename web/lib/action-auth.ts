import { auth } from "@/auth"
import { getDefaultWorkspace, getWorkspaceMember, getProjectMember, getWorkspacePermissions, getEffectivePermissions, hasPermission, type Permission } from "@/lib/rbac"

export async function requireActionAuth() {
  const session = await auth()
  if (!session?.user) {
    return { error: "Unauthorized. Please sign in.", session: null, ctx: null }
  }
  return { error: null, session, ctx: null }
}

export async function requireActionPermission(permission: Permission, projectId?: string) {
  const { error, session } = await requireActionAuth()
  if (error) return { error, session: null, ctx: null }

  const userId = session!.user!.id!
  const workspace = await getDefaultWorkspace()
  if (!workspace) {
    return { error: "No workspace found", session: null, ctx: null }
  }

  let workspaceRole = "viewer"
  if (workspace.ownerId === userId) {
    workspaceRole = "super_admin"
  } else {
    const membership = await getWorkspaceMember(workspace.id, userId)
    if (!membership) {
      return { error: "Not a member of this workspace", session: null, ctx: null }
    }
    workspaceRole = membership.role
  }

  let projectRole: string | null = null
  if (projectId) {
    const pm = await getProjectMember(projectId, userId)
    projectRole = pm?.role || null
  }

  const permissions = projectId
    ? getEffectivePermissions(workspaceRole, projectRole)
    : getWorkspacePermissions(workspaceRole)

  if (!hasPermission(permissions, permission)) {
    return { error: "Insufficient permissions", session: null, ctx: null }
  }

  return {
    error: null,
    session,
    ctx: {
      user: { id: userId, name: session!.user!.name || "", email: session!.user!.email || "", role: workspaceRole },
      workspaceId: workspace.id,
      workspaceRole,
      projectRole,
      permissions,
    },
  }
}
