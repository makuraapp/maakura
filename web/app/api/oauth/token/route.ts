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

async function parseTokenBody(req: NextRequest): Promise<Record<string, string>> {
  const contentType = req.headers.get("content-type") || ""
  if (contentType.includes("application/x-www-form-urlencoded")) {
    const text = await req.text()
    const params = new URLSearchParams(text)
    const obj: Record<string, string> = {}
    params.forEach((v, k) => {
      obj[k] = v
    })
    return obj
  }
  try {
    return (await req.json()) as Record<string, string>
  } catch {
    return {}
  }
}

/**
 * OAuth 2.1 Token Endpoint (supports authorization_code + PKCE and refresh_token)
 */
export async function POST(req: NextRequest) {
  const body = await parseTokenBody(req)
  const grantType = body.grant_type

  if (grantType === "authorization_code") {
    const code = body.code || ""
    const codeVerifier = body.code_verifier || ""
    if (!code || !codeVerifier) {
      return NextResponse.json(
        { error: "invalid_request", error_description: "code and code_verifier are required" },
        { status: 400, headers: CORS_HEADERS }
      )
    }

    const result = await McpOAuthService.exchangeAuthorizationCode({
      code,
      clientId: body.client_id,
      redirectUri: body.redirect_uri,
      codeVerifier,
    })

    if ("error" in result) {
      return NextResponse.json(
        { error: result.error, error_description: result.errorDescription },
        { status: 400, headers: CORS_HEADERS }
      )
    }

    return NextResponse.json(
      {
        access_token: result.accessToken,
        token_type: "Bearer",
        expires_in: result.expiresIn,
        refresh_token: result.refreshToken,
        scope: result.scope,
      },
      { headers: { ...CORS_HEADERS, "Cache-Control": "no-store" } }
    )
  }

  if (grantType === "refresh_token") {
    const refreshToken = body.refresh_token || ""
    if (!refreshToken) {
      return NextResponse.json(
        { error: "invalid_request", error_description: "refresh_token is required" },
        { status: 400, headers: CORS_HEADERS }
      )
    }

    const result = await McpOAuthService.refreshAccessToken({
      refreshToken,
      clientId: body.client_id,
    })

    if ("error" in result) {
      return NextResponse.json(
        { error: result.error, error_description: result.errorDescription },
        { status: 400, headers: CORS_HEADERS }
      )
    }

    return NextResponse.json(
      {
        access_token: result.accessToken,
        token_type: "Bearer",
        expires_in: result.expiresIn,
        refresh_token: result.refreshToken,
        scope: result.scope,
      },
      { headers: { ...CORS_HEADERS, "Cache-Control": "no-store" } }
    )
  }

  return NextResponse.json(
    { error: "unsupported_grant_type", error_description: `Unsupported grant_type: ${grantType}` },
    { status: 400, headers: CORS_HEADERS }
  )
}
