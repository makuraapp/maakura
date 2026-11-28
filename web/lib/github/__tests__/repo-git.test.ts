import { describe, it, expect, vi, beforeEach } from "vitest"
import fs from "fs/promises"

vi.mock("child_process", () => ({
  execFile: vi.fn((cmd: string, args: string[], opts: any, cb: any) => {
    const callback = typeof opts === "function" ? opts : cb
    if (callback) {
      callback(new Error("Failed with token secret_token_xyz_999 in git push"), { stdout: "", stderr: "" })
    }
  }),
}))

import { pushCodeToGitHubRepository } from "../repo-git"

describe("pushCodeToGitHubRepository", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("fails early if token is not provided", async () => {
    const res = await pushCodeToGitHubRepository({
      localCodeDir: "D:/fake/path",
      repoFullName: "owner/repo",
      token: "",
    })

    expect(res.success).toBe(false)
    expect(res.error).toContain("Authentication token is required")
  })

  it("fails if code directory does not exist", async () => {
    vi.spyOn(fs, "stat").mockRejectedValue(new Error("ENOENT: no such file or directory"))

    const res = await pushCodeToGitHubRepository({
      localCodeDir: "D:/fake/path/nonexistent",
      repoFullName: "owner/repo",
      token: "ghp_mock_token_123",
    })

    expect(res.success).toBe(false)
    expect(res.error).toContain("Code directory does not exist")
  })

  it("masks token in errors if git command fails", async () => {
    vi.spyOn(fs, "stat").mockResolvedValue({ isDirectory: () => true } as any)
    vi.spyOn(fs, "access").mockResolvedValue(undefined)

    const res = await pushCodeToGitHubRepository({
      localCodeDir: "D:/fake/path/code",
      repoFullName: "owner/repo",
      token: "secret_token_xyz_999",
    })

    expect(res.success).toBe(false)
    expect(res.error).not.toContain("secret_token_xyz_999")
    expect(res.error).toContain("***")
  })
})
