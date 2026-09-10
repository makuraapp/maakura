"use server"

import { revalidatePath } from "next/cache"
import bcrypt from "bcryptjs"
import { db } from "@/lib/prisma"
import { requireActionPermission } from "@/lib/action-auth"
import { Permissions } from "@/lib/rbac"
import { createUserSchema, superAdminSetupSchema } from "../schemas/user-schema"
import { getUserCount } from "../queries/get-users"

export async function createInitialSuperAdminAction(data: {
  name: string
  email: string
  password: string
  confirmPassword: string
}) {
  try {
    const validated = superAdminSetupSchema.parse(data)

    // Ensure no users exist yet
    const count = await getUserCount()
    if (count > 0) {
      return {
        success: false,
        error: "Super Admin already exists. Please log in or ask an administrator for access.",
      }
    }

    const salt = await bcrypt.genSalt(10)
    const passwordHash = await bcrypt.hash(validated.password, salt)
    const id = crypto.randomUUID()
    const email = validated.email.toLowerCase().trim()

    const inserted = await db.sql<{ id: string; name: string; email: string; role: string }>`
      INSERT INTO users (id, name, email, password_hash, role, created_at, updated_at)
      VALUES (${id}::uuid, ${validated.name.trim()}, ${email}, ${passwordHash}, 'admin', NOW(), NOW())
      RETURNING id, name, email, role
    `

    // Create default workspace and add user as owner
    const workspace = await db.sql<{ id: string }>`SELECT id FROM workspaces LIMIT 1`
    if (!workspace[0]) {
      const ws = await db.sql<{ id: string }>`
        INSERT INTO workspaces (name, slug, owner_id)
        VALUES ('Default Workspace', 'default', ${id}::uuid)
        RETURNING id
      `
      await db.sql`
        INSERT INTO workspace_members (id, workspace_id, user_id, role, created_at, updated_at)
        VALUES (gen_random_uuid(), ${ws[0].id}::uuid, ${id}::uuid, 'owner', NOW(), NOW())
      `
    }

    return { success: true, data: inserted[0] }
  } catch (err: any) {
    console.error("createInitialSuperAdminAction error:", err)
    return { success: false, error: err.message || "Failed to create Super Admin account" }
  }
}

export async function createUserAction(data: {
  name: string
  email: string
  password: string
  workspaceRole?: "admin" | "developer" | "operator" | "viewer"
}) {
  try {
    const { error, ctx } = await requireActionPermission(Permissions.MEMBER_INVITE)
    if (error) return { success: false, error }

    const validated = createUserSchema.parse(data)
    const email = validated.email.toLowerCase().trim()

    // Check if email already registered
    const existing = await db.sql<{ id: string }>`
      SELECT id FROM users WHERE email = ${email} LIMIT 1
    `
    if (existing.length > 0) {
      return { success: false, error: `A user with email "${email}" already exists` }
    }

    const salt = await bcrypt.genSalt(10)
    const passwordHash = await bcrypt.hash(validated.password, salt)
    const id = crypto.randomUUID()

    const inserted = await db.sql<{ id: string; name: string; email: string; role: string }>`
      INSERT INTO users (id, name, email, password_hash, role, created_at, updated_at)
      VALUES (${id}::uuid, ${validated.name.trim()}, ${email}, ${passwordHash}, 'member', NOW(), NOW())
      RETURNING id, name, email, role
    `

    // Add to workspace with the chosen role
    const wsRole = validated.workspaceRole || "developer"
    const workspace = await db.sql<{ id: string }>`SELECT id FROM workspaces LIMIT 1`
    if (workspace[0]) {
      await db.sql`
        INSERT INTO workspace_members (id, workspace_id, user_id, role, created_at, updated_at)
        VALUES (gen_random_uuid(), ${workspace[0].id}::uuid, ${id}::uuid, ${wsRole}, NOW(), NOW())
        ON CONFLICT (workspace_id, user_id) DO UPDATE SET role = ${wsRole}, updated_at = NOW()
      `
    }

    try {
      revalidatePath("/users")
      revalidatePath("/")
    } catch {}

    return { success: true, data: inserted[0] }
  } catch (err: any) {
    console.error("createUserAction error:", err)
    return { success: false, error: err.message || "Failed to create user" }
  }
}

