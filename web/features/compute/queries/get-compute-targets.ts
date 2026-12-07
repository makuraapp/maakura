import { db } from "@/lib/prisma"
import { decryptCredentials } from "@/lib/crypto"
import type { ComputeTarget, ComputeTargetSummary, ComputeTargetType } from "../types"

function parseConfig(raw: unknown): Record<string, any> {
  if (!raw) return {}
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw)
    } catch {
      return {}
    }
  }
  return raw as Record<string, any>
}

function buildCredentialsPreview(type: ComputeTargetType, encrypted: string | null): string | null {
  if (!encrypted) return null
  const creds = decryptCredentials<Record<string, any>>(encrypted)
  if (!creds) return "Encrypted credentials saved"
  if (type === "aws_ecs" && creds.accessKeyId) {
    const ak = String(creds.accessKeyId)
    return ak.length > 6 ? `${ak.slice(0, 4)}••••${ak.slice(-4)}` : "••••"
  }
  if (type === "gcp_cloud_run") {
    if (creds.client_email) return String(creds.client_email)
    if (typeof creds.serviceAccountJson === "string") {
      try {
        const parsed = JSON.parse(creds.serviceAccountJson)
        if (parsed.client_email) return String(parsed.client_email)
      } catch {}
    }
    return "Service Account JSON saved"
  }
  return "Credentials saved"
}

export async function getComputeTargets(): Promise<ComputeTarget[]> {
  try {
    const rows = (await db.sql`
      SELECT
        ct.id,
        ct.name,
        ct.description,
        ct.type,
        ct.config,
        ct.credentials,
        ct.enabled,
        ct.created_at,
        ct.updated_at,
        (
          SELECT COUNT(*)::int
          FROM crawlers c
          WHERE c.default_compute_target_id = ct.id
        ) AS assigned_spiders_count
      FROM compute_targets ct
      ORDER BY ct.name ASC
    `) as any[]

    return rows.map((r) => {
      const type = r.type as ComputeTargetType
      return {
        id: r.id,
        name: r.name,
        description: r.description || null,
        type,
        config: parseConfig(r.config),
        hasCredentials: Boolean(r.credentials),
        credentialsPreview: buildCredentialsPreview(type, r.credentials),
        enabled: Boolean(r.enabled),
        assignedSpidersCount: Number(r.assigned_spiders_count || 0),
        createdAt: new Date(r.created_at).toISOString(),
        updatedAt: new Date(r.updated_at).toISOString(),
      }
    })
  } catch (err) {
    console.warn("Failed to load compute targets:", err)
    return []
  }
}

export async function getComputeTargetSummaries(onlyEnabled = false): Promise<ComputeTargetSummary[]> {
  const targets = await getComputeTargets()
  return targets
    .filter((t) => !onlyEnabled || t.enabled)
    .map((t) => ({
      id: t.id,
      name: t.name,
      type: t.type,
      region: String(t.config?.region || ""),
      enabled: t.enabled,
    }))
}

export async function getComputeTargetById(id: string): Promise<ComputeTarget | null> {
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
  if (!uuidRegex.test(id)) return null

  const rows = (await db.sql`
    SELECT
      id,
      name,
      description,
      type,
      config,
      credentials,
      enabled,
      created_at,
      updated_at
    FROM compute_targets
    WHERE id = ${id}::uuid
    LIMIT 1
  `) as any[]

  if (rows.length === 0) return null
  const r = rows[0]
  const type = r.type as ComputeTargetType
  return {
    id: r.id,
    name: r.name,
    description: r.description || null,
    type,
    config: parseConfig(r.config),
    hasCredentials: Boolean(r.credentials),
    credentialsPreview: buildCredentialsPreview(type, r.credentials),
    enabled: Boolean(r.enabled),
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
  }
}
