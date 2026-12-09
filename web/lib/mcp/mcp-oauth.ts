import crypto from "crypto"
import { db } from "@/lib/prisma"

export interface McpOAuthClient {
  clientId: string
  clientName: string
  redirectUris: string[]
  createdAt: string
}

export interface McpOAuthConnection {
  id: string
  clientId: string
  clientName: string
  userId: string
  userName?: string | null
  userEmail?: string | null
  role: string
  scope: string
  expiresAt: string
  lastUsedAt: string | null
  createdAt: string
}

function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex")
}

function sha256Base64Url(value: string): string {
  return crypto.createHash("sha256").update(value).digest("base64url")
}

function parseJsonArray(val: unknown): string[] {
  if (Array.isArray(val)) return val.map(String)
  if (typeof val === "string") {
    try {
      const parsed = JSON.parse(val)
      return Array.isArray(parsed) ? parsed.map(String) : []
    } catch {
      return []
    }
  }
  return []
}

export const McpOAuthService = {
  /**
   * RFC 7591 Dynamic Client Registration for MCP clients (Claude, Cursor, ChatGPT, VS Code, etc.)
   */
  async registerClient(input: {
    clientName?: string
    redirectUris: string[]
  }): Promise<McpOAuthClient> {
    const clientId = `mcp_${crypto.randomBytes(16).toString("hex")}`
    const clientName = (input.clientName || "MCP Client").trim().slice(0, 200)
    const redirectUris = input.redirectUris.map((u) => String(u).trim()).filter(Boolean)

    await db.sql`
      INSERT INTO mcp_oauth_clients (client_id, client_name, redirect_uris, created_at)
      VALUES (${clientId}, ${clientName}, ${JSON.stringify(redirectUris)}::jsonb, NOW())
    `

    return {
      clientId,
      clientName,
      redirectUris,
      createdAt: new Date().toISOString(),
    }
  },

  async getClient(clientId: string): Promise<McpOAuthClient | null> {
    if (!clientId) return null
    const rows = (await db.sql`
      SELECT client_id, client_name, redirect_uris, created_at
      FROM mcp_oauth_clients
      WHERE client_id = ${clientId}
      LIMIT 1
    `) as any[]
    if (!rows[0]) return null
    return {
      clientId: rows[0].client_id,
      clientName: rows[0].client_name,
      redirectUris: parseJsonArray(rows[0].redirect_uris),
      createdAt: new Date(rows[0].created_at).toISOString(),
    }
  },

  /**
   * Issues a short-lived authorization code (5 minutes) bound to PKCE challenge.
   */
  async createAuthorizationCode(input: {
    clientId: string
    userId: string
    role: string
    redirectUri: string
    codeChallenge: string
    codeChallengeMethod?: string
    scope?: string
  }): Promise<string> {
    const rawCode = `mkc_${crypto.randomBytes(24).toString("base64url")}`
    const codeHash = sha256Hex(rawCode)
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString()

    await db.sql`
      INSERT INTO mcp_oauth_codes (
        code_hash, client_id, user_id, role, redirect_uri,
        code_challenge, code_challenge_method, scope, expires_at, created_at
      )
      VALUES (
        ${codeHash},
        ${input.clientId},
        ${input.userId}::uuid,
        ${input.role || "admin"},
        ${input.redirectUri},
        ${input.codeChallenge},
        ${input.codeChallengeMethod || "S256"},
        ${input.scope || "mcp:tools"},
        ${expiresAt}::timestamptz,
        NOW()
      )
    `

    return rawCode
  },

  /**
   * Exchanges an authorization code + PKCE code_verifier for an access + refresh token.
   */
  async exchangeAuthorizationCode(input: {
    code: string
    clientId?: string
    redirectUri?: string
    codeVerifier: string
  }): Promise<{
    accessToken: string
    refreshToken: string
    expiresIn: number
    scope: string
  } | { error: string; errorDescription: string }> {
    const codeHash = sha256Hex(input.code)
    const rows = (await db.sql`
      SELECT c.*, cl.client_name
      FROM mcp_oauth_codes c
      JOIN mcp_oauth_clients cl ON cl.client_id = c.client_id
      WHERE c.code_hash = ${codeHash}
      LIMIT 1
    `) as any[]

    const row = rows[0]
    if (!row) {
      return { error: "invalid_grant", errorDescription: "Invalid authorization code." }
    }
    if (row.used_at) {
      return { error: "invalid_grant", errorDescription: "Authorization code has already been used." }
    }
    if (new Date(row.expires_at).getTime() < Date.now()) {
      return { error: "invalid_grant", errorDescription: "Authorization code has expired." }
    }
    if (input.clientId && row.client_id !== input.clientId) {
      return { error: "invalid_grant", errorDescription: "Client ID mismatch." }
    }
    if (input.redirectUri && row.redirect_uri !== input.redirectUri) {
      return { error: "invalid_grant", errorDescription: "Redirect URI mismatch." }
    }

    // Verify PKCE S256
    const computedChallenge =
      row.code_challenge_method === "plain"
        ? input.codeVerifier
        : sha256Base64Url(input.codeVerifier)

    if (computedChallenge !== row.code_challenge) {
      return { error: "invalid_grant", errorDescription: "Invalid PKCE code_verifier." }
    }

    // Mark code as used
    await db.sql`
      UPDATE mcp_oauth_codes SET used_at = NOW() WHERE code_hash = ${codeHash}
    `

    const accessToken = `mko_${crypto.randomBytes(32).toString("base64url")}`
    const refreshToken = `mkr_${crypto.randomBytes(32).toString("base64url")}`
    const expiresIn = 60 * 60 * 24 * 30 // 30 days
    const expiresAt = new Date(Date.now() + expiresIn * 1000).toISOString()

    await db.sql`
      INSERT INTO mcp_oauth_tokens (
        id, client_id, client_name, user_id, role,
        access_token_hash, refresh_token_hash, scope, expires_at, created_at
      )
      VALUES (
        ${crypto.randomUUID()}::uuid,
        ${row.client_id},
        ${row.client_name || "MCP Client"},
        ${row.user_id}::uuid,
        ${row.role || "admin"},
        ${sha256Hex(accessToken)},
        ${sha256Hex(refreshToken)},
        ${row.scope || "mcp:tools"},
        ${expiresAt}::timestamptz,
        NOW()
      )
    `

    return {
      accessToken,
      refreshToken,
      expiresIn,
      scope: row.scope || "mcp:tools",
    }
  },

  /**
   * Refreshes an existing OAuth token pair.
   */
  async refreshAccessToken(input: {
    refreshToken: string
    clientId?: string
  }): Promise<{
    accessToken: string
    refreshToken: string
    expiresIn: number
    scope: string
  } | { error: string; errorDescription: string }> {
    const refreshHash = sha256Hex(input.refreshToken)
    const rows = (await db.sql`
      SELECT * FROM mcp_oauth_tokens
      WHERE refresh_token_hash = ${refreshHash} AND revoked_at IS NULL
      LIMIT 1
    `) as any[]

    const row = rows[0]
    if (!row) {
      return { error: "invalid_grant", errorDescription: "Invalid or revoked refresh token." }
    }
    if (input.clientId && row.client_id !== input.clientId) {
      return { error: "invalid_grant", errorDescription: "Client ID mismatch." }
    }

    const newAccess = `mko_${crypto.randomBytes(32).toString("base64url")}`
    const newRefresh = `mkr_${crypto.randomBytes(32).toString("base64url")}`
    const expiresIn = 60 * 60 * 24 * 30
    const expiresAt = new Date(Date.now() + expiresIn * 1000).toISOString()

    await db.sql`
      UPDATE mcp_oauth_tokens
      SET
        access_token_hash = ${sha256Hex(newAccess)},
        refresh_token_hash = ${sha256Hex(newRefresh)},
        expires_at = ${expiresAt}::timestamptz,
        last_used_at = NOW()
      WHERE id = ${row.id}::uuid
    `

    return {
      accessToken: newAccess,
      refreshToken: newRefresh,
      expiresIn,
      scope: row.scope || "mcp:tools",
    }
  },

  /**
   * Validates an OAuth Bearer access token (`mko_...`) for incoming MCP requests.
   */
  async validateAccessToken(rawToken: string): Promise<{
    valid: boolean
    user?: { id: string; name: string; email: string; role: string }
    role?: string
    error?: string
  }> {
    if (!rawToken || !rawToken.startsWith("mko_")) {
      return { valid: false }
    }

    const tokenHash = sha256Hex(rawToken)
    const rows = (await db.sql`
      SELECT t.id, t.role, t.expires_at, t.revoked_at, u.id as user_id, u.name, u.email
      FROM mcp_oauth_tokens t
      JOIN users u ON u.id = t.user_id
      WHERE t.access_token_hash = ${tokenHash}
      LIMIT 1
    `) as any[]

    const row = rows[0]
    if (!row) return { valid: false, error: "Invalid OAuth access token" }
    if (row.revoked_at) return { valid: false, error: "OAuth connection has been revoked" }
    if (new Date(row.expires_at).getTime() < Date.now()) {
      return { valid: false, error: "OAuth access token has expired" }
    }

    // Touch last_used_at non-blocking
    void db.sql`UPDATE mcp_oauth_tokens SET last_used_at = NOW() WHERE id = ${row.id}::uuid`.catch(() => {})

    return {
      valid: true,
      role: row.role || "admin",
      user: {
        id: row.user_id,
        name: row.name,
        email: row.email,
        role: row.role || "admin",
      },
    }
  },

  /**
   * Lists active OAuth connections for the /integrations/mcp dashboard.
   */
  async listConnections(): Promise<McpOAuthConnection[]> {
    try {
      const rows = (await db.sql`
        SELECT
          t.id, t.client_id, t.client_name, t.user_id, t.role, t.scope,
          t.expires_at, t.last_used_at, t.created_at,
          u.name as user_name, u.email as user_email
        FROM mcp_oauth_tokens t
        LEFT JOIN users u ON u.id = t.user_id
        WHERE t.revoked_at IS NULL AND t.expires_at > NOW()
        ORDER BY t.created_at DESC
      `) as any[]

      return rows.map((r) => ({
        id: r.id,
        clientId: r.client_id,
        clientName: r.client_name || "MCP Client",
        userId: r.user_id,
        userName: r.user_name || null,
        userEmail: r.user_email || null,
        role: r.role || "admin",
        scope: r.scope || "mcp:tools",
        expiresAt: new Date(r.expires_at).toISOString(),
        lastUsedAt: r.last_used_at ? new Date(r.last_used_at).toISOString() : null,
        createdAt: new Date(r.created_at).toISOString(),
      }))
    } catch {
      return []
    }
  },

  async revokeConnection(id: string): Promise<boolean> {
    await db.sql`
      UPDATE mcp_oauth_tokens SET revoked_at = NOW() WHERE id = ${id}::uuid
    `
    return true
  },
}
