"use server"

import net from "net"
import { revalidatePath } from "next/cache"
import { db } from "@/lib/prisma"
import { requireActionPermission } from "@/lib/action-auth"
import { Permissions } from "@/lib/rbac"
import { ensureDefaultProxyProfile } from "../queries/get-proxies"
import type {
  ProxyCategory,
  ProxyEntry,
  ProxyProfileInput,
  ProxyProtocol,
  ProxyRotationStrategy,
} from "../types"

const VALID_PROTOCOLS = new Set(["http:", "https:", "socks4:", "socks5:", "socks5h:"])
const VALID_PROTOCOL_NAMES = new Set<ProxyProtocol>(["http", "https", "socks4", "socks5", "socks5h"])
const VALID_CATEGORIES = new Set<ProxyCategory>(["datacenter", "residential", "mobile", "isp", "other"])
const VALID_STRATEGIES = new Set<ProxyRotationStrategy>(["round_robin", "random", "sticky"])

/**
 * Normalizes flexible proxy input formats into a standard URL:
 * - http://user:pass@host:port
 * - socks5://host:port
 * - user:pass@host:port  -> <protocol>://user:pass@host:port
 * - host:port:user:pass  -> <protocol>://user:pass@host:port
 * - host:port            -> <protocol>://host:port
 */
function normalizeProxyInputUrl(raw: string, fallbackProtocol: ProxyProtocol = "http"): string {
  const trimmed = raw.trim()
  if (!trimmed) return ""
  if (/^[a-z0-9+.-]+:\/\//i.test(trimmed)) {
    return trimmed
  }
  if (!trimmed.includes("@")) {
    const parts = trimmed.split(":")
    if (parts.length === 4 && /^\d+$/.test(parts[1])) {
      const [host, port, user, pass] = parts
      return `${fallbackProtocol}://${encodeURIComponent(user)}:${encodeURIComponent(pass)}@${host}:${port}`
    }
  }
  return `${fallbackProtocol}://${trimmed}`
}

function validateAndCleanProxies(
  entries: ProxyEntry[],
  allowEmpty = false
): { proxies: (ProxyEntry & { protocol: ProxyProtocol })[]; error?: string } {
  if (!Array.isArray(entries) || entries.length === 0) {
    if (allowEmpty) return { proxies: [] }
    return { proxies: [], error: "At least one proxy URL is required." }
  }

  const cleaned: (ProxyEntry & { protocol: ProxyProtocol })[] = []
  for (let i = 0; i < entries.length; i++) {
    const rawEntry = entries[i]
    const fallbackProto: ProxyProtocol =
      rawEntry?.protocol && VALID_PROTOCOL_NAMES.has(rawEntry.protocol)
        ? rawEntry.protocol
        : "http"
    const rawUrl = normalizeProxyInputUrl(String(rawEntry?.url || ""), fallbackProto)
    if (!rawUrl) continue
    try {
      const parsed = new URL(rawUrl)
      if (!VALID_PROTOCOLS.has(parsed.protocol)) {
        return {
          proxies: [],
          error: `Unsupported proxy protocol "${parsed.protocol}" in entry #${i + 1}. Use http, https, socks4, socks5, or socks5h.`,
        }
      }
      if (!parsed.hostname) {
        return { proxies: [], error: `Missing host in proxy URL #${i + 1}.` }
      }
      const detectedProto = parsed.protocol.replace(/:$/, "").toLowerCase() as ProxyProtocol
      const country = rawEntry?.country ? String(rawEntry.country).trim().toUpperCase().slice(0, 32) : undefined
      const proxyType =
        rawEntry?.proxyType && VALID_CATEGORIES.has(rawEntry.proxyType)
          ? rawEntry.proxyType
          : undefined

      cleaned.push({
        id: rawEntry?.id ? String(rawEntry.id) : undefined,
        url: rawUrl,
        protocol: detectedProto,
        country: country || undefined,
        proxyType,
        label: rawEntry?.label ? String(rawEntry.label).trim() : undefined,
        enabled: rawEntry?.enabled !== false,
      })
    } catch {
      return {
        proxies: [],
        error: `Invalid proxy URL in entry #${i + 1}: "${rawEntry?.url}"`,
      }
    }
  }

  if (cleaned.length === 0 && !allowEmpty) {
    return { proxies: [], error: "At least one valid proxy URL is required." }
  }

  return { proxies: cleaned }
}

