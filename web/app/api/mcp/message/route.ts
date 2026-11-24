import { NextRequest, NextResponse } from "next/server"
import { ApiKeyService } from "@/lib/services/api-key-service"
import { auth } from "@/auth"
import { handleMcpMessage } from "@/lib/mcp/mcp-server"
import { JsonRpcRequest } from "@/lib/mcp/mcp-types"

async function authenticate(req: NextRequest) {
  const authHeader = req.headers.get("authorization") || ""
  if (authHeader.startsWith("Bearer ")) {
    const rawKey = authHeader.replace(/^Bearer\s+/i, "").trim()
    const result = await ApiKeyService.validateKey(rawKey)
    if (result.valid) return { authenticated: true, user: result.user }
  }

  const xApiKey = req.headers.get("x-api-key")
  if (xApiKey) {
    const result = await ApiKeyService.validateKey(xApiKey)
    if (result.valid) return { authenticated: true, user: result.user }
  }

  const url = new URL(req.url)
  const queryKey = url.searchParams.get("apiKey")
  if (queryKey) {
    const result = await ApiKeyService.validateKey(queryKey)
    if (result.valid) return { authenticated: true, user: result.user }
  }

  try {
    const session = await auth()
    if (session?.user) return { authenticated: true, user: session.user }
  } catch {}

  return { authenticated: false }
}

export async function POST(req: NextRequest) {
  const authRes = await authenticate(req)
  if (!authRes.authenticated) {
    return NextResponse.json(
      { jsonrpc: "2.0", id: null, error: { code: -32000, message: "Unauthorized: Invalid or missing API key" } },
      { status: 401 }
    )
  }

  try {
    const body = await req.json()
    const response = await handleMcpMessage(body as JsonRpcRequest)
    if (!response) {
      return new NextResponse(null, { status: 204 })
    }
    return NextResponse.json(response)
  } catch (err: any) {
    return NextResponse.json(
      { jsonrpc: "2.0", id: null, error: { code: -32700, message: `Parse error: ${err.message}` } },
      { status: 400 }
    )
  }
}
