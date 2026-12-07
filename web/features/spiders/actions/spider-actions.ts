"use server"

import { revalidatePath } from "next/cache"
import { db } from "@/lib/prisma"
import { requireActionPermission } from "@/lib/action-auth"
import { Permissions } from "@/lib/rbac"
import type { CreateSpiderInput, UpdateSpiderInput } from "../types"

export async function createSpiderAction(input: CreateSpiderInput) {
  try {
    const { error, session } = await requireActionPermission(Permissions.SPIDER_CREATE, input.projectId)
    if (error) return { success: false, error }

    const userId = session?.user?.id || null
    const id = crypto.randomUUID()
    const name = input.name.trim()
    const spiderName = input.spiderName.trim()
    const path = input.path.trim()
    const enabled = input.enabled ?? true

    if (!name || !spiderName || !path) {
      return { success: false, error: "Name, spider identifier, and path are required" }
    }

    const inserted = (await db.sql`
      INSERT INTO crawlers (
        id,
        project_id,
        name,
        spider_name,
        path,
        enabled,
        created_by,
        created_at,
        updated_at
      ) VALUES (
        ${id}::uuid,
        ${input.projectId}::uuid,
        ${name},
        ${spiderName},
        ${path},
        ${enabled},
        ${userId}::uuid,
        NOW(),
        NOW()
      )
      RETURNING id, name, spider_name
    `) as any[]

    revalidatePath(`/projects/${input.projectId}`)
    revalidatePath(`/projects/${input.projectId}/spiders`)

    return { success: true, spider: inserted[0] }
  } catch (error: any) {
    console.error("createSpiderAction error:", error)
    return { success: false, error: error.message || "Failed to create spider" }
  }
}

export async function updateSpiderAction(spiderId: string, projectId: string, input: UpdateSpiderInput) {
  try {
    const { error } = await requireActionPermission(Permissions.SPIDER_UPDATE, projectId)
    if (error) return { success: false, error }

    const spiderArgsJson = input.spiderArgs !== undefined ? JSON.stringify(input.spiderArgs) : null
    const telemetryConfigJson = input.telemetryConfig !== undefined ? JSON.stringify(input.telemetryConfig) : null
    const updateProxyProfile = input.defaultProxyProfileId !== undefined
    const updateComputeTarget = input.defaultComputeTargetId !== undefined
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    const safeProxyProfileId =
      input.defaultProxyProfileId && uuidRegex.test(input.defaultProxyProfileId)
        ? input.defaultProxyProfileId
        : null
    const safeComputeTargetId =
      input.defaultComputeTargetId && uuidRegex.test(input.defaultComputeTargetId)
        ? input.defaultComputeTargetId
        : null

    await db.sql`
      UPDATE crawlers
      SET
        name = COALESCE(${input.name?.trim() || null}, name),
        spider_name = COALESCE(${input.spiderName?.trim() || null}, spider_name),
        path = COALESCE(${input.path?.trim() || null}, path),
        enabled = COALESCE(${input.enabled ?? null}, enabled),
        default_export_format = COALESCE(${input.defaultExportFormat || null}, default_export_format),
        spider_args = CASE WHEN ${spiderArgsJson}::jsonb IS NOT NULL THEN ${spiderArgsJson}::jsonb ELSE spider_args END,
        telemetry_config = CASE WHEN ${telemetryConfigJson}::jsonb IS NOT NULL THEN ${telemetryConfigJson}::jsonb ELSE telemetry_config END,
        default_proxy_profile_id = CASE WHEN ${updateProxyProfile} THEN ${safeProxyProfileId}::uuid ELSE default_proxy_profile_id END,
        default_compute_target_id = CASE WHEN ${updateComputeTarget} THEN ${safeComputeTargetId}::uuid ELSE default_compute_target_id END,
        updated_at = NOW()
      WHERE id = ${spiderId}::uuid AND project_id = ${projectId}::uuid
    `

    revalidatePath(`/projects/${projectId}`)
    revalidatePath(`/projects/${projectId}/spiders`)
    revalidatePath(`/projects/${projectId}/spiders/${spiderId}`)

    return { success: true }
  } catch (error: any) {
    console.error("updateSpiderAction error:", error)
    return { success: false, error: error.message || "Failed to update spider" }
  }
}

export async function toggleSpiderAction(spiderId: string, projectId: string, enabled: boolean) {
  try {
    const { error } = await requireActionPermission(Permissions.SPIDER_UPDATE, projectId)
    if (error) return { success: false, error }

    await db.sql`
      UPDATE crawlers
      SET enabled = ${enabled}, updated_at = NOW()
      WHERE id = ${spiderId}::uuid AND project_id = ${projectId}::uuid
    `

    revalidatePath(`/projects/${projectId}`)
    revalidatePath(`/projects/${projectId}/spiders`)
    revalidatePath(`/projects/${projectId}/spiders/${spiderId}`)

    return { success: true }
  } catch (error: any) {
    console.error("toggleSpiderAction error:", error)
    return { success: false, error: error.message || "Failed to toggle spider" }
  }
}

export async function deleteSpiderAction(spiderId: string, projectId: string) {
  try {
    const { error } = await requireActionPermission(Permissions.SPIDER_DELETE, projectId)
    if (error) return { success: false, error }

    await db.sql`
      DELETE FROM crawlers
      WHERE id = ${spiderId}::uuid AND project_id = ${projectId}::uuid
    `

    revalidatePath(`/projects/${projectId}`)
    revalidatePath(`/projects/${projectId}/spiders`)

    return { success: true }
  } catch (error: any) {
    console.error("deleteSpiderAction error:", error)
    return { success: false, error: error.message || "Failed to delete spider" }
  }
}