function cleanDomains(domains?: string[]): string[] {
  if (!Array.isArray(domains)) return []
  return domains
    .map((d) => String(d).trim())
    .filter(Boolean)
}

function cleanStatusCodes(codes?: number[]): number[] {
  if (!Array.isArray(codes)) return [403, 429, 503]
  const valid = codes
    .map((c) => Number(c))
    .filter((n) => Number.isInteger(n) && n >= 100 && n <= 599)
  return Array.from(new Set(valid))
}

async function upsertProxyRow(entry: ProxyEntry & { protocol: ProxyProtocol }): Promise<string> {
  const rows = (await db.sql`
    INSERT INTO proxies (id, url, protocol, country, proxy_type, label, enabled, created_at, updated_at)
    VALUES (
      ${crypto.randomUUID()}::uuid,
      ${entry.url},
      ${entry.protocol},
      ${entry.country || null},
      ${entry.proxyType || null},
      ${entry.label || null},
      ${entry.enabled !== false},
      NOW(),
      NOW()
    )
    ON CONFLICT (url) DO UPDATE SET
      protocol = EXCLUDED.protocol,
      country = COALESCE(EXCLUDED.country, proxies.country),
      proxy_type = COALESCE(EXCLUDED.proxy_type, proxies.proxy_type),
      label = COALESCE(EXCLUDED.label, proxies.label),
      updated_at = NOW()
    RETURNING id
  `) as any[]
  return rows[0].id
}

export async function createProxyProfileAction(
  input: ProxyProfileInput & { proxyIds?: string[] }
) {
  try {
    const { error } = await requireActionPermission(Permissions.SETTINGS_MANAGE)
    if (error) return { success: false, error }

    const name = String(input.name || "").trim()
    if (!name) {
      return { success: false, error: "Profile name is required." }
    }

    const { proxies, error: proxyErr } = validateAndCleanProxies(input.proxies || [], true)
    if (proxyErr) {
      return { success: false, error: proxyErr }
    }

    const strategy: ProxyRotationStrategy =
      input.rotationStrategy && VALID_STRATEGIES.has(input.rotationStrategy)
        ? input.rotationStrategy
        : "round_robin"
    const bypassDomains = cleanDomains(input.bypassDomains)
    const rotateOnStatus = cleanStatusCodes(input.rotateOnStatus)
    const enabled = input.enabled !== false
    const isDefault = Boolean(input.isDefault) && enabled

    if (isDefault) {
      await db.sql`UPDATE proxy_profiles SET is_default = false WHERE is_default = true`
    }

    const defaultProfileId = await ensureDefaultProxyProfile()
    const id = crypto.randomUUID()
    const rows = (await db.sql`
      INSERT INTO proxy_profiles (
        id, name, description, proxies, rotation_strategy,
        bypass_domains, rotate_on_status, enabled, is_default,
        created_at, updated_at
      )
      VALUES (
        ${id}::uuid,
        ${name},
        ${input.description?.trim() || null},
        '[]'::jsonb,
        ${strategy},
        ${JSON.stringify(bypassDomains)}::jsonb,
        ${JSON.stringify(rotateOnStatus)}::jsonb,
        ${enabled},
        ${isDefault},
        NOW(),
        NOW()
      )
      RETURNING id
    `) as any[]

    const createdId = rows[0]?.id || id
    const memberIds = new Set<string>(input.proxyIds || [])

    for (const p of proxies) {
      const pid = await upsertProxyRow(p)
      memberIds.add(pid)
      if (defaultProfileId && defaultProfileId !== createdId) {
        await db.sql`
          INSERT INTO proxy_profile_members (profile_id, proxy_id)
          VALUES (${defaultProfileId}::uuid, ${pid}::uuid)
          ON CONFLICT DO NOTHING
        `
      }
    }

    for (const pid of memberIds) {
      await db.sql`
        INSERT INTO proxy_profile_members (profile_id, proxy_id)
        VALUES (${createdId}::uuid, ${pid}::uuid)
        ON CONFLICT DO NOTHING
      `
    }

    revalidatePath("/proxies", "layout")
    return { success: true, id: createdId }
  } catch (err: any) {
    if (err?.code === "23505" || String(err?.message || "").includes("duplicate key")) {
      return { success: false, error: "A proxy profile with this name already exists." }
    }
    return { success: false, error: err?.message || "Failed to create proxy profile." }
  }
}

