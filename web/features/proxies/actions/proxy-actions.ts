"use server"

import net from "net"
import { revalidatePath } from "next/cache"
import { db } from "@/lib/prisma"
import { requireActionPermission } from "@/lib/action-auth"
import { Permissions } from "@/lib/rbac"
import type { ProxyEntry, ProxyProfileInput, ProxyRotationStrategy } from "../types"

const VALID_PROTOCOLS = new Set(["http:", "https:", "socks4:", "socks5:", "socks5h:"])
const VALID_STRATEGIES = new Set<ProxyRotationStrategy>(["round_robin", "random", "sticky"])

function validateAndCleanProxies(entries: ProxyEntry[]): { proxies: ProxyEntry[]; error?: string } {
  if (!Array.isArray(entries) || entries.length === 0) {
    return { proxies: [], error: "At least one proxy URL is required." }
  }

  const cleaned: ProxyEntry[] = []
  for (let i = 0; i < entries.length; i++) {
    const rawUrl = String(entries[i]?.url || "").trim()
    if (!rawUrl) continue
    try {
      const parsed = new URL(rawUrl)
      if (!VALID_PROTOCOLS.has(parsed.protocol)) {
        return {
          proxies: [],
          error: `Unsupported proxy protocol "${parsed.protocol}" in entry #${i + 1}. Use http, https, socks4, or socks5.`,
        }
      }
      if (!parsed.hostname) {
        return { proxies: [], error: `Missing host in proxy URL #${i + 1}.` }
      }
      cleaned.push({
        url: rawUrl,
        label: entries[i]?.label ? String(entries[i].label).trim() : undefined,
        enabled: entries[i]?.enabled !== false,
      })
    } catch {
      return {
        proxies: [],
        error: `Invalid proxy URL in entry #${i + 1}: "${rawUrl}"`,
      }
    }
  }

  if (cleaned.length === 0) {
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

export async function createProxyProfileAction(input: ProxyProfileInput) {
  try {
    const { error } = await requireActionPermission(Permissions.SETTINGS_MANAGE)
    if (error) return { success: false, error }

    const name = String(input.name || "").trim()
    if (!name) {
      return { success: false, error: "Profile name is required." }
    }

    const { proxies, error: proxyErr } = validateAndCleanProxies(input.proxies)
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

    const id = crypto.randomUUID()
    const rows = (await db.sql`
      INSERT INTO proxy_profiles (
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
      )
      VALUES (
        ${id}::uuid,
        ${name},
        ${input.description?.trim() || null},
        ${JSON.stringify(proxies)}::jsonb,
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

    revalidatePath("/proxies")
    return { success: true, id: rows[0]?.id || id }
  } catch (err: any) {
    if (err?.code === "23505" || String(err?.message || "").includes("duplicate key")) {
      return { success: false, error: "A proxy profile with this name already exists." }
    }
    return { success: false, error: err?.message || "Failed to create proxy profile." }
  }
}

export async function updateProxyProfileAction(id: string, input: ProxyProfileInput) {
  try {
    const { error } = await requireActionPermission(Permissions.SETTINGS_MANAGE)
    if (error) return { success: false, error }

    const name = String(input.name || "").trim()
    if (!name) {
      return { success: false, error: "Profile name is required." }
    }

    const { proxies, error: proxyErr } = validateAndCleanProxies(input.proxies)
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
        proxies = ${JSON.stringify(proxies)}::jsonb,
        rotation_strategy = ${strategy},
        bypass_domains = ${JSON.stringify(bypassDomains)}::jsonb,
        rotate_on_status = ${JSON.stringify(rotateOnStatus)}::jsonb,
        enabled = ${enabled},
        is_default = ${isDefault},
        updated_at = NOW()
      WHERE id = ${id}::uuid
    `

    revalidatePath("/proxies")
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

    revalidatePath("/proxies")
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

    revalidatePath("/proxies")
    return { success: true }
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to update default proxy profile." }
  }
}

export async function deleteProxyProfileAction(id: string) {
  try {
    const { error } = await requireActionPermission(Permissions.SETTINGS_MANAGE)
    if (error) return { success: false, error }

    await db.sql`DELETE FROM proxy_profiles WHERE id = ${id}::uuid`

    revalidatePath("/proxies")
    return { success: true }
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to delete proxy profile." }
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
