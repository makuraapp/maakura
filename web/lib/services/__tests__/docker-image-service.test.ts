import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ exec: vi.fn(), settings: vi.fn(), fetch: vi.fn() }))
vi.mock("child_process", () => ({
  execFile: Object.assign(vi.fn(), { [Symbol.for("nodejs.util.promisify.custom")]: mocks.exec }),
}))
vi.mock("../../settings", () => ({ SettingsService: { getAll: mocks.settings } }))

let service: typeof import("../docker-image-service").DockerImageService
beforeEach(async () => {
  vi.resetModules()
  vi.resetAllMocks()
  vi.stubGlobal("fetch", mocks.fetch)
  mocks.settings.mockResolvedValue({})
  mocks.exec.mockRejectedValue({ stderr: "Error response from daemon: No such image: crawler:v1" })
  mocks.fetch.mockResolvedValue(new Response(null, { status: 404 }))
  service = (await import("../docker-image-service")).DockerImageService
})

describe("Docker image availability", () => {
  it("recognizes locally built images without repository digests", async () => {
    mocks.exec.mockResolvedValue({ stdout: JSON.stringify([{ Id: "sha256:abc", RepoDigests: [] }]) })
    expect(await service.checkImage("crawler:v1", "sha256:abc")).toMatchObject({ exists: true, location: "local", digestMatch: true })
    expect(mocks.fetch).not.toHaveBeenCalled()
  })

  it("recognizes OCI descriptor digests without matching partial IDs", async () => {
    mocks.exec.mockResolvedValue({ stdout: JSON.stringify([{ Id: "sha256:abcdef", Descriptor: { digest: "sha256:123" } }]) })
    expect(await service.checkImage("crawler:v1", "sha256:123")).toMatchObject({ exists: true, digestMatch: true })
    expect(await service.checkImage("crawler:v1", "sha256:abc")).toMatchObject({ exists: true, digestMatch: false })
  })

  it.each([
    { code: "ENOENT", message: "Docker CLI is not installed" },
    { stderr: "permission denied", message: "Docker socket is inaccessible" },
    { killed: true, message: "Docker timed out" },
  ])("does not label an inaccessible Docker daemon as missing: $message", async (error) => {
    mocks.exec.mockRejectedValue(error)
    expect(await service.checkImage("crawler:v1")).toMatchObject({ exists: null })
  })

  it.each([401, 403, 429, 500])("treats registry HTTP %i as unknown", async (status) => {
    mocks.fetch.mockResolvedValue(new Response(null, { status }))
    expect(await service.checkImage("crawler:v1")).toMatchObject({ exists: null })
  })

  it("reports missing only when both local Docker and registry confirm absence", async () => {
    expect(await service.checkImage("crawler:v1")).toMatchObject({ exists: false })
  })

  it("rechecks a missing image immediately after a build", async () => {
    expect((await service.checkImage("crawler:v1")).exists).toBe(false)
    mocks.exec.mockResolvedValue({ stdout: JSON.stringify([{ Id: "sha256:abc" }]) })
    expect((await service.checkImage("crawler:v1")).exists).toBe(true)
  })

  it.each([
    ["ubuntu@sha256:abc", "https://registry-1.docker.io/v2/library/ubuntu/manifests/sha256%3Aabc"],
    ["ghcr.io/org/crawler:v1@sha256:abc", "https://ghcr.io/v2/org/crawler/manifests/sha256%3Aabc"],
    ["localhost:5000/crawler:v1", "https://localhost:5000/v2/crawler/manifests/v1"],
  ])("checks the correct manifest for %s", async (ref, url) => {
    mocks.fetch.mockResolvedValue(new Response("{}"))
    expect((await service.checkImage(ref)).exists).toBe(true)
    expect(mocks.fetch).toHaveBeenCalledWith(url, expect.any(Object))
  })

  it("exchanges saved GHCR credentials for a registry bearer token", async () => {
    mocks.settings.mockResolvedValue({ containerRegistry: "ghcr.io", containerRegistryUsername: "user", containerRegistryPassword: "secret" })
    mocks.fetch.mockResolvedValueOnce(new Response(null, { status: 401, headers: {
      "www-authenticate": 'Bearer realm="https://ghcr.io/token",service="ghcr.io",scope="repository:org/crawler:pull"',
    } })).mockResolvedValueOnce(Response.json({ token: "access" })).mockResolvedValueOnce(new Response("{}"))
    expect((await service.checkImage("ghcr.io/org/crawler:v1")).exists).toBe(true)
    expect(mocks.fetch.mock.calls[1][1].headers.Authorization).toBe(`Basic ${Buffer.from("user:secret").toString("base64")}`)
    expect(mocks.fetch.mock.calls[2][1].headers.Authorization).toBe("Bearer access")
  })

  it("does not send registry credentials to an unrelated authentication host", async () => {
    mocks.settings.mockResolvedValue({ containerRegistry: "ghcr.io", containerRegistryUsername: "user", containerRegistryPassword: "secret" })
    mocks.fetch.mockResolvedValue(new Response(null, { status: 401, headers: {
      "www-authenticate": 'Bearer realm="https://unrelated.example/token"',
    } }))
    expect((await service.checkImage("ghcr.io/org/crawler:v1")).exists).toBeNull()
    expect(mocks.fetch).toHaveBeenCalledTimes(1)
  })

  it("finds and verifies local image by expected digest when tag is not directly found", async () => {
    mocks.exec.mockImplementation(async (_cmd: string, args: string[]) => {
      const target = args[args.length - 1]
      if (target && target.includes("abc12345")) {
        return { stdout: JSON.stringify([{ Id: "sha256:abc12345", RepoDigests: [] }]) }
      }
      if (args[0] === "tag") {
        return { stdout: "" }
      }
      throw { stderr: `Error response from daemon: No such image: ${target}` }
    })
    const res = await service.checkImage("crawler:missing-tag", "sha256:abc12345")
    expect(res).toMatchObject({ exists: true, location: "local", digestMatch: true })
  })

  it("finds and auto-tags local image by commit hash from sibling spider image", async () => {
    mocks.exec.mockImplementation(async (_cmd: string, args: string[]) => {
      if (args[0] === "images") {
        return { stdout: "org/crawler:spider_a-71ffbfb\tsha256:sibling123\n" }
      }
      const target = args[args.length - 1]
      if (target === "sha256:sibling123") {
        return { stdout: JSON.stringify([{ Id: "sha256:sibling123", RepoDigests: [] }]) }
      }
      if (args[0] === "tag") {
        return { stdout: "" }
      }
      throw { stderr: `Error response from daemon: No such image: ${target}` }
    })
    const res = await service.checkImage("org/crawler:spider_b-71ffbfb", null, "71ffbfb7d6b92fa")
    expect(res).toMatchObject({ exists: true, location: "local" })
  })

  it("removes a local docker image and invalidates cache", async () => {
    mocks.exec.mockResolvedValue({ stdout: "Untagged: crawler:v1\nDeleted: sha256:123\n" })
    const success = await service.removeImage("crawler:v1")
    expect(success).toBe(true)
    expect(mocks.exec).toHaveBeenCalledWith("docker", ["image", "rm", "crawler:v1"], expect.any(Object))
  })

  it("prunes dangling untagged images", async () => {
    mocks.exec.mockResolvedValue({ stdout: "Total reclaimed space: 413.8MB\n" })
    const result = await service.pruneDanglingImages()
    expect(result.success).toBe(true)
    expect(result.output).toContain("413.8MB")
    expect(mocks.exec).toHaveBeenCalledWith("docker", ["image", "prune", "-f"], expect.any(Object))
  })

  it("inspects and verifies images directly via Docker Engine API transport", async () => {
    const { setDockerApiTransportForTesting } = await import("../docker-image-service")
    try {
      setDockerApiTransportForTesting(async (method, path) => {
        if (method === "GET" && path.includes("crawler%3Av1")) {
          return {
            status: 200,
            data: {
              Id: "sha256:api123",
              Size: 1048576,
              RepoDigests: ["crawler@sha256:api123"],
              Created: "2026-11-24T00:00:00Z",
            },
          }
        }
        return { status: 404, data: null }
      })

      const res = await service.checkImage("crawler:v1")
      expect(res).toMatchObject({
        exists: true,
        location: "local",
        imageId: "sha256:api123",
      })
      // Should not fall back to CLI when API succeeds
      expect(mocks.exec).not.toHaveBeenCalled()
    } finally {
      setDockerApiTransportForTesting(null)
    }
  })

  it("handles fast-path batch inventory inspection via Docker Engine API", async () => {
    const { setDockerApiTransportForTesting } = await import("../docker-image-service")
    try {
      setDockerApiTransportForTesting(async (method, path) => {
        if (method === "GET" && path === "/images/json") {
          return {
            status: 200,
            data: [
              {
                Id: "sha256:dep123",
                RepoTags: ["my-org/my-crawler:v1.0"],
                Size: 500000,
              },
            ],
          }
        }
        if (method === "GET" && path.includes("my-org%2Fmy-crawler%3Av1.0")) {
          return {
            status: 200,
            data: {
              Id: "sha256:dep123",
              RepoTags: ["my-org/my-crawler:v1.0"],
              Size: 500000,
            },
          }
        }
        return { status: 404, data: null }
      })

      const batchRes = await service.checkDeployments([
        { id: "dep-1", image: "my-org/my-crawler:v1.0" },
      ])
      expect(batchRes["dep-1"]).toMatchObject({
        exists: true,
        location: "local",
        imageId: "sha256:dep123",
      })
    } finally {
      setDockerApiTransportForTesting(null)
    }
  })

  it("does not report missing when CLI returns docker not found error message", async () => {
    mocks.exec.mockRejectedValue(new Error("/bin/sh: docker: not found"))
    const res = await service.checkImage("crawler:v1")
    expect(res.exists).toBeNull()
  })
})
