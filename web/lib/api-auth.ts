import { auth } from "@/auth"
import { NextResponse } from "next/server"
import { getDefaultWorkspace, getWorkspaceMember, getProjectMember, getWorkspacePermissions, getEffectivePermissions, hasPermission, type Permission } from "@/lib/rbac"

export async function getApiSession() {
  const session = await auth()
  if (!session?.user) return null
  return session
}

export async function requireApiAuth() {
  const session = await auth()
  if (!session?.user) {
    return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }), session: null }
  }
  return { error: null, session }
}

export async function requireApiPermission(permission: Permission, projectId?: string) {
  const { error, session } = await requireApiAuth()
  if (error) return { error, ctx: null }

  const userId = session!.user!.id!
  const workspace = await getDefaultWorkspace()
  if (!workspace) {
    return { error: NextResponse.json({ error: "No workspace" }, { status: 500 }), ctx: null }
  }

  let workspaceRole = "viewer"
  if (workspace.ownerId === userId) {
    workspaceRole = "super_admin"
  } else {
    const membership = await getWorkspaceMember(workspace.id, userId)
    if (!membership) {
      return { error: NextResponse.json({ error: "Not a member" }, { status: 403 }), ctx: null }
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
    return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }), ctx: null }
  }

  return {
    error: null,
    ctx: {
      user: { id: userId, name: session!.user!.name || "", email: session!.user!.email || "", role: workspaceRole },
      workspaceId: workspace.id,
      workspaceRole,
      projectRole,
      permissions,
    },
  }
}
