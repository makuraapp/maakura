import { NextRequest, NextResponse } from "next/server"
import { SettingsService } from "@/lib/settings"

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
}

async function resolveOrigin(req: NextRequest): Promise<string> {
  const configured = await SettingsService.getPlatformPublicUrl()
  if (configured) return configured.replace(/\/$/, "")
  const proto = req.headers.get("x-forwarded-proto") || new URL(req.url).protocol.replace(":", "")
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || new URL(req.url).host
  return `${proto}://${host}`
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS })
}

/**
 * RFC 8414 OAuth 2.1 Authorization Server Metadata for MCP zero-config URL connect
 */
export async function GET(req: NextRequest) {
  const origin = await resolveOrigin(req)
  return NextResponse.json(
    {
      issuer: origin,
      authorization_endpoint: `${origin}/oauth/authorize`,
      token_endpoint: `${origin}/api/oauth/token`,
      registration_endpoint: `${origin}/api/oauth/register`,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none", "client_secret_post"],
      scopes_supported: ["mcp:tools"],
    },
    { headers: CORS_HEADERS }
  )
}
