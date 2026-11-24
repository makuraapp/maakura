import { describe, expect, it, vi, beforeEach } from "vitest"
import { ApiKeyService } from "../api-key-service"

const mocks = vi.hoisted(() => ({ sql: vi.fn() }))
vi.mock("../../prisma", () => ({
  db: { sql: mocks.sql },
}))

describe("ApiKeyService", () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it("generates raw key starting with mk_live_", () => {
    const key = ApiKeyService.generateRawKey()
    expect(key).toMatch(/^mk_live_[0-9a-f]{48}$/)
  })

  it("hashes key deterministically with SHA-256", () => {
    const key = "mk_live_1234567890abcdef"
    const hash1 = ApiKeyService.hashKey(key)
    const hash2 = ApiKeyService.hashKey(key)
    expect(hash1).toBe(hash2)
    expect(hash1).toHaveLength(64)
  })

  it("creates a new API key in database", async () => {
    const now = new Date()
    mocks.sql.mockResolvedValueOnce([
      {
        id: "key-uuid-1",
        name: "Claude Desktop",
        key_prefix: "mk_live_1234567",
        role: "admin",
        project_id: null,
        user_id: "f9498cbc-8879-4371-939a-ea929da79f95",
        expires_at: null,
        last_used_at: null,
        created_at: now,
        updated_at: now,
      },
    ])

    const res = await ApiKeyService.createKey({
      name: "Claude Desktop",
      userId: "f9498cbc-8879-4371-939a-ea929da79f95",
      role: "admin",
    })

    expect(res.rawKey).toMatch(/^mk_live_/)
    expect(res.apiKey.name).toBe("Claude Desktop")
    expect(res.apiKey.role).toBe("admin")
    expect(res.apiKey.userId).toBe("f9498cbc-8879-4371-939a-ea929da79f95")
    expect(mocks.sql).toHaveBeenCalled()
    // Verify parameters do not contain ::uuid string interpolation
    const sqlCalls = mocks.sql.mock.calls[0]
    expect(sqlCalls).not.toContain("f9498cbc-8879-4371-939a-ea929da79f95::uuid")
  })

  it("validates a correct API key", async () => {
    const rawKey = "mk_live_validkey123"
    mocks.sql.mockResolvedValueOnce([
      {
        id: "key-1",
        name: "Cursor Agent",
        role: "developer",
        project_id: null,
        user_id: "user-1",
        expires_at: null,
        u_id: "user-1",
        u_name: "Test User",
        u_email: "test@example.com",
        u_role: "developer",
      },
    ])

    const res = await ApiKeyService.validateKey(rawKey)
    expect(res.valid).toBe(true)
    expect(res.apiKey?.name).toBe("Cursor Agent")
    expect(res.user?.email).toBe("test@example.com")
  })

  it("rejects an invalid API key", async () => {
    mocks.sql.mockResolvedValueOnce([])
    const res = await ApiKeyService.validateKey("mk_live_nonexistent")
    expect(res.valid).toBe(false)
    expect(res.error).toBe("Invalid API key")
  })

  it("rejects an expired API key", async () => {
    mocks.sql.mockResolvedValueOnce([
      {
        id: "key-1",
        name: "Old Agent",
        role: "admin",
        project_id: null,
        user_id: "user-1",
        expires_at: new Date(Date.now() - 100000), // Expired in the past
      },
    ])

    const res = await ApiKeyService.validateKey("mk_live_expiredkey")
    expect(res.valid).toBe(false)
    expect(res.error).toBe("API key has expired")
  })
})