export async function deleteUserAction(id: string) {
  try {
    const { error, session, ctx } = await requireActionPermission(Permissions.MEMBER_REMOVE)
    if (error) return { success: false, error }

    if (session?.user?.id === id) {
      return { success: false, error: "You cannot delete your own account" }
    }

    // Check if user is the workspace owner
    const workspaceOwner = await db.sql<{ owner_id: string }>`
      SELECT owner_id FROM workspaces LIMIT 1
    `
    if (workspaceOwner[0]?.owner_id === id) {
      return { success: false, error: "Cannot delete the workspace owner" }
    }

    // Check if target is a super admin
    const targetMember = await db.sql<{ role: string }>`
      SELECT role FROM workspace_members WHERE user_id = ${id}::uuid LIMIT 1
    `
    if (targetMember[0]?.role === "super_admin" && ctx?.user?.role !== "super_admin") {
      return { success: false, error: "Only Super Admins can delete a Super Admin" }
    }

    // Check total admins left
    const totalAdmins = await db.sql<{ count: string | number }>`
      SELECT COUNT(*) as count FROM users WHERE role = 'admin'
    `
    const targetUser = await db.sql<{ role: string }>`
      SELECT role FROM users WHERE id = ${id}::uuid LIMIT 1
    `
    if (targetUser[0]?.role === "admin" && Number(totalAdmins[0]?.count || 0) <= 1) {
      return { success: false, error: "Cannot delete the only administrator on the platform" }
    }

    await db.sql`DELETE FROM workspace_members WHERE user_id = ${id}::uuid`
    await db.sql`DELETE FROM project_members WHERE user_id = ${id}::uuid`
    await db.sql`DELETE FROM users WHERE id = ${id}::uuid`

    try {
      revalidatePath("/users")
      revalidatePath("/")
    } catch {}

    return { success: true }
  } catch (err: any) {
    console.error("deleteUserAction error:", err)
    return { success: false, error: err.message || "Failed to delete user" }
  }
}

export async function updateUserAction(id: string, data: { name: string; email: string; role: "admin" | "member" }) {
  try {
    const { error } = await requireActionPermission(Permissions.MEMBER_UPDATE_ROLE)
    if (error) return { success: false, error }

    const email = data.email.toLowerCase().trim()

    // Check if email is taken by another user
    const existing = await db.sql<{ id: string }>`
      SELECT id FROM users WHERE email = ${email} AND id != ${id}::uuid LIMIT 1
    `
    if (existing.length > 0) {
      return { success: false, error: `A user with email "${email}" already exists` }
    }

    // Check if trying to demote the last admin
    if (data.role !== "admin") {
      const targetUser = await db.sql<{ role: string }>`
        SELECT role FROM users WHERE id = ${id}::uuid LIMIT 1
      `
      if (targetUser[0]?.role === "admin") {
        const totalAdmins = await db.sql<{ count: string | number }>`
          SELECT COUNT(*) as count FROM users WHERE role = 'admin'
        `
        if (Number(totalAdmins[0]?.count || 0) <= 1) {
          return { success: false, error: "Cannot demote the only administrator" }
        }
      }
    }

    await db.sql`
      UPDATE users SET name = ${data.name.trim()}, email = ${email}, role = ${data.role}, updated_at = NOW()
      WHERE id = ${id}::uuid
    `

    try {
      revalidatePath("/users")
      revalidatePath("/")
    } catch {}

    return { success: true }
  } catch (err: any) {
    console.error("updateUserAction error:", err)
    return { success: false, error: err.message || "Failed to update user" }
  }
}

export async function changePasswordAction(id: string, data: { newPassword: string }) {
  try {
    const { error, ctx } = await requireActionPermission(Permissions.MEMBER_UPDATE_ROLE)
    if (error) return { success: false, error }

    // Check if target is a super admin
    const targetMember = await db.sql<{ role: string }>`
      SELECT role FROM workspace_members WHERE user_id = ${id}::uuid LIMIT 1
    `
    if (targetMember[0]?.role === "super_admin" && ctx?.user?.role !== "super_admin") {
      return { success: false, error: "Only Super Admins can change a Super Admin's password" }
    }

    if (data.newPassword.length < 6) {
      return { success: false, error: "Password must be at least 6 characters" }
    }

    const salt = await bcrypt.genSalt(10)
    const passwordHash = await bcrypt.hash(data.newPassword, salt)

    await db.sql`
      UPDATE users SET password_hash = ${passwordHash}, updated_at = NOW()
      WHERE id = ${id}::uuid
    `

    return { success: true }
  } catch (err: any) {
    console.error("changePasswordAction error:", err)
    return { success: false, error: err.message || "Failed to change password" }
  }
}
