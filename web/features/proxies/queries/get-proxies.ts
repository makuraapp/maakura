import { db } from "@/lib/prisma"
import { maskProxyUrl } from "@/lib/utils"
import type {
  ProxyCategory,
  ProxyEntry,
  ProxyProfile,
  ProxyProfileRef,
  ProxyProfileSummary,
  ProxyProtocol,
  ProxyRecord,
  ProxyRotationStrategy,
  ResolvedProxyConfig,
} from "../types"

const VALID_PROTOCOLS = new Set<ProxyProtocol>(["http", "https", "socks4", "socks5", "socks5h"])
const VALID_CATEGORIES = new Set<ProxyCategory>(["datacenter", "residential", "mobile", "isp", "other"])

const globalForProxySync = globalThis as unknown as {
  __maakuraProxiesMigrated?: boolean
}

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

export function detectProtocolFromUrl(url: string): ProxyProtocol {
  try {
    const proto = new URL(url).protocol.replace(/:$/, "").toLowerCase() as ProxyProtocol
    if (VALID_PROTOCOLS.has(proto)) return proto
  } catch {}
  return "http"
}

function normalizeLegacyProxies(raw: unknown): ProxyEntry[] {
  const arr = parseJsonField<any[]>(raw, [])
  if (!Array.isArray(arr)) return []
  const result: ProxyEntry[] = []
  for (const item of arr) {
    if (typeof item === "string") {
      const url = item.trim()
      if (url) result.push({ url, protocol: detectProtocolFromUrl(url), enabled: true })
    } else if (item && typeof item === "object" && item.url) {
      const url = String(item.url).trim()
      if (!url) continue
      const rawProto = item.protocol ? String(item.protocol).toLowerCase().replace(/:$/, "") : ""
      const protocol: ProxyProtocol = VALID_PROTOCOLS.has(rawProto as ProxyProtocol)
        ? (rawProto as ProxyProtocol)
        : detectProtocolFromUrl(url)
      const rawType = item.proxyType ? String(item.proxyType).toLowerCase() : ""
      result.push({
        url,
        protocol,
        country: item.country ? String(item.country).trim().toUpperCase() : undefined,
        proxyType: VALID_CATEGORIES.has(rawType as ProxyCategory) ? (rawType as ProxyCategory) : undefined,
        label: item.label ? String(item.label).trim() : undefined,
        enabled: item.enabled !== false,
      })
    }
  }
  return result
}

function mapProxyRowToEntry(r: any): ProxyEntry {
  const rawProto = r.protocol ? String(r.protocol).toLowerCase() : ""
  const protocol: ProxyProtocol = VALID_PROTOCOLS.has(rawProto as ProxyProtocol)
    ? (rawProto as ProxyProtocol)
    : detectProtocolFromUrl(r.url)
  const rawType = r.proxy_type ? String(r.proxy_type).toLowerCase() : ""
  return {
    id: r.id,
    url: r.url,
    protocol,
    country: r.country ? String(r.country).trim().toUpperCase() : undefined,
    proxyType: VALID_CATEGORIES.has(rawType as ProxyCategory) ? (rawType as ProxyCategory) : undefined,
    label: r.label || undefined,
    enabled: r.enabled !== false,
  }
}

/**
 * Ensures the "Default" profile exists and migrates any legacy JSONB
 * `proxy_profiles.proxies` entries into the normalized `proxies` +
 * `proxy_profile_members` tables (idempotent, runs once per process).
 */
