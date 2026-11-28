import { JsonRpcRequest, JsonRpcResponse, McpAuthContext } from "./mcp-types"
import { MCP_TOOLS, executeMcpTool } from "./mcp-tools"
import { MCP_RESOURCES, readMcpResource } from "./mcp-resources"
import { MCP_PROMPTS, getMcpPrompt } from "./mcp-prompts"

export const MCP_SERVER_INFO = {
  name: "maakura",
  title: "Maakura Scrapy Platform MCP Server",
  version: "1.0.0",
  protocolVersion: "2024-11-05",
}

export async function handleMcpMessage(req: JsonRpcRequest, auth?: McpAuthContext): Promise<JsonRpcResponse | null> {
  // If it's a notification (no id), we process but do not return a response
  const isNotification = req.id === undefined || req.id === null

  const makeSuccess = (result: any): JsonRpcResponse => ({
    jsonrpc: "2.0",
    id: req.id,
    result,
  })

  const makeError = (code: number, message: string, data?: any): JsonRpcResponse => ({
    jsonrpc: "2.0",
    id: req.id,
    error: { code, message, data },
  })

  try {
    switch (req.method) {
      case "initialize": {
        const clientVersion = req.params?.protocolVersion || MCP_SERVER_INFO.protocolVersion
        return makeSuccess({
          protocolVersion: clientVersion,
          capabilities: {
            tools: { listChanged: false },
            resources: { subscribe: false, listChanged: false },
            prompts: { listChanged: false },
          },
          serverInfo: {
            name: MCP_SERVER_INFO.name,
            version: MCP_SERVER_INFO.version,
          },
          instructions:
            "Maakura is an enterprise Scrapy web crawling & workflow automation platform. Use the provided tools to manage scraping projects, run spiders with custom arguments, monitor crawl progress, retrieve execution logs, and export scraped items.",
        })
      }

      case "notifications/initialized": {
        return isNotification ? null : makeSuccess({})
      }

      case "ping": {
        return makeSuccess({})
      }

      case "tools/list": {
        return makeSuccess({
          tools: MCP_TOOLS,
        })
      }

      case "tools/call": {
        const toolName = req.params?.name
        const toolArgs = req.params?.arguments || {}
        if (!toolName) {
          return makeError(-32602, "Invalid params: 'name' is required for tools/call")
        }

        const result = await executeMcpTool(toolName, toolArgs, auth)
        return makeSuccess(result)
      }

      case "resources/list": {
        return makeSuccess({
          resources: MCP_RESOURCES,
        })
      }

      case "resources/read": {
        const uri = req.params?.uri
        if (!uri) {
          return makeError(-32602, "Invalid params: 'uri' is required for resources/read")
        }
        const resourceResult = await readMcpResource(uri)
        return makeSuccess(resourceResult)
      }

      case "prompts/list": {
        return makeSuccess({
          prompts: MCP_PROMPTS,
        })
      }

      case "prompts/get": {
        const promptName = req.params?.name
        const promptArgs = req.params?.arguments || {}
        if (!promptName) {
          return makeError(-32602, "Invalid params: 'name' is required for prompts/get")
        }
        const promptResult = getMcpPrompt(promptName, promptArgs)
        return makeSuccess(promptResult)
      }

      default:
        return makeError(-32601, `Method not found: "${req.method}"`)
    }
  } catch (err: any) {
    return makeError(-32603, `Internal error: ${err.message}`)
  }
}
