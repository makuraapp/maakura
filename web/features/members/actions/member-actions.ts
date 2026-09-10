"use server"

import { revalidatePath } from "next/cache"
import { db } from "@/lib/prisma"
import { requireActionPermission } from "@/lib/action-auth"
import { Permissions, auditLog } from "@/lib/rbac"

export async function getWorkspaceMembers() {
  const { error, ctx } = await requireActionPermission(Permissions.MEMBER_VIEW)
  if (error || !ctx) return { success: false, error, data: { members: [], owner: null } }

  const members = await db.sql`
    SELECT wm.id, wm.user_id, wm.role, wm.created_at, wm.updated_at,
           u.name as user_name, u.email as user_email
    FROM workspace_members wm
    JOIN users u ON u.id = wm.user_id
    ORDER BY wm.created_at ASC
  `

  const [workspace] = await db.sql`SELECT owner_id FROM workspaces LIMIT 1`
  const owner = workspace
    ? await db.sql`SELECT id, name, email FROM users WHERE id = ${workspace.owner_id}::uuid`
    : []

  return {
    success: true,
    data: {
      members,
      owner: owner[0] || null,
    },
  }
}

export async function addWorkspaceMember(email: string, role: string) {
  const { error, ctx } = await requireActionPermission(Permissions.MEMBER_INVITE)
  if (error || !ctx) return { success: false, error }

  // Only super admins can assign super_admin role
  if (role === "super_admin" && ctx.user.role !== "super_admin") {
    return { success: false, error: "Only Super Admins can assign the Super Admin role" }
  }

  const [user] = await db.sql`SELECT id, name, email FROM users WHERE email = ${email.toLowerCase().trim()} LIMIT 1`
  if (!user) return { success: false, error: `No user found with email "${email}"` }

  const [workspace] = await db.sql`SELECT id FROM workspaces LIMIT 1`
  if (!workspace) return { success: false, error: "No workspace found" }

  const [existing] = await db.sql`SELECT id FROM workspace_members WHERE workspace_id = ${workspace.id}::uuid AND user_id = ${user.id}::uuid`
  if (existing) return { success: false, error: "User is already a member" }

  await db.sql`INSERT INTO workspace_members (workspace_id, user_id, role) VALUES (${workspace.id}::uuid, ${user.id}::uuid, ${role})`

  await auditLog({
    actorId: ctx.user.id,
    actorEmail: ctx.user.email,
    action: "member.invited",
    resourceType: "workspace_member",
    resourceName: user.email,
    metadata: { role },
  })

  try {
    revalidatePath("/settings/members")
    revalidatePath("/users")
  } catch {}

  return { success: true }
}

export async function updateMemberRole(memberId: string, newRole: string) {
  const { error, ctx } = await requireActionPermission(Permissions.MEMBER_UPDATE_ROLE)
  if (error || !ctx) return { success: false, error }

  // Only super admins can assign super_admin role
  if (newRole === "super_admin" && ctx.user.role !== "super_admin") {
    return { success: false, error: "Only Super Admins can assign the Super Admin role" }
  }

  const [member] = await db.sql`SELECT user_id, role FROM workspace_members WHERE id = ${memberId}::uuid`
  if (!member) return { success: false, error: "Member not found" }

  // Admins cannot change super admin's role
  if (member.role === "super_admin" && ctx.user.role !== "super_admin") {
    return { success: false, error: "Only Super Admins can change a Super Admin's role" }
  }

  // Check if target is workspace owner
  const [workspace] = await db.sql`SELECT owner_id FROM workspaces LIMIT 1`
  if (workspace?.owner_id === member.user_id) return { success: false, error: "Cannot change the workspace owner's role" }

  await db.sql`UPDATE workspace_members SET role = ${newRole}, updated_at = NOW() WHERE id = ${memberId}::uuid`

  await auditLog({
    actorId: ctx.user.id,
    actorEmail: ctx.user.email,
    action: "member.role_changed",
    resourceType: "workspace_member",
    resourceId: memberId,
    metadata: { newRole },
  })

  try {
    revalidatePath("/settings/members")
    revalidatePath("/users")
  } catch {}

  return { success: true }
}

export async function removeWorkspaceMember(memberId: string) {
  const { error, ctx } = await requireActionPermission(Permissions.MEMBER_REMOVE)
  if (error || !ctx) return { success: false, error }

  const [member] = await db.sql`SELECT user_id, role FROM workspace_members WHERE id = ${memberId}::uuid`
  if (!member) return { success: false, error: "Member not found" }

  // Admins cannot remove super admins
  if (member.role === "super_admin" && ctx.user.role !== "super_admin") {
    return { success: false, error: "Only Super Admins can remove a Super Admin" }
  }

  const [workspace] = await db.sql`SELECT owner_id FROM workspaces LIMIT 1`
  if (workspace?.owner_id === member.user_id) return { success: false, error: "Cannot remove the workspace owner" }

  if (ctx.user.id === member.user_id) return { success: false, error: "Cannot remove yourself" }

  await db.sql`DELETE FROM workspace_members WHERE id = ${memberId}::uuid`

  await auditLog({
    actorId: ctx.user.id,
    actorEmail: ctx.user.email,
    action: "member.removed",
    resourceType: "workspace_member",
    resourceId: memberId,
  })

  try {
    revalidatePath("/settings/members")
    revalidatePath("/users")
  } catch {}

  return { success: true }
}