export async function ensureDefaultProxyProfile(): Promise<string | null> {
  try {
    let defaultId: string | null = null
    const existing = (await db.sql`
      SELECT id FROM proxy_profiles WHERE is_default = true OR LOWER(name) = 'default' ORDER BY is_default DESC LIMIT 1
    `) as any[]

    if (existing.length > 0) {
      defaultId = existing[0].id
    } else {
      const id = crypto.randomUUID()
      await db.sql`
        INSERT INTO proxy_profiles (
          id, name, description, proxies, rotation_strategy,
          bypass_domains, rotate_on_status, enabled, is_default,
          created_at, updated_at
        )
        VALUES (
          ${id}::uuid,
          'Default',
          'Default proxy collection — all newly added proxies belong here by default.',
          '[]'::jsonb,
          'round_robin',
          '[]'::jsonb,
          '[403, 429, 503]'::jsonb,
          true,
          true,
          NOW(),
          NOW()
        )
        ON CONFLICT (name) DO NOTHING
      `
      const check = (await db.sql`
        SELECT id FROM proxy_profiles WHERE is_default = true OR LOWER(name) = 'default' LIMIT 1
      `) as any[]
      defaultId = check[0]?.id || null
    }

    if (!globalForProxySync.__maakuraProxiesMigrated) {
      globalForProxySync.__maakuraProxiesMigrated = true
      try {
        const legacyProfiles = (await db.sql`
          SELECT id, proxies FROM proxy_profiles
          WHERE jsonb_typeof(proxies) = 'array' AND jsonb_array_length(proxies) > 0
        `) as any[]

        for (const lp of legacyProfiles) {
          const entries = normalizeLegacyProxies(lp.proxies)
          for (const entry of entries) {
            const proxyRows = (await db.sql`
              INSERT INTO proxies (id, url, protocol, country, proxy_type, label, enabled, created_at, updated_at)
              VALUES (
                ${crypto.randomUUID()}::uuid,
                ${entry.url},
                ${entry.protocol || "http"},
                ${entry.country || null},
                ${entry.proxyType || null},
                ${entry.label || null},
                ${entry.enabled !== false},
                NOW(),
                NOW()
              )
              ON CONFLICT (url) DO UPDATE SET updated_at = proxies.updated_at
              RETURNING id
            `) as any[]

            const proxyId = proxyRows[0]?.id
            if (proxyId) {
              await db.sql`
                INSERT INTO proxy_profile_members (profile_id, proxy_id)
                VALUES (${lp.id}::uuid, ${proxyId}::uuid)
                ON CONFLICT DO NOTHING
              `
              if (defaultId && defaultId !== lp.id) {
                await db.sql`
                  INSERT INTO proxy_profile_members (profile_id, proxy_id)
                  VALUES (${defaultId}::uuid, ${proxyId}::uuid)
                  ON CONFLICT DO NOTHING
                `
              }
            }
          }
          // Clear migrated legacy JSONB column so migration doesn't re-import deleted items
          await db.sql`
            UPDATE proxy_profiles SET proxies = '[]'::jsonb WHERE id = ${lp.id}::uuid
          `
        }
      } catch (migErr) {
        console.warn("Legacy proxy migration warning:", migErr)
      }
    }

    return defaultId
  } catch (err) {
    console.warn("Failed to ensure default proxy profile:", err)
    return null
  }
}

/**
 * Returns every proxy in the library along with all profiles ("playlists") it belongs to.
 */
export async function getAllProxies(): Promise<ProxyRecord[]> {
  try {
    await ensureDefaultProxyProfile()
    const [proxyRows, memberRows] = await Promise.all([
      db.sql`
        SELECT id, url, protocol, country, proxy_type, label, enabled, created_at, updated_at
        FROM proxies
        ORDER BY created_at DESC
      ` as Promise<any[]>,
      db.sql`
        SELECT m.proxy_id, pp.id as profile_id, pp.name as profile_name, pp.is_default
        FROM proxy_profile_members m
        JOIN proxy_profiles pp ON pp.id = m.profile_id
        ORDER BY pp.is_default DESC, pp.name ASC
      ` as Promise<any[]>,
    ])

    const profilesByProxy = new Map<string, ProxyProfileRef[]>()
    for (const m of memberRows) {
      if (!profilesByProxy.has(m.proxy_id)) profilesByProxy.set(m.proxy_id, [])
      profilesByProxy.get(m.proxy_id)!.push({
        id: m.profile_id,
        name: m.profile_name,
        isDefault: Boolean(m.is_default),
      })
    }

    return proxyRows.map((r) => {
      const entry = mapProxyRowToEntry(r)
      const profiles = profilesByProxy.get(r.id) || []
      return {
        ...entry,
        id: r.id,
        protocol: entry.protocol || "http",
        enabled: r.enabled !== false,
        createdAt: new Date(r.created_at).toISOString(),
        updatedAt: new Date(r.updated_at).toISOString(),
        profileIds: profiles.map((p) => p.id),
        profiles,
      }
    })
  } catch (err) {
    console.warn("Failed to load proxies:", err)
    return []
  }
}

