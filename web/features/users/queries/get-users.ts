import { db } from "@/lib/prisma"
import type { User } from "../types"

export async function getUserCount(): Promise<number> {
  try {
    const rows = await db.sql<{ count: string | number }>`
      SELECT COUNT(*) as count FROM users
    `
    return Number(rows[0]?.count || 0)
  } catch (error) {
    console.error("Error in getUserCount:", error)
    return 0
  }
}

export async function getUsers(): Promise<User[]> {
  try {
    const rows = await db.sql<{
      id: string
      name: string
      email: string
      role: string
      created_at: string
      updated_at: string
    }>`
      SELECT id, name, email, role, created_at, updated_at
      FROM users
      ORDER BY created_at ASC
    `
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      email: r.email,
      role: r.role as "admin" | "member",
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }))
  } catch (error) {
    console.error("Error in getUsers:", error)
    return []
  }
}

export interface UserWithWorkspace extends User {
  workspaceRole: string | null
  workspaceMemberId: string | null
  isOwner: boolean
}

export async function getUsersWithWorkspace(): Promise<UserWithWorkspace[]> {
  try {
    const rows = await db.sql<{
      id: string
      name: string
      email: string
      role: string
      created_at: string
      updated_at: string
      workspace_role: string | null
      workspace_member_id: string | null
      is_owner: boolean
    }>`
      SELECT
        u.id, u.name, u.email, u.role, u.created_at, u.updated_at,
        wm.role as workspace_role,
        wm.id as workspace_member_id,
        (w.owner_id = u.id) as is_owner
      FROM users u
      LEFT JOIN workspace_members wm ON wm.user_id = u.id
      LEFT JOIN workspaces w ON w.id = wm.workspace_id
      ORDER BY u.created_at ASC
    `
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      email: r.email,
      role: r.role as "admin" | "member",
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      workspaceRole: r.workspace_role,
      workspaceMemberId: r.workspace_member_id,
      isOwner: Boolean(r.is_owner),
    }))
  } catch (error) {
    console.error("Error in getUsersWithWorkspace:", error)
    return []
  }
}

export async function getUserByEmail(email: string): Promise<(User & { passwordHash: string }) | null> {
  try {
    const rows = await db.sql<{
      id: string
      name: string
      email: string
      password_hash: string
      role: string
      created_at: string
      updated_at: string
    }>`
      SELECT id, name, email, password_hash, role, created_at, updated_at
      FROM users
      WHERE email = ${email.toLowerCase().trim()}
      LIMIT 1
    `
    if (rows.length === 0) return null
    const r = rows[0]
    return {
      id: r.id,
      name: r.name,
      email: r.email,
      passwordHash: r.password_hash,
      role: r.role as "admin" | "member",
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }
  } catch (error) {
    console.error(`Error in getUserByEmail(${email}):`, error)
    return null
  }
}
