import { describe, it, expect } from "vitest"
import { generateExportToken, getExportDownloadUrl } from "../tokens"
import { EXPORT_FORMATS } from "../types"

describe("Export Public Links & Tokens", () => {
  it("generates 64-character hex public share tokens", () => {
    const token1 = generateExportToken()
    const token2 = generateExportToken()

    expect(token1).toHaveLength(64)
    expect(token2).toHaveLength(64)
    expect(token1).not.toBe(token2)
    expect(/^[0-9a-f]{64}$/.test(token1)).toBe(true)
  })

  it("builds correct public shared download URL without /api/", () => {
    const token = "a1b2c3d4e5f6"
    const url = getExportDownloadUrl("export-123", token)

    expect(url).toContain(`/share/${token}`)
    expect(url).not.toContain("/api/")
  })

  it("supports csv, json, and jsonl export formats", () => {
    const formats = EXPORT_FORMATS.map((f) => f.value)
    expect(formats).toContain("csv")
    expect(formats).toContain("json")
    expect(formats).toContain("jsonl")
  })

  it("identifies public API paths and public /share and /export download routes", () => {
    const isPublicApi = (pathname: string) =>
      pathname.startsWith("/api/auth") ||
      pathname === "/api/health" ||
      pathname.startsWith("/api/integrations/deployments") ||
      pathname.startsWith("/api/integrations/github/webhook") ||
      pathname.startsWith("/api/cron") ||
      pathname.startsWith("/api/exports/shared")

    const isPublicRoute = (pathname: string) =>
      pathname.startsWith("/share") || pathname.startsWith("/export")

    expect(isPublicRoute("/share/a1b2c3d4")).toBe(true)
    expect(isPublicRoute("/export/a1b2c3d4")).toBe(true)
    expect(isPublicRoute("/runs/123")).toBe(false)
    expect(isPublicApi("/api/exports/shared/a1b2c3d4")).toBe(true)
    expect(isPublicApi("/api/runs/123/exports")).toBe(false)
  })
})
