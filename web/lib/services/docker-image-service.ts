import { execFile } from "child_process"
import { promisify } from "util"
import { SettingsService } from "../settings"

const execFileAsync = promisify(execFile)

export interface ImageCheckResult {
  exists: boolean
  location: "local" | "registry" | "none"
  imageId?: string
  sizeBytes?: number
  repoDigests?: string[]
  created?: string
  digestMatch?: boolean
  error?: string
}

// In-memory cache with short TTL (20 seconds) to avoid spawning repetitive CLI processes
interface CacheEntry {
  result: ImageCheckResult
  expiresAt: number
}

const cache = new Map<string, CacheEntry>()
const CACHE_TTL_MS = 20_000

export class DockerImageService {
  /**
   * Check whether a Docker image exists locally in the Docker daemon or in a remote registry.
   */
  static async checkImage(
    imageRef: string,
    expectedDigest?: string | null
  ): Promise<ImageCheckResult> {
    const trimmed = (imageRef || "").trim()
    if (!trimmed) {
      return {
        exists: false,
        location: "none",
        error: "No image reference provided",
      }
    }

    const cacheKey = `${trimmed}::${expectedDigest || ""}`
    const cached = cache.get(cacheKey)
    if (cached && cached.expiresAt > Date.now()) {
      return cached.result
    }

    let result: ImageCheckResult

    // 1. Try local Docker daemon inspect
    const localResult = await this.inspectLocal(trimmed, expectedDigest)
    if (localResult.exists) {
      result = localResult
    } else {
      // 2. If not found locally, check remote registry
      const registryResult = await this.inspectRegistry(trimmed)
      if (registryResult.exists) {
        result = registryResult
      } else {
        result = {
          exists: false,
          location: "none",
          error:
            localResult.error ||
            registryResult.error ||
            `Image "${trimmed}" not found in local Docker daemon or connected registry.`,
        }
      }
    }

    cache.set(cacheKey, {
      result,
      expiresAt: Date.now() + CACHE_TTL_MS,
    })

    return result
  }

  /**
   * Batch inspect images for multiple deployments
   */
  static async checkDeployments(
    deployments: Array<{ id: string; image: string; imageDigest?: string | null }>
  ): Promise<Record<string, ImageCheckResult>> {
    const results: Record<string, ImageCheckResult> = {}
    await Promise.all(
      deployments.map(async (dep) => {
        try {
          const res = await this.checkImage(dep.image, dep.imageDigest)
          results[dep.id] = res
        } catch (err: any) {
          results[dep.id] = {
            exists: false,
            location: "none",
            error: err.message || "Failed to inspect image",
          }
        }
      })
    )
    return results
  }

  /**
   * Inspect Docker image locally using `docker image inspect`
   */
  private static async inspectLocal(
    imageRef: string,
    expectedDigest?: string | null
  ): Promise<ImageCheckResult> {
    try {
      const { stdout } = await execFileAsync("docker", ["image", "inspect", imageRef], {
        timeout: 4000,
        windowsHide: true,
      })

      const parsed = JSON.parse(stdout)
      if (!Array.isArray(parsed) || parsed.length === 0) {
        return { exists: false, location: "none" }
      }

      const info = parsed[0]
      const id: string = info.Id || ""
      const sizeBytes: number = info.Size || 0
      const repoDigests: string[] = Array.isArray(info.RepoDigests) ? info.RepoDigests : []
      const created: string = info.Created || ""

      let digestMatch = true
      if (expectedDigest) {
        const cleanExpected = expectedDigest.replace(/^.*@/, "").trim()
        const cleanId = id.replace(/^sha256:/, "")
        const inDigests = repoDigests.some((d) => d.includes(cleanExpected))
        const inId = cleanId.includes(cleanExpected) || cleanExpected.includes(cleanId)
        digestMatch = inDigests || inId
      }

      return {
        exists: true,
        location: "local",
        imageId: id,
        sizeBytes,
        repoDigests,
        created,
        digestMatch,
      }
    } catch (err: any) {
      return {
        exists: false,
        location: "none",
        error: err.message || "Image not found locally",
      }
    }
  }

  /**
   * Check remote container registry for image availability (Docker Hub, GHCR, etc.)
   */
  private static async inspectRegistry(imageRef: string): Promise<ImageCheckResult> {
    try {
      const { host, repo, tag } = this.parseImageRef(imageRef)
      const settings = await SettingsService.getAll().catch(() => ({} as any))

      if (host === "docker.io" || !host.includes(".")) {
        // Docker Hub registry API check
        // repo format: namespace/repository (or library/ubuntu for official)
        const fullRepo = repo.includes("/") ? repo : `library/${repo}`
        const url = `https://hub.docker.com/v2/repositories/${fullRepo}/tags/${encodeURIComponent(
          tag || "latest"
        )}`

        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), 3500)

        const res = await fetch(url, {
          signal: controller.signal,
          headers: { "User-Agent": "Scrapy-Platform-ImageChecker" },
        }).finally(() => clearTimeout(timer))

        if (res.ok) {
          return {
            exists: true,
            location: "registry",
          }
        }
      } else if (host === "ghcr.io") {
        // GitHub Container Registry API check
        const url = `https://ghcr.io/v2/${repo}/manifests/${encodeURIComponent(tag || "latest")}`
        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), 3500)

        const headers: Record<string, string> = {
          Accept: "application/vnd.docker.distribution.manifest.v2+json",
        }
        if (settings?.containerRegistryToken) {
          headers["Authorization"] = `Bearer ${settings.containerRegistryToken}`
        }

        const res = await fetch(url, {
          signal: controller.signal,
          headers,
        }).finally(() => clearTimeout(timer))

        if (res.ok) {
          return {
            exists: true,
            location: "registry",
          }
        }
      }

      return {
        exists: false,
        location: "none",
        error: `Image not found in registry ${host}`,
      }
    } catch {
      return {
        exists: false,
        location: "none",
        error: "Registry check failed or timed out",
      }
    }
  }

  /**
   * Parse image reference into host, repo, and tag
   */
  private static parseImageRef(imageRef: string): { host: string; repo: string; tag: string } {
    let host = "docker.io"
    let remainder = imageRef

    const slashIdx = imageRef.indexOf("/")
    if (slashIdx !== -1) {
      const firstSegment = imageRef.slice(0, slashIdx)
      if (firstSegment.includes(".") || firstSegment.includes(":")) {
        host = firstSegment
        remainder = imageRef.slice(slashIdx + 1)
      }
    }

    let repo = remainder
    let tag = "latest"

    const colonIdx = remainder.lastIndexOf(":")
    if (colonIdx !== -1) {
      repo = remainder.slice(0, colonIdx)
      tag = remainder.slice(colonIdx + 1)
    }

    return { host, repo, tag }
  }
}
