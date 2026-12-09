import { NextRequest, NextResponse } from "next/server"
import { authenticateMcpRequest, toMcpAuthContext } from "@/lib/mcp/mcp-auth"
import { handleMcpMessage, MCP_SERVER_INFO } from "@/lib/mcp/mcp-server"
import { MCP_TOOLS } from "@/lib/mcp/mcp-tools"
import { MCP_RESOURCES } from "@/lib/mcp/mcp-resources"
import { MCP_PROMPTS } from "@/lib/mcp/mcp-prompts"
import { JsonRpcRequest } from "@/lib/mcp/mcp-types"
import { SettingsService } from "@/lib/settings"

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, x-api-key, accept, mcp-protocol-version, mcp-session-id",
  "Access-Control-Expose-Headers": "WWW-Authenticate, Mcp-Session-Id",
}

async function buildWwwAuthenticateHeader(req: NextRequest): Promise<string> {
  const configured = await SettingsService.getPlatformPublicUrl()
  let origin = configured ? configured.replace(/\/$/, "") : ""
  if (!origin) {
    const proto = req.headers.get("x-forwarded-proto") || new URL(req.url).protocol.replace(":", "")
    const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || new URL(req.url).host
    origin = `${proto}://${host}`
  }
  return `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource"`
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: CORS_HEADERS,
  })
}

/**
 * POST /api/mcp
 * Standard MCP JSON-RPC 2.0 handler
 */
export async function POST(req: NextRequest) {
  const authResult = await authenticateMcpRequest(req)
  if (!authResult.authenticated) {
    const wwwAuth = await buildWwwAuthenticateHeader(req)
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: {
          code: -32000,
          message: authResult.error || "Unauthorized",
        },
      },
      {
        status: 401,
        headers: {
          ...CORS_HEADERS,
          "WWW-Authenticate": wwwAuth,
        },
      }
    )
  }

  try {
    const body = await req.json()
    const authContext = toMcpAuthContext(authResult) || undefined

    // Handle batch JSON-RPC requests
    if (Array.isArray(body)) {
      const responses = await Promise.all(
        body.map(async (item: JsonRpcRequest) => {
          return handleMcpMessage(item, authContext)
        })
      )
      return NextResponse.json(responses.filter(Boolean), { headers: CORS_HEADERS })
    }

    // Handle single JSON-RPC request
    const response = await handleMcpMessage(body as JsonRpcRequest, authContext)
    if (!response) {
      return new NextResponse(null, { status: 204, headers: CORS_HEADERS })
    }

    return NextResponse.json(response, { headers: CORS_HEADERS })
  } catch (err: any) {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: {
          code: -32700,
          message: `Parse error: ${err.message}`,
        },
      },
      { status: 400, headers: CORS_HEADERS }
    )
  }
}

/**
 * GET /api/mcp
 * Supports MCP SSE transport or returns MCP discovery metadata
 */
export async function GET(req: NextRequest) {
  const authResult = await authenticateMcpRequest(req)

  // Check for SSE request
  const acceptHeader = req.headers.get("accept") || ""
  const url = new URL(req.url)
  const isSse = acceptHeader.includes("text/event-stream") || url.searchParams.get("sse") === "true"

  if (isSse) {
    if (!authResult.authenticated) {
      const wwwAuth = await buildWwwAuthenticateHeader(req)
      return new NextResponse("Unauthorized: Invalid or missing credentials\n", {
        status: 401,
        headers: { ...CORS_HEADERS, "WWW-Authenticate": wwwAuth },
      })
    }

    const sessionId = crypto.randomUUID()
    const apiKeyParam = url.searchParams.get("apiKey") ? `&apiKey=${encodeURIComponent(url.searchParams.get("apiKey")!)}` : ""
    const messageEndpoint = `/api/mcp/message?sessionId=${sessionId}${apiKeyParam}`

    const encoder = new TextEncoder()
    const stream = new ReadableStream({
      start(controller) {
        // 1. Send the standard MCP 'endpoint' event
        controller.enqueue(encoder.encode(`event: endpoint\ndata: ${messageEndpoint}\n\n`))

        // Keep-alive ping every 15s
        const interval = setInterval(() => {
          try {
            controller.enqueue(encoder.encode(`event: ping\ndata: {}\n\n`))
          } catch {
            clearInterval(interval)
          }
        }, 15000)

        req.signal.addEventListener("abort", () => {
          clearInterval(interval)
        })
      },
    })

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        "Connection": "keep-alive",
        "Access-Control-Allow-Origin": "*",
      },
    })
  }

  // Standard JSON discovery info
  return NextResponse.json({
    status: "online",
    server: MCP_SERVER_INFO,
    authenticated: authResult.authenticated,
    user: authResult.authenticated ? authResult.user?.email || authResult.user?.name : null,
    capabilities: {
      tools: MCP_TOOLS.map((t) => ({ name: t.name, description: t.description })),
      resources: MCP_RESOURCES,
      prompts: MCP_PROMPTS.map((p) => ({ name: p.name, description: p.description })),
    },
    connectInstructions: {
      http: "Send POST JSON-RPC 2.0 requests to this endpoint with 'Authorization: Bearer <API_KEY>'",
      sse: "Connect with 'Accept: text/event-stream' to initiate an MCP SSE session",
      stdio: "Use scripts/mcp-server.js in Claude Desktop or Cursor with MAAKURA_API_KEY environment variable",
    },
  })
}