export async function updateProxyProfileAction(
  id: string,
  input: ProxyProfileInput & { proxyIds?: string[] }
) {
  try {
    const { error } = await requireActionPermission(Permissions.SETTINGS_MANAGE)
    if (error) return { success: false, error }

    const name = String(input.name || "").trim()
    if (!name) {
      return { success: false, error: "Profile name is required." }
    }

    const { proxies, error: proxyErr } = validateAndCleanProxies(input.proxies || [], true)
    if (proxyErr) {
      return { success: false, error: proxyErr }
    }

    const strategy: ProxyRotationStrategy =
      input.rotationStrategy && VALID_STRATEGIES.has(input.rotationStrategy)
        ? input.rotationStrategy
        : "round_robin"
    const bypassDomains = cleanDomains(input.bypassDomains)
    const rotateOnStatus = cleanStatusCodes(input.rotateOnStatus)
    const enabled = input.enabled !== false
    const isDefault = Boolean(input.isDefault) && enabled

    if (isDefault) {
      await db.sql`
        UPDATE proxy_profiles
        SET is_default = false
        WHERE is_default = true AND id <> ${id}::uuid
      `
    }

    await db.sql`
      UPDATE proxy_profiles
      SET
        name = ${name},
        description = ${input.description?.trim() || null},
        rotation_strategy = ${strategy},
        bypass_domains = ${JSON.stringify(bypassDomains)}::jsonb,
        rotate_on_status = ${JSON.stringify(rotateOnStatus)}::jsonb,
        enabled = ${enabled},
        is_default = ${isDefault},
        updated_at = NOW()
      WHERE id = ${id}::uuid
    `

    // If caller passed proxyIds or proxies, sync profile membership (playlist items)
    if (input.proxyIds !== undefined || input.proxies !== undefined) {
      const defaultProfileId = await ensureDefaultProxyProfile()
      const memberIds = new Set<string>(input.proxyIds || [])
      for (const p of proxies) {
        const pid = await upsertProxyRow(p)
        memberIds.add(pid)
        if (defaultProfileId && defaultProfileId !== id) {
          await db.sql`
            INSERT INTO proxy_profile_members (profile_id, proxy_id)
            VALUES (${defaultProfileId}::uuid, ${pid}::uuid)
            ON CONFLICT DO NOTHING
          `
        }
      }

      await db.sql`DELETE FROM proxy_profile_members WHERE profile_id = ${id}::uuid`
      for (const pid of memberIds) {
        await db.sql`
          INSERT INTO proxy_profile_members (profile_id, proxy_id)
          VALUES (${id}::uuid, ${pid}::uuid)
          ON CONFLICT DO NOTHING
        `
      }
    }

    revalidatePath("/proxies", "layout")
    return { success: true }
  } catch (err: any) {
    if (err?.code === "23505" || String(err?.message || "").includes("duplicate key")) {
      return { success: false, error: "A proxy profile with this name already exists." }
    }
    return { success: false, error: err?.message || "Failed to update proxy profile." }
  }
}

export async function toggleProxyProfileAction(id: string, enabled: boolean) {
  try {
    const { error } = await requireActionPermission(Permissions.SETTINGS_MANAGE)
    if (error) return { success: false, error }

    await db.sql`
      UPDATE proxy_profiles
      SET
        enabled = ${enabled},
        is_default = CASE WHEN ${enabled} = false THEN false ELSE is_default END,
        updated_at = NOW()
      WHERE id = ${id}::uuid
    `

    revalidatePath("/proxies", "layout")
    return { success: true }
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to toggle proxy profile." }
  }
}

export async function setDefaultProxyProfileAction(id: string | null) {
  try {
    const { error } = await requireActionPermission(Permissions.SETTINGS_MANAGE)
    if (error) return { success: false, error }

    await db.sql`UPDATE proxy_profiles SET is_default = false WHERE is_default = true`
    if (id) {
      await db.sql`
        UPDATE proxy_profiles
        SET is_default = true, enabled = true, updated_at = NOW()
        WHERE id = ${id}::uuid
      `
    }

    revalidatePath("/proxies", "layout")
    return { success: true }
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to update default proxy profile." }
  }
}

