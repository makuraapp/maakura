import { NextRequest, NextResponse } from "next/server"
import { ApiKeyService } from "@/lib/services/api-key-service"
import { auth } from "@/auth"
import { handleMcpMessage, MCP_SERVER_INFO } from "@/lib/mcp/mcp-server"
import { MCP_TOOLS } from "@/lib/mcp/mcp-tools"
import { MCP_RESOURCES } from "@/lib/mcp/mcp-resources"
import { MCP_PROMPTS } from "@/lib/mcp/mcp-prompts"
import { JsonRpcRequest } from "@/lib/mcp/mcp-types"

/**
 * Authenticate incoming MCP request via Bearer token, x-api-key, query param, or session
 */
async function authenticateMcpRequest(req: NextRequest): Promise<{
  authenticated: boolean
  error?: string
  user?: any
  role?: string
}> {
  // 1. Authorization header: "Bearer mk_live_..."
  const authHeader = req.headers.get("authorization") || ""
  if (authHeader.startsWith("Bearer ")) {
    const rawKey = authHeader.replace(/^Bearer\s+/i, "").trim()
    const result = await ApiKeyService.validateKey(rawKey)
    if (result.valid) {
      return { authenticated: true, user: result.user, role: result.apiKey?.role }
    }
    return { authenticated: false, error: result.error || "Invalid API key" }
  }

  // 2. x-api-key header
  const xApiKey = req.headers.get("x-api-key")
  if (xApiKey) {
    const result = await ApiKeyService.validateKey(xApiKey)
    if (result.valid) {
      return { authenticated: true, user: result.user, role: result.apiKey?.role }
    }
    return { authenticated: false, error: result.error || "Invalid API key" }
  }

  // 3. Query param ?apiKey=mk_live_...
  const url = new URL(req.url)
  const queryKey = url.searchParams.get("apiKey")
  if (queryKey) {
    const result = await ApiKeyService.validateKey(queryKey)
    if (result.valid) {
      return { authenticated: true, user: result.user, role: result.apiKey?.role }
    }
    return { authenticated: false, error: result.error || "Invalid API key" }
  }

  // 4. Session auth fallback (for in-browser calls/testing)
  try {
    const session = await auth()
    if (session?.user) {
      return { authenticated: true, user: session.user, role: (session.user as any).role || "admin" }
    }
  } catch {}

  return {
    authenticated: false,
    error: "Unauthorized: Missing Maakura API key. Provide via 'Authorization: Bearer mk_live_...' or '?apiKey=' query param.",
  }
}

/**
 * POST /api/mcp
 * Standard MCP JSON-RPC 2.0 handler
 */
export async function POST(req: NextRequest) {
  const authResult = await authenticateMcpRequest(req)
  if (!authResult.authenticated) {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: {
          code: -32000,
          message: authResult.error || "Unauthorized",
        },
      },
      { status: 401 }
    )
  }

  try {
    const body = await req.json()

    // Handle batch JSON-RPC requests
    if (Array.isArray(body)) {
      const responses = await Promise.all(
        body.map(async (item: JsonRpcRequest) => {
          return handleMcpMessage(item)
        })
      )
      return NextResponse.json(responses.filter(Boolean))
    }

    // Handle single JSON-RPC request
    const response = await handleMcpMessage(body as JsonRpcRequest)
    if (!response) {
      return new NextResponse(null, { status: 204 })
    }

    return NextResponse.json(response)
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
      { status: 400 }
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
      return new NextResponse("Unauthorized: Invalid or missing API key\n", { status: 401 })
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
