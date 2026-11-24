import http from "node:http"
import { execFile } from "child_process"
import { promisify } from "util"
import { SettingsService } from "../settings"

const execFileAsync = promisify(execFile)

export interface ImageCheckResult {
  // null means the check could not determine availability, not that the image is missing.
  exists: boolean | null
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

interface LocalImageEntry {
  ref: string
  id: string
  repo: string
  tag: string
}

const cache = new Map<string, CacheEntry>()
const CACHE_TTL_MS = 30_000
const NEGATIVE_CACHE_TTL_MS = 8_000

export type DockerApiTransport = (
  method: "GET" | "POST" | "DELETE",
  path: string,
  timeoutMs?: number
) => Promise<{ status: number; data: any }>

let customApiTransport: DockerApiTransport | null = null

export function setDockerApiTransportForTesting(transport: DockerApiTransport | null): void {
  customApiTransport = transport
}

interface DockerConnectionOptions {
  socketPath?: string
  host?: string
  port?: number
  protocol?: "http:" | "https:"
}

function getDockerConnectionOptions(): DockerConnectionOptions {
  const dockerHost = process.env.DOCKER_HOST?.trim()
  if (dockerHost) {
    if (dockerHost.startsWith("unix://")) {
      return { socketPath: dockerHost.replace(/^unix:\/\//, "") }
    }
    if (dockerHost.startsWith("npipe://")) {
      return { socketPath: dockerHost.replace(/^npipe:\/\//, "").replace(/\//g, "\\") }
    }
    if (dockerHost.startsWith("tcp://") || dockerHost.startsWith("http://") || dockerHost.startsWith("https://")) {
      try {
        const url = new URL(dockerHost.replace(/^tcp:/, "http:"))
        return {
          host: url.hostname,
          port: parseInt(url.port || "2375", 10),
          protocol: (url.protocol as "http:" | "https:") || "http:",
        }
      } catch {
        // Fall through
      }
    }
  }

  if (process.platform === "win32") {
    return { socketPath: "//./pipe/docker_engine" }
  }
  return { socketPath: "/var/run/docker.sock" }
}

function dockerApiRequest<T = any>(
  method: "GET" | "POST" | "DELETE",
  path: string,
  timeoutMs = 4000
): Promise<{ status: number; data: T }> {
  if (customApiTransport) {
    return customApiTransport(method, path, timeoutMs)
  }

  if (process.env.VITEST && process.env.ENABLE_TEST_DOCKER_API !== "true") {
    return Promise.reject(new Error("Docker socket bypassed in test environment"))
  }

  return new Promise((resolve, reject) => {
    const conn = getDockerConnectionOptions()
    const reqOptions: http.RequestOptions = {
      method,
      path,
      headers: {
        Host: "docker",
        Accept: "application/json",
      },
      timeout: timeoutMs,
      ...(conn.socketPath ? { socketPath: conn.socketPath } : { host: conn.host, port: conn.port }),
    }

    const req = http.request(reqOptions, (res) => {
      let body = ""
      res.on("data", (chunk) => {
        body += chunk
      })
      res.on("end", () => {
        try {
          const parsed = body ? JSON.parse(body) : null
          resolve({ status: res.statusCode || 200, data: parsed })
        } catch {
          if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
            resolve({ status: res.statusCode, data: body as any })
          } else {
            resolve({ status: res.statusCode || 500, data: null as any })
          }
        }
      })
    })

    req.on("timeout", () => {
      req.destroy(new Error(`Docker API request timed out after ${timeoutMs}ms`))
    })

    req.on("error", (err) => {
      reject(err)
    })

    req.end()
  })
}

function isNoSuchImageError(err: any): boolean {
  if (!err) return false
  if (err.statusCode === 404 || err.status === 404) return true

  const errText = `${err.stderr || ""} ${err.stdout || ""} ${err.message || ""}`
  return /No such image:|reference does not exist|tag does not exist|No such id:/i.test(errText)
}

export class DockerImageService {
  /**
   * Clear in-memory image check cache
   */
  static clearCache(): void {
    cache.clear()
  }

  /**
   * Check whether a Docker image exists locally in the Docker daemon or in a remote registry.
   */
  static async checkImage(
    imageRef: string,
    expectedDigest?: string | null,
    gitCommit?: string | null,
    localInventory?: LocalImageEntry[]
  ): Promise<ImageCheckResult> {
    const trimmed = (imageRef || "").trim()
    if (!trimmed) {
      return {
        exists: false,
        location: "none",
        error: "No image reference provided",
      }
    }

    const cacheKey = `${trimmed}::${expectedDigest || ""}::${gitCommit || ""}`
    const cached = cache.get(cacheKey)
    if (cached && cached.expiresAt > Date.now()) {
      return cached.result
    }

    let result: ImageCheckResult

    // 1. Try local Docker daemon inspect (with digest and commit matching)
    const localResult = await this.inspectLocal(trimmed, expectedDigest, gitCommit, localInventory)
    if (localResult.exists) {
      result = localResult
    } else {
      // 2. If not found locally, check remote registry
      const registryResult = await this.inspectRegistry(trimmed)
      if (registryResult.exists) {
        result = registryResult
      } else {
        result = {
          exists: localResult.exists === false && registryResult.exists === false ? false : null,
          location: "none",
          error:
            localResult.error ||
            registryResult.error ||
            `Image "${trimmed}" not found in local Docker daemon or connected registry.`,
        }
      }
    }

    // Cache positive results so newly built or pulled images are detected immediately
    if (result.exists === true) {
      cache.set(cacheKey, {
        result,
        expiresAt: Date.now() + CACHE_TTL_MS,
      })
    }

    return result
  }

  /**
   * Batch inspect images for multiple deployments with fast-path local inventory pre-fetching
   */
  static async checkDeployments(
    deployments: Array<{ id: string; image: string; imageDigest?: string | null; gitCommit?: string | null }>
  ): Promise<Record<string, ImageCheckResult>> {
    const results: Record<string, ImageCheckResult> = {}
    if (!deployments || deployments.length === 0) return results

    // 1. Check cache first
    const uncached: Array<{ id: string; image: string; imageDigest?: string | null; gitCommit?: string | null }> = []
    for (const dep of deployments) {
      const trimmed = (dep.image || "").trim()
      const cacheKey = `${trimmed}::${dep.imageDigest || ""}::${dep.gitCommit || ""}`
      const cached = cache.get(cacheKey)
      if (cached && cached.expiresAt > Date.now()) {
        results[dep.id] = cached.result
      } else {
        uncached.push(dep)
      }
    }

    if (uncached.length === 0) return results

    // 2. Fast-path: Pre-fetch all local images in ONE single command / API call (sub-200ms)
    let localInventory: LocalImageEntry[] | undefined
    try {
      const res = await dockerApiRequest<any[]>("GET", "/images/json", 3000)
      if (res.status === 200 && Array.isArray(res.data)) {
        localInventory = []
        for (const img of res.data) {
          const id = (img.Id || "").trim()
          const repoTags: string[] = Array.isArray(img.RepoTags) ? img.RepoTags : []
          for (const tagRef of repoTags) {
            const [repo, tag] = tagRef.split(":")
            localInventory.push({
              ref: tagRef.trim(),
              id,
              repo: (repo || "").trim(),
              tag: (tag || "").trim(),
            })
          }
          if (repoTags.length === 0 && id) {
            localInventory.push({ ref: id, id, repo: "", tag: "" })
          }
        }
      }
    } catch {
      // Fall through to CLI
    }

    if (!localInventory) {
      try {
        const { stdout } = await execFileAsync("docker", ["images", "--format", "{{.Repository}}:{{.Tag}}\t{{.ID}}"], {
          timeout: 4000,
          windowsHide: true,
        })
        localInventory = []
        for (const line of stdout.split(/\r?\n/)) {
          const [ref, id] = line.split("\t")
          if (!ref || !id) continue
          const [repo, tag] = ref.split(":")
          localInventory.push({ ref: ref.trim(), id: id.trim(), repo: (repo || "").trim(), tag: (tag || "").trim() })
        }
      } catch {
        // Local daemon might be unreachable or timed out
      }
    }

    // 3. Process uncached deployments in parallel
    await Promise.all(
      uncached.map(async (dep) => {
        try {
          const res = await this.checkImage(dep.image, dep.imageDigest, dep.gitCommit, localInventory)
          results[dep.id] = res
        } catch (err: any) {
          results[dep.id] = {
            exists: null,
            location: "none",
            error: err.message || "Failed to inspect image",
          }
        }
      })
    )
    return results
  }

  /**
   * Remove or untag a Docker image locally.
   */
  static async removeImage(imageRef: string): Promise<boolean> {
    try {
      const trimmed = imageRef.trim()
      if (!trimmed) return false

      const refs = [trimmed]
      if (trimmed.startsWith("docker.io/")) {
        refs.push(trimmed.replace(/^docker\.io\//, ""))
      }

      for (const ref of refs) {
        let removed = false
        try {
          const res = await dockerApiRequest("DELETE", `/images/${encodeURIComponent(ref)}`, 10000)
          if (res.status === 200 || res.status === 404) {
            removed = true
          }
        } catch {
          // Fall through to CLI
        }

        if (!removed) {
          try {
            await execFileAsync("docker", ["image", "rm", ref], {
              timeout: 15000,
              windowsHide: true,
            })
          } catch (err: any) {
            if (!isNoSuchImageError(err)) {
              console.warn(`[DockerImageService] Failed to remove ${ref}:`, err.message)
            }
          }
        }
        cache.delete(ref)
      }
      return true
    } catch {
      return false
    }
  }

  /**
   * Prune dangling/untagged images in the local Docker daemon.
   */
  static async pruneDanglingImages(): Promise<{ success: boolean; output?: string }> {
    try {
      const res = await dockerApiRequest("POST", `/images/prune?filters=${encodeURIComponent(JSON.stringify({ dangling: ["true"] }))}`, 30000)
      if (res.status === 200 && res.data) {
        const reclaimed = res.data.SpaceReclaimed || 0
        const mb = (reclaimed / (1024 * 1024)).toFixed(1)
        return { success: true, output: `Total reclaimed space: ${mb}MB` }
      }
    } catch {
      // Fall through to CLI
    }

    try {
      const { stdout } = await execFileAsync("docker", ["image", "prune", "-f"], {
        timeout: 30000,
        windowsHide: true,
      })
      return { success: true, output: stdout.trim() }
    } catch (err: any) {
      console.warn("[DockerImageService] Failed to prune dangling images:", err.message)
      return { success: false }
    }
  }

  /**
   * Inspect Docker image locally using `docker image inspect` or direct Docker Engine API.
   * Also verifies presence via digest or commit SHA fallback and auto-tags local images.
   */
  private static async inspectLocal(
    imageRef: string,
    expectedDigest?: string | null,
    gitCommit?: string | null,
    localInventory?: LocalImageEntry[]
  ): Promise<ImageCheckResult> {
    const normalize = (value: string) => value.replace(/^.*@/, "").replace(/^sha256:/, "").trim()
    const cleanExpected = expectedDigest ? normalize(expectedDigest) : ""

    const tagLocal = async (source: string, target: string): Promise<void> => {
      const { repo, tag } = this.parseImageRef(target)
      try {
        const res = await dockerApiRequest(
          "POST",
          `/images/${encodeURIComponent(source)}/tag?repo=${encodeURIComponent(repo)}&tag=${encodeURIComponent(tag)}`,
          5000
        )
        if (res.status === 200 || res.status === 201) return
      } catch {
        // Fall through to CLI
      }
      try {
        await execFileAsync("docker", ["tag", source, target], { windowsHide: true })
      } catch {
        // Ignore tagging failure
      }
    }

    const inspectRaw = async (ref: string): Promise<any | null> => {
      // 1. Try direct Docker Engine API (socket / HTTP)
      try {
        const res = await dockerApiRequest("GET", `/images/${encodeURIComponent(ref)}/json`, 3000)
        if (res.status === 200 && res.data) {
          return res.data
        }
        if (res.status === 404) {
          return null
        }
      } catch (apiErr: any) {
        if (apiErr.status === 404 || apiErr.statusCode === 404) return null
        // Fall through to docker CLI inspect
      }

      // 2. Fallback to docker CLI inspect
      try {
        const { stdout } = await execFileAsync("docker", ["image", "inspect", ref], {
          timeout: 10000,
          windowsHide: true,
        })
        if (!stdout || !stdout.trim()) return null
        const parsed = JSON.parse(stdout)
        return Array.isArray(parsed) && parsed.length > 0 ? parsed[0] : null
      } catch (err: any) {
        if (isNoSuchImageError(err)) {
          return null
        }
        // Re-throw non-"no such image" errors (e.g. daemon inaccessible, timeout)
        throw err
      }
    }

    const buildSuccessResult = (info: any): ImageCheckResult => {
      const id: string = info.Id || ""
      const sizeBytes: number = info.Size || 0
      const repoDigests: string[] = Array.isArray(info.RepoDigests) ? info.RepoDigests : []
      const created: string = info.Created || ""

      let digestMatch = true
      if (cleanExpected) {
        digestMatch = [id, ...repoDigests, info.Descriptor?.digest || ""]
          .some((digest) => normalize(digest) === cleanExpected)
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
    }

    try {
      const altRef = imageRef.startsWith("docker.io/")
        ? imageRef.replace(/^docker\.io\//, "")
        : `docker.io/${imageRef}`

      // Fast-path: Check against pre-fetched local Docker inventory in memory
      if (localInventory) {
        const commitMatch = (gitCommit ? gitCommit.slice(0, 7) : "") ||
          (imageRef.match(/[-:]([0-9a-f]{7,40})$/i)?.[1] ?? "")
        const { repo: parsedRepo } = this.parseImageRef(imageRef)
        const cleanRepo = parsedRepo.replace(/^library\//, "")

        let matchedRefOrId: string | null = null
        let matchedNeedsTagging = false

        for (const entry of localInventory) {
          if (entry.ref === imageRef || entry.ref === altRef) {
            matchedRefOrId = entry.ref
            if (entry.ref === altRef && entry.ref !== imageRef) {
              matchedNeedsTagging = true
            }
            break
          }

          if (cleanExpected) {
            if (normalize(entry.id) === cleanExpected || entry.ref.includes(cleanExpected)) {
              matchedRefOrId = entry.id
              matchedNeedsTagging = true
              break
            }
          }

          if (commitMatch && commitMatch.length >= 7) {
            const matchesRepo = entry.ref.includes(cleanRepo) || cleanRepo.includes(entry.repo)
            const matchesCommit = entry.ref.includes(commitMatch)
            if (matchesRepo && matchesCommit) {
              matchedRefOrId = entry.id
              matchedNeedsTagging = true
              break
            }
          }
        }

        if (!matchedRefOrId) {
          return {
            exists: false,
            location: "none",
            error: "Image not found locally",
          }
        }

        const matchedInfo = await inspectRaw(matchedRefOrId)
        if (matchedInfo) {
          if (matchedNeedsTagging) {
            tagLocal(matchedRefOrId, imageRef).catch(() => {})
          }
          return buildSuccessResult(matchedInfo)
        }
        return {
          exists: false,
          location: "none",
          error: "Image not found locally",
        }
      }

      // 1. Direct inspect by imageRef
      let info = await inspectRaw(imageRef)
      if (info) return buildSuccessResult(info)

      // 2. Try alternate repository prefix (with / without docker.io/)
      info = await inspectRaw(altRef)
      if (info) {
        tagLocal(altRef, imageRef).catch(() => {})
        return buildSuccessResult(info)
      }

      // 3. Try inspect by expectedDigest (e.g. sha256:... or repo@sha256:...)
      if (cleanExpected) {
        const candidates = [
          expectedDigest!,
          `sha256:${cleanExpected}`,
          cleanExpected,
        ]
        for (const cand of candidates) {
          info = await inspectRaw(cand)
          if (info) {
            tagLocal(cand, imageRef).catch(() => {})
            return buildSuccessResult(info)
          }
        }
      }

      // 4. Try matching local images by repository and commit SHA
      const commitMatch = (gitCommit ? gitCommit.slice(0, 7) : "") ||
        (imageRef.match(/[-:]([0-9a-f]{7,40})$/i)?.[1] ?? "")

      if (commitMatch && commitMatch.length >= 7) {
        try {
          const { stdout } = await execFileAsync("docker", ["images", "--format", "{{.Repository}}:{{.Tag}}\t{{.ID}}"], {
            timeout: 5000,
            windowsHide: true,
          })
          const { repo } = this.parseImageRef(imageRef)
          const cleanRepo = repo.replace(/^library\//, "")
          const lines = stdout.split(/\r?\n/)

          for (const line of lines) {
            const [entryRef, entryId] = line.split("\t")
            if (!entryRef || !entryId) continue

            const matchesRepo = entryRef.includes(cleanRepo) || cleanRepo.includes(entryRef.split(":")[0])
            const matchesCommit = entryRef.includes(commitMatch)

            if (matchesRepo && matchesCommit) {
              const matchedInfo = await inspectRaw(entryId)
              if (matchedInfo) {
                await tagLocal(entryId, imageRef).catch(() => {})
                return buildSuccessResult(matchedInfo)
              }
            }
          }
        } catch {
          // Ignore listing errors and fall through
        }
      }

      return {
        exists: false,
        location: "none",
        error: "Image not found locally",
      }
    } catch (err: any) {
      const isMissing = isNoSuchImageError(err)
      return {
        exists: isMissing ? false : null,
        location: "none",
        error: err.message || (isMissing ? "Image not found locally" : "Local Docker daemon check unavailable"),
      }
    }
  }

  /**
   * Check remote container registry for image availability (Docker Hub, GHCR, etc.)
   */
  private static async inspectRegistry(imageRef: string): Promise<ImageCheckResult> {
    try {
      const { host, repo, tag } = this.parseImageRef(imageRef)
      const settings = await SettingsService.getAll().catch(() => null)
      const registryHost = host === "docker.io" ? "registry-1.docker.io" : host
      const url = `https://${registryHost}/v2/${repo}/manifests/${encodeURIComponent(tag)}`
      const headers: Record<string, string> = {
        Accept: [
          "application/vnd.oci.image.index.v1+json",
          "application/vnd.oci.image.manifest.v1+json",
          "application/vnd.docker.distribution.manifest.list.v2+json",
          "application/vnd.docker.distribution.manifest.v2+json",
        ].join(", "),
      }
      const request = (target: string, requestHeaders: Record<string, string>) => fetch(target, {
        headers: requestHeaders,
        signal: AbortSignal.timeout(1500),
        cache: "no-store",
        redirect: "error",
      })
      const configuredHost = this.parseImageRef(`${(settings?.containerRegistry || "docker.io").replace(/^https?:\/\//, "").replace(/\/$/, "")}/placeholder`).host
      const basicAuth = configuredHost === host && settings?.containerRegistryUsername && settings?.containerRegistryPassword
        ? `Basic ${Buffer.from(`${settings.containerRegistryUsername}:${settings.containerRegistryPassword}`).toString("base64")}`
        : undefined
      let res = await request(url, headers)
      if (res.status === 401) {
        const challenge = res.headers.get("www-authenticate") || ""
        if (/^Bearer\s/i.test(challenge)) {
          const params = Object.fromEntries(Array.from(challenge.matchAll(/(\w+)="([^"]*)"/g), (match) => [match[1].toLowerCase(), match[2]]))
          const tokenUrl = new URL(params.realm)
          // Never forward saved credentials to an arbitrary challenge URL.
          if (tokenUrl.protocol !== "https:" || (tokenUrl.host !== registryHost && !(host === "docker.io" && tokenUrl.host === "auth.docker.io"))) {
            return { exists: null, location: "none", error: "Registry authentication endpoint could not be verified" }
          }
          if (params.service) tokenUrl.searchParams.set("service", params.service)
          tokenUrl.searchParams.set("scope", `repository:${repo}:pull`)
          const tokenResponse = await request(tokenUrl.toString(), basicAuth ? { Authorization: basicAuth } : {})
          if (!tokenResponse.ok) {
            return { exists: null, location: "none", error: `Registry authentication failed (${tokenResponse.status})` }
          }
          const tokenData = await tokenResponse.json()
          const token = tokenData.token || tokenData.access_token
          if (!token) return { exists: null, location: "none", error: "Registry returned no access token" }
          res = await request(url, { ...headers, Authorization: `Bearer ${token}` })
        } else if (/^Basic\s/i.test(challenge) && basicAuth) {
          res = await request(url, { ...headers, Authorization: basicAuth })
        }
      }
      if (res.ok) return { exists: true, location: "registry" }

      return {
        exists: res.status === 404 ? false : null,
        location: "none",
        error: res.status === 404 ? `Image not found in registry ${host}` : `Registry check unavailable (${res.status})`,
      }
    } catch {
      return {
        exists: null,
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
      if (firstSegment.includes(".") || firstSegment.includes(":") || firstSegment === "localhost") {
        host = firstSegment
        remainder = imageRef.slice(slashIdx + 1)
      }
    }

    let repo = remainder
    let tag = "latest"

    const atIdx = remainder.indexOf("@")
    if (atIdx !== -1) {
      tag = remainder.slice(atIdx + 1)
      remainder = remainder.slice(0, atIdx)
    }
    const colonIdx = remainder.lastIndexOf(":")
    repo = colonIdx !== -1 ? remainder.slice(0, colonIdx) : remainder
    if (colonIdx !== -1) {
      if (atIdx === -1) tag = remainder.slice(colonIdx + 1)
    }

    if (["index.docker.io", "registry-1.docker.io"].includes(host)) host = "docker.io"
    if (host === "docker.io" && !repo.includes("/")) repo = `library/${repo}`

    return { host, repo, tag }
  }
}