export async function deleteProxyProfileAction(id: string) {
  try {
    const { error } = await requireActionPermission(Permissions.SETTINGS_MANAGE)
    if (error) return { success: false, error }

    // Deletes only the profile ("playlist"); proxies remain in the library & other profiles
    await db.sql`DELETE FROM proxy_profiles WHERE id = ${id}::uuid`

    revalidatePath("/proxies", "layout")
    return { success: true }
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to delete proxy profile." }
  }
}

/**
 * Add one or more proxies (list or bulk) into the proxy library.
 * Every proxy is automatically added to the Default profile plus any extra selected profiles.
 */
export async function addProxiesAction(input: {
  profileIds?: string[]
  proxies: ProxyEntry[]
}): Promise<{ success: boolean; addedCount?: number; error?: string }> {
  try {
    const { error } = await requireActionPermission(Permissions.SETTINGS_MANAGE)
    if (error) return { success: false, error }

    const { proxies: cleaned, error: proxyErr } = validateAndCleanProxies(input.proxies, false)
    if (proxyErr) return { success: false, error: proxyErr }

    const defaultProfileId = await ensureDefaultProxyProfile()
    const targetProfileIds = new Set<string>(input.profileIds || [])
    if (defaultProfileId) {
      targetProfileIds.add(defaultProfileId)
    }

    for (const entry of cleaned) {
      const proxyId = await upsertProxyRow(entry)
      for (const pid of targetProfileIds) {
        await db.sql`
          INSERT INTO proxy_profile_members (profile_id, proxy_id)
          VALUES (${pid}::uuid, ${proxyId}::uuid)
          ON CONFLICT DO NOTHING
        `
      }
    }

    revalidatePath("/proxies", "layout")
    return { success: true, addedCount: cleaned.length }
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to add proxies." }
  }
}

/**
 * Update a single proxy in the library AND its profile memberships (playlists).
 */
export async function updateProxyAction(input: {
  proxyId: string
  entry: ProxyEntry
  profileIds: string[]
}): Promise<{ success: boolean; error?: string }> {
  try {
    const { error } = await requireActionPermission(Permissions.SETTINGS_MANAGE)
    if (error) return { success: false, error }

    const { proxies: cleaned, error: proxyErr } = validateAndCleanProxies([input.entry], false)
    if (proxyErr || cleaned.length === 0) {
      return { success: false, error: proxyErr || "Invalid proxy entry." }
    }
    const next = cleaned[0]

    await db.sql`
      UPDATE proxies
      SET
        url = ${next.url},
        protocol = ${next.protocol},
        country = ${next.country || null},
        proxy_type = ${next.proxyType || null},
        label = ${next.label || null},
        enabled = ${next.enabled !== false},
        updated_at = NOW()
      WHERE id = ${input.proxyId}::uuid
    `

    const defaultProfileId = await ensureDefaultProxyProfile()
    const nextProfileIds = new Set<string>(input.profileIds || [])
    if (nextProfileIds.size === 0 && defaultProfileId) {
      nextProfileIds.add(defaultProfileId)
    }

    await db.sql`DELETE FROM proxy_profile_members WHERE proxy_id = ${input.proxyId}::uuid`
    for (const pid of nextProfileIds) {
      await db.sql`
        INSERT INTO proxy_profile_members (profile_id, proxy_id)
        VALUES (${pid}::uuid, ${input.proxyId}::uuid)
        ON CONFLICT DO NOTHING
      `
    }

    revalidatePath("/proxies", "layout")
    return { success: true }
  } catch (err: any) {
    if (err?.code === "23505" || String(err?.message || "").includes("duplicate key")) {
      return { success: false, error: "A proxy with this URL already exists." }
    }
    return { success: false, error: err?.message || "Failed to update proxy." }
  }
}

/**
 * Toggle a proxy enabled/disabled in the library (applies across all profiles).
 */
export async function toggleProxyEnabledAction(
  proxyId: string,
  enabled: boolean
): Promise<{ success: boolean; error?: string }> {
  try {
    const { error } = await requireActionPermission(Permissions.SETTINGS_MANAGE)
    if (error) return { success: false, error }

    await db.sql`
      UPDATE proxies
      SET enabled = ${enabled}, updated_at = NOW()
      WHERE id = ${proxyId}::uuid
    `

    revalidatePath("/proxies", "layout")
    return { success: true }
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to toggle proxy." }
  }
}

