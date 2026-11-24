import { NextRequest } from "next/server"
import { ApiKeyService } from "@/lib/services/api-key-service"
import { auth } from "@/auth"

export interface McpAuthResult {
  authenticated: boolean
  error?: string
  user?: any
  role?: string
  authMethod?: "api_key" | "session"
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

  // 1. Bearer Token Auth
  if (authHeader.startsWith("Bearer ")) {
    const token = authHeader.replace(/^Bearer\s+/i, "").trim()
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
