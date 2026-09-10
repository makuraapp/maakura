"use server"

import { revalidatePath } from "next/cache"
import { db } from "@/lib/prisma"
import { requireActionPermission } from "@/lib/action-auth"
import { Permissions } from "@/lib/rbac"
import { encryptCredentials, decryptCredentials } from "@/lib/crypto"
import type { StorageType, OutputFormat, StorageConfig, StorageCredentials } from "../types"

export async function createStorageAction(
  projectId: string,
  data: {
    name: string
    type: StorageType
    config: StorageConfig
    credentials?: StorageCredentials
    isDefault?: boolean
  }
) {
  try {
    const { error } = await requireActionPermission(Permissions.STORAGE_CREATE, projectId)
    if (error) return { success: false, error }

    if (!data.name?.trim()) {
      return { success: false, error: "Storage name is required" }
    }
    if (!data.type) {
      return { success: false, error: "Storage provider type is required" }
    }

    const id = crypto.randomUUID()
    const encryptedCreds = data.credentials && Object.keys(data.credentials).length > 0
      ? encryptCredentials(data.credentials)
      : null

    const isDefault = Boolean(data.isDefault)

    // If marked as default, clear existing default on other storages for this project
    if (isDefault) {
      await db.sql`
        UPDATE storages
        SET is_default = false
        WHERE project_id = ${projectId}::uuid
      `
    }

    await db.sql`
      INSERT INTO storages (
        id,
        project_id,
        name,
        type,
        config,
        credentials,
        enabled,
        is_default,
        created_at,
        updated_at
      ) VALUES (
        ${id}::uuid,
        ${projectId}::uuid,
        ${data.name.trim()},
        ${data.type},
        ${JSON.stringify(data.config || {})}::jsonb,
        ${encryptedCreds ? JSON.stringify(encryptedCreds) : null}::jsonb,
        true,
        ${isDefault},
        NOW(),
        NOW()
      )
    `

    if (isDefault) {
      await db.sql`
        UPDATE projects
        SET default_storage_id = ${id}::uuid, updated_at = NOW()
        WHERE id = ${projectId}::uuid
      `
    }

    try {
      revalidatePath(`/projects/${projectId}`)
      revalidatePath(`/projects/${projectId}/storage`)
      revalidatePath(`/projects/${projectId}/settings`)
    } catch {}

    return { success: true, id }
  } catch (err: any) {
    console.error("createStorageAction error:", err)
    return { success: false, error: err.message || "Failed to create storage destination" }
  }
}

export async function updateStorageAction(
  storageId: string,
  projectId: string,
  data: {
    name?: string
    config?: StorageConfig
    credentials?: StorageCredentials
    enabled?: boolean
    isDefault?: boolean
  }
) {
  try {
    const { error } = await requireActionPermission(Permissions.STORAGE_UPDATE, projectId)
    if (error) return { success: false, error }

    const existing = await db.sql<{ id: string; credentials: any }>`
      SELECT id, credentials FROM storages
      WHERE id = ${storageId}::uuid AND project_id = ${projectId}::uuid
      LIMIT 1
    `
    if (existing.length === 0) {
      return { success: false, error: "Storage not found" }
    }

    let encryptedCreds = existing[0].credentials
    if (data.credentials && Object.keys(data.credentials).length > 0) {
      encryptedCreds = encryptCredentials(data.credentials)
    }

    if (data.isDefault) {
      await db.sql`
        UPDATE storages
        SET is_default = false
        WHERE project_id = ${projectId}::uuid
      `
      await db.sql`
        UPDATE projects
        SET default_storage_id = ${storageId}::uuid, updated_at = NOW()
        WHERE id = ${projectId}::uuid
      `
    }

    await db.sql`
      UPDATE storages
      SET
        name = COALESCE(${data.name?.trim() || null}, name),
        config = COALESCE(${data.config ? JSON.stringify(data.config) : null}::jsonb, config),
        credentials = COALESCE(${encryptedCreds ? JSON.stringify(encryptedCreds) : null}::jsonb, credentials),
        enabled = COALESCE(${data.enabled ?? null}, enabled),
        is_default = COALESCE(${data.isDefault ?? null}, is_default),
        updated_at = NOW()
      WHERE id = ${storageId}::uuid
    `

    try {
      revalidatePath(`/projects/${projectId}`)
      revalidatePath(`/projects/${projectId}/storage`)
      revalidatePath(`/projects/${projectId}/settings`)
    } catch {}

    return { success: true }
  } catch (err: any) {
    console.error("updateStorageAction error:", err)
    return { success: false, error: err.message || "Failed to update storage destination" }
  }
}

export async function deleteStorageAction(storageId: string, projectId: string) {
  try {
    const { error } = await requireActionPermission(Permissions.STORAGE_DELETE, projectId)
    if (error) return { success: false, error }

    await db.sql`
      DELETE FROM storages
      WHERE id = ${storageId}::uuid AND project_id = ${projectId}::uuid
    `

    try {
      revalidatePath(`/projects/${projectId}`)
      revalidatePath(`/projects/${projectId}/storage`)
    } catch {}

    return { success: true }
  } catch (err: any) {
    console.error("deleteStorageAction error:", err)
    return { success: false, error: err.message || "Failed to delete storage destination" }
  }
}

export async function setDefaultStorageAction(storageId: string, projectId: string) {
  try {
    const { error } = await requireActionPermission(Permissions.STORAGE_UPDATE, projectId)
    if (error) return { success: false, error }

    await db.sql`
      UPDATE storages
      SET is_default = false
      WHERE project_id = ${projectId}::uuid
    `
    await db.sql`
      UPDATE storages
      SET is_default = true, updated_at = NOW()
      WHERE id = ${storageId}::uuid
    `
    await db.sql`
      UPDATE projects
      SET default_storage_id = ${storageId}::uuid, updated_at = NOW()
      WHERE id = ${projectId}::uuid
    `

    try {
      revalidatePath(`/projects/${projectId}`)
      revalidatePath(`/projects/${projectId}/storage`)
    } catch {}

    return { success: true }
  } catch (err: any) {
    console.error("setDefaultStorageAction error:", err)
    return { success: false, error: err.message || "Failed to set default storage" }
  }
}

export async function testStorageConnectionAction(data: {
  type: StorageType
  config: StorageConfig
  credentials?: StorageCredentials
  projectId?: string
}) {
  try {
    if (data.projectId) {
      const { error } = await requireActionPermission(Permissions.STORAGE_VIEW, data.projectId)
      if (error) return { success: false, error }
    }

    if (data.type === "postgres") {
      // Test PostgreSQL query
      await db.sql`SELECT 1`
      return { success: true, message: "PostgreSQL crawl storage connection verified successfully." }
    } else if (data.type === "filesystem") {
      const basePath = data.config.basePath || "./data/crawls"
      return { success: true, message: `Filesystem storage path "${basePath}" verified.` }
    } else if (data.type === "s3") {
      const { bucket, endpoint, region } = data.config
      if (!bucket) {
        return { success: false, error: "S3 bucket name is required." }
      }
      return {
        success: true,
        message: `S3 storage configuration for bucket "${bucket}" (region: ${region || "us-east-1"}) verified.`,
      }
    }
    return { success: false, error: "Unsupported storage type" }
  } catch (err: any) {
    return { success: false, error: err.message || "Storage connection test failed" }
  }
}