/**
 * Delete one or more proxies from the library (cascades out of all profiles).
 */
export async function deleteProxiesAction(
  proxyIds: string[]
): Promise<{ success: boolean; deletedCount?: number; error?: string }> {
  try {
    const { error } = await requireActionPermission(Permissions.SETTINGS_MANAGE)
    if (error) return { success: false, error }
    if (!proxyIds.length) return { success: true, deletedCount: 0 }

    for (const pid of proxyIds) {
      await db.sql`DELETE FROM proxies WHERE id = ${pid}::uuid`
    }

    revalidatePath("/proxies", "layout")
    return { success: true, deletedCount: proxyIds.length }
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to delete proxies." }
  }
}

/**
 * Add selected proxies to a profile ("Add to Playlist") without removing them
 * from Default or any other profile they belong to.
 */
export async function addProxiesToProfileAction(
  proxyIds: string[],
  targetProfileId: string
): Promise<{ success: boolean; addedCount?: number; error?: string }> {
  try {
    const { error } = await requireActionPermission(Permissions.SETTINGS_MANAGE)
    if (error) return { success: false, error }
    if (!proxyIds.length) return { success: true, addedCount: 0 }

    for (const pid of proxyIds) {
      await db.sql`
        INSERT INTO proxy_profile_members (profile_id, proxy_id)
        VALUES (${targetProfileId}::uuid, ${pid}::uuid)
        ON CONFLICT DO NOTHING
      `
    }

    revalidatePath("/proxies", "layout")
    return { success: true, addedCount: proxyIds.length }
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to add proxies to profile." }
  }
}

/**
 * Remove selected proxies from a specific profile ("Remove from Playlist")
 * without deleting them from the proxy library.
 */
export async function removeProxiesFromProfileAction(
  proxyIds: string[],
  profileId: string
): Promise<{ success: boolean; removedCount?: number; error?: string }> {
  try {
    const { error } = await requireActionPermission(Permissions.SETTINGS_MANAGE)
    if (error) return { success: false, error }
    if (!proxyIds.length) return { success: true, removedCount: 0 }

    for (const pid of proxyIds) {
      await db.sql`
        DELETE FROM proxy_profile_members
        WHERE profile_id = ${profileId}::uuid AND proxy_id = ${pid}::uuid
      `
    }

    revalidatePath("/proxies", "layout")
    return { success: true, removedCount: proxyIds.length }
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to remove proxies from profile." }
  }
}

/**
 * Lightweight TCP connectivity check to verify a proxy host:port is reachable from the platform server.
 */
export async function testProxyAction(
  proxyUrl: string
): Promise<{ success: boolean; latencyMs?: number; error?: string }> {
  try {
    const { error } = await requireActionPermission(Permissions.SETTINGS_VIEW)
    if (error) return { success: false, error }

    const raw = String(proxyUrl || "").trim()
    if (!raw) return { success: false, error: "Proxy URL is empty." }

    let parsed: URL
    try {
      parsed = new URL(raw)
    } catch {
      return { success: false, error: "Invalid proxy URL format." }
    }

    if (!VALID_PROTOCOLS.has(parsed.protocol)) {
      return { success: false, error: `Unsupported protocol: ${parsed.protocol}` }
    }

    const host = parsed.hostname
    const port = parsed.port
      ? parseInt(parsed.port, 10)
      : parsed.protocol === "https:"
        ? 443
        : parsed.protocol.startsWith("socks")
          ? 1080
          : 80

    if (!host || !port || Number.isNaN(port)) {
      return { success: false, error: "Could not determine proxy host or port." }
    }

    const start = Date.now()
    await new Promise<void>((resolve, reject) => {
      const socket = net.createConnection({ host, port })
      const timer = setTimeout(() => {
        socket.destroy()
        reject(new Error("Connection timed out (5s)"))
      }, 5000)

      socket.once("connect", () => {
        clearTimeout(timer)
        socket.end()
        resolve()
      })
      socket.once("error", (err) => {
        clearTimeout(timer)
        socket.destroy()
        reject(err)
      })
    })

    return { success: true, latencyMs: Date.now() - start }
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || "Could not connect to proxy endpoint.",
    }
  }
}
