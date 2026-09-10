import { db } from "@/lib/prisma"
import { maskCredentials } from "@/lib/crypto"
import type { Storage } from "../types"

export async function getStoragesByProject(projectId: string): Promise<Storage[]> {
  try {
    const rows = await db.sql<{
      id: string
      project_id: string
      name: string
      type: string
      config: any
      credentials: any
      enabled: boolean
      is_default: boolean
      created_at: string
      updated_at: string
      runs_count: string | number
    }>`
      SELECT
        s.id,
        s.project_id,
        s.name,
        s.type,
        s.config,
        s.credentials,
        s.enabled,
        s.is_default,
        s.created_at,
        s.updated_at,
        COUNT(r.id) as runs_count
      FROM storages s
      LEFT JOIN crawl_runs r ON r.storage_id = s.id
      WHERE s.project_id = ${projectId}::uuid
      GROUP BY s.id, s.project_id, s.name, s.type, s.config, s.credentials, s.enabled, s.is_default, s.created_at, s.updated_at
      ORDER BY s.is_default DESC, s.created_at ASC
    `

    return rows.map((s) => ({
      id: s.id,
      projectId: s.project_id,
      name: s.name,
      type: s.type as any,
      config: typeof s.config === "string" ? JSON.parse(s.config) : s.config || {},
      credentials: maskCredentials(s.credentials),
      enabled: s.enabled,
      isDefault: s.is_default,
      createdAt: s.created_at,
      updatedAt: s.updated_at,
      runsCount: Number(s.runs_count || 0),
    }))
  } catch (error) {
    console.error(`Error in getStoragesByProject(${projectId}):`, error)
    return []
  }
}

export async function getStorageById(id: string): Promise<Storage | null> {
  try {
    const rows = await db.sql<{
      id: string
      project_id: string
      name: string
      type: string
      config: any
      credentials: any
      enabled: boolean
      is_default: boolean
      created_at: string
      updated_at: string
    }>`
      SELECT id, project_id, name, type, config, credentials, enabled, is_default, created_at, updated_at
      FROM storages
      WHERE id = ${id}::uuid
      LIMIT 1
    `
    if (!rows || rows.length === 0) return null
    const s = rows[0]
    return {
      id: s.id,
      projectId: s.project_id,
      name: s.name,
      type: s.type as any,
      config: typeof s.config === "string" ? JSON.parse(s.config) : s.config || {},
      credentials: maskCredentials(s.credentials),
      enabled: s.enabled,
      isDefault: s.is_default,
      createdAt: s.created_at,
      updatedAt: s.updated_at,
    }
  } catch (error) {
    console.error(`Error in getStorageById(${id}):`, error)
    return null
  }
}
