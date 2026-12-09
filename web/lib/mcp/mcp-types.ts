export interface JsonRpcRequest {
  jsonrpc: "2.0"
  id?: string | number | null
  method: string
  params?: any
}

export interface JsonRpcResponse {
  jsonrpc: "2.0"
  id?: string | number | null
  result?: any
  error?: {
    code: number
    message: string
    data?: any
  }
}

export interface McpToolDefinition {
  name: string
  description: string
  inputSchema: {
    type: "object"
    properties: Record<string, any>
    required?: string[]
  }
}

export interface McpResourceDefinition {
  uri: string
  name: string
  description?: string
  mimeType?: string
}

export interface McpPromptDefinition {
  name: string
  description: string
  arguments?: Array<{
    name: string
    description?: string
    required?: boolean
  }>
}

export interface McpToolCallResult {
  content: Array<{
    type: "text" | "image" | "resource"
    text?: string
    data?: string
    mimeType?: string
  }>
  isError?: boolean
}

/**
 * Authenticated identity of the caller, threaded from route-level authentication
 * (API key or dashboard session) into tool execution for RBAC enforcement.
 */
export interface McpAuthContext {
  userId: string
  name?: string
  email?: string
  /** Role declared on the API key (or session user); used as fallback when the identity has no workspace membership. */
  role?: string
  authMethod?: "api_key" | "oauth" | "session"
}
