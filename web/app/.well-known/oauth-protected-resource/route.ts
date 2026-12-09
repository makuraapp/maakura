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
 * RFC 9728 OAuth Protected Resource Metadata for MCP clients (Claude, Cursor, ChatGPT, VS Code)
 */
export async function GET(req: NextRequest) {
  const origin = await resolveOrigin(req)
  return NextResponse.json(
    {
      resource: `${origin}/api/mcp`,
      authorization_servers: [origin],
      scopes_supported: ["mcp:tools"],
      bearer_methods_supported: ["header"],
    },
    { headers: CORS_HEADERS }
  )
}
