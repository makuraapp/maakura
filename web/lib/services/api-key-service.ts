import crypto from "crypto"
import { db } from "../prisma"

export interface ApiKeyRecord {
  id: string
  name: string
  keyPrefix: string
  role: string
  projectId: string | null
  userId: string | null
  expiresAt: string | null
  lastUsedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface ApiKeyValidationResult {
  valid: boolean
  error?: string
  apiKey?: {
    id: string
    name: string
    role: string
    projectId: string | null
    userId: string | null
  }
  user?: {
    id: string
    name: string
    email: string
    role: string
  }
}

export class ApiKeyService {
  /**
   * Generate a random live API key prefixed with mk_live_
   */
  static generateRawKey(): string {
    return `mk_live_${crypto.randomBytes(24).toString("hex")}`
  }

  /**
   * Compute standard SHA-256 hash of API key
   */
  static hashKey(rawKey: string): string {
    return crypto.createHash("sha256").update(rawKey.trim()).digest("hex")
  }

  /**
   * Create and store a new API key
   */
  static async createKey(params: {
    name: string
    userId?: string | null
    role?: string
    projectId?: string | null
    expiresInDays?: number | null
  }): Promise<{ rawKey: string; apiKey: ApiKeyRecord }> {
    const rawKey = this.generateRawKey()
    const keyHash = this.hashKey(rawKey)
    const keyPrefix = rawKey.slice(0, 15) // e.g. "mk_live_a1b2c3d"
    const role = params.role || "admin"

    let expiresAt: Date | null = null
    if (params.expiresInDays && params.expiresInDays > 0) {
      expiresAt = new Date(Date.now() + params.expiresInDays * 24 * 60 * 60 * 1000)
    }

    const rows = await db.sql<{
      id: string
      name: string
      key_prefix: string
      role: string
      project_id: string | null
      user_id: string | null
      expires_at: Date | null
      last_used_at: Date | null
      created_at: Date
      updated_at: Date
    }>`
      INSERT INTO api_keys (
        name,
        key_hash,
        key_prefix,
        user_id,
        role,
        project_id,
        expires_at
      )
      VALUES (
        ${params.name.trim()},
        ${keyHash},
        ${keyPrefix},
        ${params.userId ? `${params.userId}::uuid` : null},
        ${role},
        ${params.projectId ? `${params.projectId}::uuid` : null},
        ${expiresAt ? expiresAt.toISOString() : null}
      )
      RETURNING
        id,
        name,
        key_prefix,
        role,
        project_id,
        user_id,
        expires_at,
        last_used_at,
        created_at,
        updated_at
    `

    const row = rows[0]
    const apiKey: ApiKeyRecord = {
      id: row.id,
      name: row.name,
      keyPrefix: row.key_prefix,
      role: row.role,
      projectId: row.project_id,
      userId: row.user_id,
      expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null,
      lastUsedAt: row.last_used_at ? new Date(row.last_used_at).toISOString() : null,
      createdAt: new Date(row.created_at).toISOString(),
      updatedAt: new Date(row.updated_at).toISOString(),
    }

    return { rawKey, apiKey }
  }

  /**
   * Validate an incoming raw API key against stored SHA-256 hashes
   */
  static async validateKey(rawKey: string): Promise<ApiKeyValidationResult> {
    const trimmed = (rawKey || "").trim()
    if (!trimmed) {
      return { valid: false, error: "API key is required" }
    }

    const keyHash = this.hashKey(trimmed)

    try {
      const rows = await db.sql<{
        id: string
        name: string
        role: string
        project_id: string | null
        user_id: string | null
        expires_at: Date | null
        u_id: string | null
        u_name: string | null
        u_email: string | null
        u_role: string | null
      }>`
        SELECT
          k.id,
          k.name,
          k.role,
          k.project_id,
          k.user_id,
          k.expires_at,
          u.id as u_id,
          u.name as u_name,
          u.email as u_email,
          u.role as u_role
        FROM api_keys k
        LEFT JOIN users u ON u.id = k.user_id
        WHERE k.key_hash = ${keyHash}
        LIMIT 1
      `

      if (rows.length === 0) {
        return { valid: false, error: "Invalid API key" }
      }

      const match = rows[0]

      // Expiry check
      if (match.expires_at && new Date(match.expires_at).getTime() < Date.now()) {
        return { valid: false, error: "API key has expired" }
      }

      // Asynchronously update last_used_at (non-blocking)
      try {
        const p = db.sql`UPDATE api_keys SET last_used_at = NOW() WHERE id = ${match.id}::uuid`
        if (p && typeof p.catch === "function") {
          p.catch(() => {})
        }
      } catch {}

      return {
        valid: true,
        apiKey: {
          id: match.id,
          name: match.name,
          role: match.role,
          projectId: match.project_id,
          userId: match.user_id,
        },
        user: match.u_id
          ? {
              id: match.u_id,
              name: match.u_name || "API Agent",
              email: match.u_email || "agent@maakura.local",
              role: match.u_role || match.role,
            }
          : {
              id: match.id,
              name: match.name || "AI Agent",
              email: "mcp-agent@maakura.local",
              role: match.role,
            },
      }
    } catch (err: any) {
      console.error("[ApiKeyService] Validation error:", err)
      return { valid: false, error: "Internal error validating API key" }
    }
  }

  /**
   * List all stored API keys (safe fields only)
   */
  static async listKeys(userId?: string | null): Promise<ApiKeyRecord[]> {
    try {
      const rows = userId
        ? await db.sql<{
            id: string
            name: string
            key_prefix: string
            role: string
            project_id: string | null
            user_id: string | null
            expires_at: Date | null
            last_used_at: Date | null
            created_at: Date
            updated_at: Date
          }>`
            SELECT id, name, key_prefix, role, project_id, user_id, expires_at, last_used_at, created_at, updated_at
            FROM api_keys
            WHERE user_id = ${userId}::uuid
            ORDER BY created_at DESC
          `
        : await db.sql<{
            id: string
            name: string
            key_prefix: string
            role: string
            project_id: string | null
            user_id: string | null
            expires_at: Date | null
            last_used_at: Date | null
            created_at: Date
            updated_at: Date
          }>`
            SELECT id, name, key_prefix, role, project_id, user_id, expires_at, last_used_at, created_at, updated_at
            FROM api_keys
            ORDER BY created_at DESC
          `

      return rows.map((r) => ({
        id: r.id,
        name: r.name,
        keyPrefix: r.key_prefix,
        role: r.role,
        projectId: r.project_id,
        userId: r.user_id,
        expiresAt: r.expires_at ? new Date(r.expires_at).toISOString() : null,
        lastUsedAt: r.last_used_at ? new Date(r.last_used_at).toISOString() : null,
        createdAt: new Date(r.created_at).toISOString(),
        updatedAt: new Date(r.updated_at).toISOString(),
      }))
    } catch (err) {
      console.error("[ApiKeyService] Failed to list API keys:", err)
      return []
    }
  }

  /**
   * Revoke / delete an API key
   */
  static async revokeKey(id: string, userId?: string | null): Promise<boolean> {
    try {
      if (userId) {
        await db.sql`DELETE FROM api_keys WHERE id = ${id}::uuid AND user_id = ${userId}::uuid`
      } else {
        await db.sql`DELETE FROM api_keys WHERE id = ${id}::uuid`
      }
      return true
    } catch (err) {
      console.error("[ApiKeyService] Failed to revoke key:", err)
      return false
    }
  }
}
