import { NextRequest, NextResponse } from "next/server"
import { authenticateMcpRequest, toMcpAuthContext } from "@/lib/mcp/mcp-auth"
import { handleMcpMessage } from "@/lib/mcp/mcp-server"
import { JsonRpcRequest } from "@/lib/mcp/mcp-types"

export async function POST(req: NextRequest) {
  const authRes = await authenticateMcpRequest(req)
  if (!authRes.authenticated) {
    return NextResponse.json(
      { jsonrpc: "2.0", id: null, error: { code: -32000, message: "Unauthorized: Invalid or missing API key" } },
      { status: 401 }
    )
  }

  try {
    const body = await req.json()
    const response = await handleMcpMessage(body as JsonRpcRequest, toMcpAuthContext(authRes) || undefined)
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
