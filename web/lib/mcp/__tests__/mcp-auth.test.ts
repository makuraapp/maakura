import { describe, expect, it, vi, beforeEach } from "vitest"
import { authenticateMcpRequest } from "../mcp-auth"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({
  apiKeyValidate: vi.fn(),
  auth: vi.fn(),
}))

vi.mock("@/lib/services/api-key-service", () => ({
  ApiKeyService: { validateKey: mocks.apiKeyValidate },
}))

vi.mock("@/auth", () => ({
  auth: mocks.auth,
}))

describe("authenticateMcpRequest", () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it("authenticates via valid static API key Bearer token", async () => {
    mocks.apiKeyValidate.mockResolvedValueOnce({
      valid: true,
      apiKey: { role: "developer", name: "Cursor Agent" },
      user: { id: "user-1", email: "user@example.com" },
    })

    const req = new NextRequest("http://localhost:3000/api/mcp", {
      headers: {
        authorization: "Bearer mk_live_1234567890abcdef",
      },
    })

    const res = await authenticateMcpRequest(req)
    expect(res.authenticated).toBe(true)
    expect(res.authMethod).toBe("api_key")
    expect(res.role).toBe("developer")
  })

  it("authenticates via x-api-key header", async () => {
    mocks.apiKeyValidate.mockResolvedValueOnce({
      valid: true,
      apiKey: { role: "admin", name: "Claude Desktop" },
      user: { id: "user-1", email: "admin@example.com" },
    })

    const req = new NextRequest("http://localhost:3000/api/mcp", {
      headers: {
        "x-api-key": "mk_live_headerkey",
      },
    })

    const res = await authenticateMcpRequest(req)
    expect(res.authenticated).toBe(true)
    expect(res.authMethod).toBe("api_key")
    expect(res.role).toBe("admin")
  })

  it("authenticates via ?apiKey= query param", async () => {
    mocks.apiKeyValidate.mockResolvedValueOnce({
      valid: true,
      apiKey: { role: "viewer", name: "Read Only Bot" },
      user: { id: "user-2", email: "bot@example.com" },
    })

    const req = new NextRequest("http://localhost:3000/api/mcp?apiKey=mk_live_querykey")

    const res = await authenticateMcpRequest(req)
    expect(res.authenticated).toBe(true)
    expect(res.authMethod).toBe("api_key")
    expect(res.role).toBe("viewer")
  })

  it("rejects request when no credentials provided", async () => {
    mocks.auth.mockResolvedValueOnce(null)
    const req = new NextRequest("http://localhost:3000/api/mcp")

    const res = await authenticateMcpRequest(req)
    expect(res.authenticated).toBe(false)
    expect(res.error).toContain("Missing API key")
  })
})
