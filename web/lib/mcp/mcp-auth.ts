import { NextRequest } from "next/server"
import { ApiKeyService } from "@/lib/services/api-key-service"
import { McpOAuthService } from "@/lib/mcp/mcp-oauth"
import { auth } from "@/auth"
import type { McpAuthContext } from "./mcp-types"

export interface McpAuthResult {
  authenticated: boolean
  error?: string
  user?: any
  role?: string
  authMethod?: "api_key" | "oauth" | "session"
}

/**
 * Convert a route-level auth result into the context passed down to tool execution.
 * Returns null when the request is unauthenticated or carries no usable identity.
 */
export function toMcpAuthContext(result: McpAuthResult): McpAuthContext | null {
  if (!result.authenticated || !result.user?.id) return null
  return {
    userId: String(result.user.id),
    name: result.user.name || undefined,
    email: result.user.email || undefined,
    role: result.role || result.user.role || undefined,
    authMethod: result.authMethod,
  }
}

/**
 * Authenticate incoming MCP requests:
 * 1. Bearer Token Auth (Authorization: Bearer mk_live_...)
 * 2. Custom Header (x-api-key: mk_live_...)
 * 3. Query Parameter (?apiKey=mk_live_...)
 * 4. Dashboard Session Fallback (for browser testing)
 */
export async function authenticateMcpRequest(req: NextRequest): Promise<McpAuthResult> {
  const authHeader = req.headers.get("authorization") || ""

  // 1. Bearer Token Auth (OAuth access token `mko_...` OR API key `mk_...`)
  if (authHeader.startsWith("Bearer ")) {
    const token = authHeader.replace(/^Bearer\s+/i, "").trim()
    if (token.startsWith("mko_")) {
      const oauthResult = await McpOAuthService.validateAccessToken(token)
      if (oauthResult.valid) {
        return {
          authenticated: true,
          user: oauthResult.user,
          role: oauthResult.role || "admin",
          authMethod: "oauth",
        }
      }
      return { authenticated: false, error: oauthResult.error || "Invalid OAuth token" }
    }
    const apiKeyResult = await ApiKeyService.validateKey(token)
    if (apiKeyResult.valid) {
      return {
        authenticated: true,
        user: apiKeyResult.user,
        role: apiKeyResult.apiKey?.role || "admin",
        authMethod: "api_key",
      }
    }
    return { authenticated: false, error: apiKeyResult.error || "Invalid API key" }
  }

  // 2. x-api-key Header
  const customHeaderKey = req.headers.get("x-api-key")
  if (customHeaderKey) {
    const apiKeyResult = await ApiKeyService.validateKey(customHeaderKey)
    if (apiKeyResult.valid) {
      return {
        authenticated: true,
        user: apiKeyResult.user,
        role: apiKeyResult.apiKey?.role || "admin",
        authMethod: "api_key",
      }
    }
    return { authenticated: false, error: apiKeyResult.error || "Invalid API key" }
  }

  // 3. Query param ?apiKey=...
  const url = new URL(req.url)
  const queryToken = url.searchParams.get("apiKey")
  if (queryToken) {
    const apiKeyResult = await ApiKeyService.validateKey(queryToken)
    if (apiKeyResult.valid) {
      return {
        authenticated: true,
        user: apiKeyResult.user,
        role: apiKeyResult.apiKey?.role || "admin",
        authMethod: "api_key",
      }
    }
    return { authenticated: false, error: apiKeyResult.error || "Invalid API key in query parameter" }
  }

  // 4. In-browser session fallback
  try {
    const session = await auth()
    if (session?.user) {
      return {
        authenticated: true,
        user: session.user,
        role: (session.user as any).role || "admin",
        authMethod: "session",
      }
    }
  } catch {}

  return {
    authenticated: false,
    error: "Unauthorized: Missing API key. Provide via 'Authorization: Bearer mk_live_...' or '?apiKey=' query parameter.",
  }
}
