import { NextRequest, NextResponse } from "next/server"
import { McpOAuthService } from "@/lib/mcp/mcp-oauth"

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS })
}

/**
 * RFC 7591 Dynamic Client Registration for MCP clients
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const redirectUris = Array.isArray(body?.redirect_uris)
      ? body.redirect_uris.map(String).filter(Boolean)
      : []

    if (redirectUris.length === 0) {
      return NextResponse.json(
        { error: "invalid_client_metadata", error_description: "redirect_uris is required" },
        { status: 400, headers: CORS_HEADERS }
      )
    }

    const client = await McpOAuthService.registerClient({
      clientName: typeof body?.client_name === "string" ? body.client_name : "MCP Client",
      redirectUris,
    })

    return NextResponse.json(
      {
        client_id: client.clientId,
        client_name: client.clientName,
        redirect_uris: client.redirectUris,
        token_endpoint_auth_method: "none",
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
      },
      { status: 201, headers: CORS_HEADERS }
    )
  } catch (err: any) {
    return NextResponse.json(
      { error: "invalid_client_metadata", error_description: err?.message || "Registration failed" },
      { status: 400, headers: CORS_HEADERS }
    )
  }
}
