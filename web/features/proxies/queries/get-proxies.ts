import { db } from "@/lib/prisma"
import { maskProxyUrl } from "@/lib/utils"
import type {
  ProxyEntry,
  ProxyProfile,
  ProxyProfileSummary,
  ProxyRotationStrategy,
  ResolvedProxyConfig,
} from "../types"

function parseJsonField<T>(val: unknown, fallback: T): T {
  if (val === null || val === undefined) return fallback
  if (typeof val === "string") {
    try {
      return JSON.parse(val) as T
    } catch {
      return fallback
    }
  }
  return val as T
}

function normalizeProxies(raw: unknown): ProxyEntry[] {
  const arr = parseJsonField<any[]>(raw, [])
  if (!Array.isArray(arr)) return []
  const result: ProxyEntry[] = []
  for (const item of arr) {
    if (typeof item === "string") {
      const url = item.trim()
      if (url) result.push({ url, enabled: true })
    } else if (item && typeof item === "object" && item.url) {
      const url = String(item.url).trim()
      if (url) {
        const entry: ProxyEntry = {
          url,
          enabled: item.enabled !== false,
        }
        if (item.label) {
          entry.label = String(item.label).trim()
        }
        result.push(entry)
      }
    }
  }
  return result
}

function mapRowToProfile(r: any): ProxyProfile {
  const proxies = normalizeProxies(r.proxies)
  const activeProxies = proxies.filter((p) => p.enabled !== false).length
  return {
    id: r.id,
    name: r.name,
    description: r.description || null,
    proxies,
    rotationStrategy: (r.rotation_strategy || "round_robin") as ProxyRotationStrategy,
    bypassDomains: parseJsonField<string[]>(r.bypass_domains, []),
    rotateOnStatus: parseJsonField<number[]>(r.rotate_on_status, [403, 429, 503]),
    enabled: Boolean(r.enabled),
    isDefault: Boolean(r.is_default),
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
    totalProxies: proxies.length,
    activeProxies,
    assignedSpidersCount: Number(r.assigned_spiders_count || 0),
  }
}

export async function getProxyProfiles(): Promise<ProxyProfile[]> {
  try {
    const rows = (await db.sql`
      SELECT
        pp.id,
        pp.name,
        pp.description,
        pp.proxies,
        pp.rotation_strategy,
        pp.bypass_domains,
        pp.rotate_on_status,
        pp.enabled,
        pp.is_default,
        pp.created_at,
        pp.updated_at,
        (
          SELECT COUNT(*)::int
          FROM crawlers c
          WHERE c.default_proxy_profile_id = pp.id
        ) AS assigned_spiders_count
      FROM proxy_profiles pp
      ORDER BY pp.name ASC
    `) as any[]

    return rows.map(mapRowToProfile)
  } catch (err) {
    console.warn("Failed to load proxy profiles:", err)
    return []
  }
}

export async function getProxyProfileSummaries(onlyEnabled = false): Promise<ProxyProfileSummary[]> {
  const profiles = await getProxyProfiles()
  return profiles
    .filter((p) => (!onlyEnabled || p.enabled))
    .map((p) => {
      const firstActive = p.proxies.find((e) => e.enabled !== false) || p.proxies[0]
      return {
        id: p.id,
        name: p.name,
        description: p.description,
        rotationStrategy: p.rotationStrategy,
        enabled: p.enabled,
        isDefault: p.isDefault,
        totalProxies: p.totalProxies ?? p.proxies.length,
        activeProxies: p.activeProxies ?? p.proxies.filter((e) => e.enabled !== false).length,
        sampleProxy: firstActive ? maskProxyUrl(firstActive.url) : null,
      }
    })
}

export async function getProxyProfileById(id: string): Promise<ProxyProfile | null> {
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
  if (!uuidRegex.test(id)) return null

  const rows = (await db.sql`
    SELECT
      id,
      name,
      description,
      proxies,
      rotation_strategy,
      bypass_domains,
      rotate_on_status,
      enabled,
      is_default,
      created_at,
      updated_at
    FROM proxy_profiles
    WHERE id = ${id}::uuid
    LIMIT 1
  `) as any[]

  if (rows.length === 0) return null
  return mapRowToProfile(rows[0])
}

export async function getDefaultProxyProfile(): Promise<ProxyProfile | null> {
  try {
    const rows = (await db.sql`
      SELECT
        id,
        name,
        description,
        proxies,
        rotation_strategy,
        bypass_domains,
        rotate_on_status,
        enabled,
        is_default,
        created_at,
        updated_at
      FROM proxy_profiles
      WHERE is_default = true AND enabled = true
      LIMIT 1
    `) as any[]

    if (rows.length === 0) return null
    return mapRowToProfile(rows[0])
  } catch {
    return null
  }
}

/**
 * Builds the immutable runtime `proxy_config` snapshot stored on `crawl_runs`.
 */
export async function resolveProxyConfigForRun(opts: {
  proxyProfileId?: string | null
  proxyUrl?: string | null
  proxyUrls?: string[] | null
  rotationStrategy?: ProxyRotationStrategy
  bypassDomains?: string[]
  rotateOnStatus?: number[]
}): Promise<{ proxyProfileId: string | null; proxyConfig: ResolvedProxyConfig | null }> {
  // 1. Saved Proxy Profile takes precedence when specified
  if (opts.proxyProfileId) {
    const profile = await getProxyProfileById(opts.proxyProfileId)
    if (!profile) {
      throw new Error("Selected proxy profile was not found")
    }
    if (!profile.enabled) {
      throw new Error(`Proxy profile "${profile.name}" is disabled`)
    }
    const urls = profile.proxies
      .filter((p) => p.enabled !== false && p.url.trim())
      .map((p) => p.url.trim())

    if (urls.length === 0) {
      throw new Error(`Proxy profile "${profile.name}" has no active proxies configured`)
    }

    return {
      proxyProfileId: profile.id,
      proxyConfig: {
        enabled: true,
        profileId: profile.id,
        profileName: profile.name,
        url: urls[0],
        proxies: urls,
        rotationStrategy: profile.rotationStrategy || "round_robin",
        bypassDomains: profile.bypassDomains || [],
        rotateOnStatus: profile.rotateOnStatus || [403, 429, 503],
      },
    }
  }

  // 2. Ad-hoc custom proxy pool
  const customUrls = (opts.proxyUrls || [])
    .map((u) => u.trim())
    .filter(Boolean)

  if (customUrls.length === 0 && opts.proxyUrl && opts.proxyUrl.trim()) {
    customUrls.push(opts.proxyUrl.trim())
  }

  if (customUrls.length > 0) {
    return {
      proxyProfileId: null,
      proxyConfig: {
        enabled: true,
        url: customUrls[0],
        proxies: customUrls,
        rotationStrategy: opts.rotationStrategy || "round_robin",
        bypassDomains: opts.bypassDomains || [],
        rotateOnStatus: opts.rotateOnStatus || [403, 429, 503],
      },
    }
  }

  return { proxyProfileId: null, proxyConfig: null }
}