export async function getProxyProfiles(): Promise<ProxyProfile[]> {
  try {
    await ensureDefaultProxyProfile()
    const [profileRows, memberRows] = await Promise.all([
      db.sql`
        SELECT
          pp.id,
          pp.name,
          pp.description,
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
        ORDER BY pp.is_default DESC, pp.name ASC
      ` as Promise<any[]>,
      db.sql`
        SELECT m.profile_id, p.id, p.url, p.protocol, p.country, p.proxy_type, p.label, p.enabled
        FROM proxy_profile_members m
        JOIN proxies p ON p.id = m.proxy_id
        ORDER BY m.created_at ASC
      ` as Promise<any[]>,
    ])

    const proxiesByProfile = new Map<string, ProxyEntry[]>()
    for (const m of memberRows) {
      if (!proxiesByProfile.has(m.profile_id)) proxiesByProfile.set(m.profile_id, [])
      proxiesByProfile.get(m.profile_id)!.push(mapProxyRowToEntry(m))
    }

    return profileRows.map((r) => {
      const proxies = proxiesByProfile.get(r.id) || []
      const activeProxies = proxies.filter((p) => p.enabled !== false).length
      return {
        id: r.id,
        name: r.name,
        description: r.description || null,
        proxies,
        proxyIds: proxies.map((p) => p.id!).filter(Boolean),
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
    })
  } catch (err) {
    console.warn("Failed to load proxy profiles:", err)
    return []
  }
}

export async function getProxyProfileSummaries(onlyEnabled = false): Promise<ProxyProfileSummary[]> {
  const profiles = await getProxyProfiles()
  return profiles
    .filter((p) => !onlyEnabled || p.enabled)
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

  await ensureDefaultProxyProfile()
  const [rows, memberRows] = await Promise.all([
    db.sql`
      SELECT
        id, name, description, rotation_strategy, bypass_domains,
        rotate_on_status, enabled, is_default, created_at, updated_at
      FROM proxy_profiles
      WHERE id = ${id}::uuid
      LIMIT 1
    ` as Promise<any[]>,
    db.sql`
      SELECT p.id, p.url, p.protocol, p.country, p.proxy_type, p.label, p.enabled
      FROM proxy_profile_members m
      JOIN proxies p ON p.id = m.proxy_id
      WHERE m.profile_id = ${id}::uuid
      ORDER BY m.created_at ASC
    ` as Promise<any[]>,
  ])

  if (rows.length === 0) return null
  const r = rows[0]
  const proxies = memberRows.map(mapProxyRowToEntry)
  return {
    id: r.id,
    name: r.name,
    description: r.description || null,
    proxies,
    proxyIds: proxies.map((p) => p.id!).filter(Boolean),
    rotationStrategy: (r.rotation_strategy || "round_robin") as ProxyRotationStrategy,
    bypassDomains: parseJsonField<string[]>(r.bypass_domains, []),
    rotateOnStatus: parseJsonField<number[]>(r.rotate_on_status, [403, 429, 503]),
    enabled: Boolean(r.enabled),
    isDefault: Boolean(r.is_default),
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
    totalProxies: proxies.length,
    activeProxies: proxies.filter((p) => p.enabled !== false).length,
  }
}

export async function getDefaultProxyProfile(): Promise<ProxyProfile | null> {
  const defaultId = await ensureDefaultProxyProfile()
  if (!defaultId) return null
  return getProxyProfileById(defaultId)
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
