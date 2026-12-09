import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/auth"
import { getDefaultWorkspace, getWorkspaceMember } from "@/lib/rbac"
import { McpOAuthService } from "@/lib/mcp/mcp-oauth"

/**
 * POST /api/oauth/authorize
 * Called by the /oauth/authorize consent screen when the user clicks Approve or Deny.
 */
export async function POST(req: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    const body = await req.json()
    const {
      decision,
      clientId,
      redirectUri,
      codeChallenge,
      codeChallengeMethod,
      scope,
      state,
    } = body as Record<string, string>

    if (!clientId || !redirectUri) {
      return NextResponse.json({ error: "Missing clientId or redirectUri" }, { status: 400 })
    }

    const client = await McpOAuthService.getClient(clientId)
    if (!client) {
      return NextResponse.json({ error: "Unknown OAuth client" }, { status: 400 })
    }

    if (!client.redirectUris.includes(redirectUri)) {
      return NextResponse.json({ error: "Redirect URI is not registered for this client" }, { status: 400 })
    }

    const target = new URL(redirectUri)
    if (state) target.searchParams.set("state", state)

    if (decision !== "approve") {
      target.searchParams.set("error", "access_denied")
      target.searchParams.set("error_description", "User denied access")
      return NextResponse.json({ redirectTo: target.toString() })
    }

    if (!codeChallenge) {
      return NextResponse.json({ error: "Missing PKCE code_challenge" }, { status: 400 })
    }

    // Resolve user's workspace role
    let role = (session.user as any).role || "member"
    const workspace = await getDefaultWorkspace()
    if (workspace) {
      if (workspace.ownerId === session.user.id) {
        role = "super_admin"
      } else {
        const member = await getWorkspaceMember(workspace.id, session.user.id)
        if (member?.role) role = member.role
      }
    }

    const code = await McpOAuthService.createAuthorizationCode({
      clientId,
      userId: session.user.id,
      role,
      redirectUri,
      codeChallenge,
      codeChallengeMethod: codeChallengeMethod || "S256",
      scope: scope || "mcp:tools",
    })

    target.searchParams.set("code", code)
    return NextResponse.json({ redirectTo: target.toString() })
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to process authorization" },
      { status: 500 }
    )
  }
}
