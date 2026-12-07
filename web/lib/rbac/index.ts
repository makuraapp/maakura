/**
 * Server-side authorization functions.
 * Imports from ./permissions.ts (client-safe) and adds DB-dependent helpers.
 */
import { cache } from "react"
import { auth } from "@/auth"
import { db } from "@/lib/prisma"
import { redirect } from "next/navigation"
import {
  Permissions,
  RolePermissions,
  getWorkspacePermissions as _getWorkspacePermissions,
  getEffectivePermissions as _getEffectivePermissions,
  hasPermission as _hasPermission,
  type Permission,
} from "./permissions"

// Re-export everything from permissions.ts so existing `import { Permissions } from "@/lib/rbac"` still works
export { Permissions, RolePermissions, type Permission }
export { getWorkspacePermissions, getEffectivePermissions, hasPermission } from "./permissions"

export interface AuthUser {
  id: string
  name: string
  email: string
  role: string
}

export interface WorkspaceContext {
  workspaceId: string
  role: string
  permissions: Permission[]
}

export interface ProjectContext {
  projectId: string
  workspaceRole: string
  projectRole: string | null
  permissions: Permission[]
}

const globalForRbac = globalThis as unknown as {
  __maakuraDefaultWorkspace?: {
    value: { id: string; name: string; slug: string; ownerId: string } | null
    expiresAt: number
  }
}

export async function getDefaultWorkspace(): Promise<{ id: string; name: string; slug: string; ownerId: string } | null> {
  const now = Date.now()
  const cached = globalForRbac.__maakuraDefaultWorkspace
  if (cached && cached.expiresAt > now) {
    return cached.value
  }

  const rows = await db.sql<{ id: string; name: string; slug: string; owner_id: string }>`
    SELECT id, name, slug, owner_id FROM workspaces LIMIT 1
  `
  const value = rows[0]
    ? { id: rows[0].id, name: rows[0].name, slug: rows[0].slug, ownerId: rows[0].owner_id }
    : null

  if (value) {
    globalForRbac.__maakuraDefaultWorkspace = { value, expiresAt: now + 60_000 }
  }
  return value
}

export const getWorkspaceMember = cache(
  async (workspaceId: string, userId: string): Promise<{ role: string } | null> => {
    const rows = await db.sql<{ role: string }>`
      SELECT role FROM workspace_members WHERE workspace_id = ${workspaceId}::uuid AND user_id = ${userId}::uuid LIMIT 1
    `
    return rows[0] || null
  }
)

export const getProjectMember = cache(
  async (projectId: string, userId: string): Promise<{ role: string } | null> => {
    const rows = await db.sql<{ role: string }>`
      SELECT role FROM project_members WHERE project_id = ${projectId}::uuid AND user_id = ${userId}::uuid LIMIT 1
    `
    return rows[0] || null
  }
)

export async function requireAuth() {
  const session = await auth()
  if (!session?.user) {
    redirect("/login")
  }
  return session
}

export async function requireWorkspacePermission(permission: Permission): Promise<WorkspaceContext & { user: AuthUser }> {
  const session = await requireAuth()
  const user = session.user!
  const userId = user.id as string

  const workspace = await getDefaultWorkspace()
  if (!workspace) {
    throw new Error("No workspace found")
  }

  if (workspace.ownerId === userId) {
    return {
      user: { id: userId, name: user.name || "", email: user.email || "", role: "super_admin" },
      workspaceId: workspace.id,
      role: "super_admin",
      permissions: RolePermissions.super_admin,
    }
  }

  const membership = await getWorkspaceMember(workspace.id, userId)
  if (!membership) {
    throw new Error("Not a member of this workspace")
  }

  const permissions = _getWorkspacePermissions(membership.role)
  if (!_hasPermission(permissions, permission)) {
    throw new Error(`Insufficient permissions: requires ${permission}`)
  }

  return {
    user: { id: userId, name: user.name || "", email: user.email || "", role: membership.role },
    workspaceId: workspace.id,
    role: membership.role,
    permissions,
  }
}

export async function requireProjectPermission(projectId: string, permission: Permission): Promise<ProjectContext & { user: AuthUser }> {
  const session = await requireAuth()
  const user = session.user!
  const userId = user.id as string

  const workspace = await getDefaultWorkspace()
  if (!workspace) {
    throw new Error("No workspace found")
  }

  let workspaceRole = "viewer"
  if (workspace.ownerId === userId) {
    workspaceRole = "super_admin"
  } else {
    const membership = await getWorkspaceMember(workspace.id, userId)
    if (!membership) {
      throw new Error("Not a member of this workspace")
    }
    workspaceRole = membership.role
  }

  const projectMembership = await getProjectMember(projectId, userId)
  const projectRole = projectMembership?.role || null

  const permissions = _getEffectivePermissions(workspaceRole, projectRole)
  if (!_hasPermission(permissions, permission)) {
    throw new Error(`Insufficient permissions: requires ${permission}`)
  }

  return {
    user: { id: userId, name: user.name || "", email: user.email || "", role: workspaceRole },
    projectId,
    workspaceRole,
    projectRole,
    permissions,
  }
}

export async function checkWorkspacePermission(permission: Permission): Promise<(WorkspaceContext & { user: AuthUser }) | null> {
  try {
    return await requireWorkspacePermission(permission)
  } catch {
    return null
  }
}

export async function checkProjectPermission(projectId: string, permission: Permission): Promise<(ProjectContext & { user: AuthUser }) | null> {
  try {
    return await requireProjectPermission(projectId, permission)
  } catch {
    return null
  }
}

export async function auditLog(data: {
  actorId?: string
  actorEmail?: string
  action: string
  resourceType: string
  resourceId?: string
  resourceName?: string
  metadata?: Record<string, unknown>
  ipAddress?: string
}) {
  try {
    await db.sql`
      INSERT INTO audit_log (actor_id, actor_email, action, resource_type, resource_id, resource_name, metadata, ip_address)
      VALUES (${data.actorId || null}, ${data.actorEmail || null}, ${data.action}, ${data.resourceType}, ${data.resourceId || null}, ${data.resourceName || null}, ${JSON.stringify(data.metadata || {})}, ${data.ipAddress || null})
    `
  } catch (err) {
    console.error("[AuditLog] Failed to write audit log:", err)
  }
}
