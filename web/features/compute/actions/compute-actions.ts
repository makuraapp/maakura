"use server"

import { revalidatePath } from "next/cache"
import { db } from "@/lib/prisma"
import { encryptCredentials } from "@/lib/crypto"
import { requireActionPermission } from "@/lib/action-auth"
import { Permissions } from "@/lib/rbac"
import type { ComputeTargetInput, ComputeTargetType } from "../types"

const VALID_TYPES = new Set<ComputeTargetType>(["aws_ecs", "gcp_cloud_run"])

function validateConfig(type: ComputeTargetType, config: Record<string, any>): string | null {
  if (type === "aws_ecs") {
    if (!String(config.region || "").trim()) return "AWS region is required."
    if (!String(config.cluster || "").trim()) return "ECS cluster name or ARN is required."
    if (!String(config.taskDefinition || "").trim()) return "ECS task definition is required."
    if (!String(config.containerName || "").trim()) return "ECS container name is required."
    const subnets = Array.isArray(config.subnets)
      ? config.subnets.filter((s: any) => String(s).trim())
      : []
    if (subnets.length === 0) return "At least one VPC subnet ID is required for ECS Fargate."
    return null
  }
  if (type === "gcp_cloud_run") {
    if (!String(config.projectId || "").trim()) return "GCP Project ID is required."
    if (!String(config.region || "").trim()) return "GCP region is required."
    if (!String(config.jobName || "").trim()) return "Cloud Run Job name is required."
    return null
  }
  return "Unsupported compute target type."
}

function normalizeCredentials(
  type: ComputeTargetType,
  credentials?: Record<string, any> | null
): { encrypted: string | null; error?: string } {
  if (!credentials) return { encrypted: null }

  if (type === "aws_ecs") {
    const accessKeyId = String(credentials.accessKeyId || "").trim()
    const secretAccessKey = String(credentials.secretAccessKey || "").trim()
    const sessionToken = String(credentials.sessionToken || "").trim()
    if (!accessKeyId && !secretAccessKey) return { encrypted: null }
    if (!accessKeyId || !secretAccessKey) {
      return { encrypted: null, error: "Both AWS Access Key ID and Secret Access Key are required." }
    }
    return {
      encrypted: encryptCredentials({
        accessKeyId,
        secretAccessKey,
        ...(sessionToken ? { sessionToken } : {}),
      }),
    }
  }

  if (type === "gcp_cloud_run") {
    const rawJson = String(credentials.serviceAccountJson || "").trim()
    if (!rawJson) return { encrypted: null }
    try {
      const parsed = JSON.parse(rawJson)
      if (!parsed.client_email || !parsed.private_key) {
        return {
          encrypted: null,
          error: "Service Account JSON must contain client_email and private_key.",
        }
      }
      return { encrypted: encryptCredentials(parsed) }
    } catch {
      return { encrypted: null, error: "Invalid Service Account JSON." }
    }
  }

  return { encrypted: null }
}

export async function createComputeTargetAction(input: ComputeTargetInput) {
  try {
    const { error } = await requireActionPermission(Permissions.SETTINGS_MANAGE)
    if (error) return { success: false, error }

    const name = String(input.name || "").trim()
    if (!name) return { success: false, error: "Compute target name is required." }

    if (!VALID_TYPES.has(input.type)) {
      return { success: false, error: "Invalid compute target type." }
    }

    const cfgErr = validateConfig(input.type, input.config || {})
    if (cfgErr) return { success: false, error: cfgErr }

    const { encrypted, error: credErr } = normalizeCredentials(input.type, input.credentials)
    if (credErr) return { success: false, error: credErr }

    const id = crypto.randomUUID()
    const enabled = input.enabled !== false

    await db.sql`
      INSERT INTO compute_targets (
        id,
        name,
        description,
        type,
        config,
        credentials,
        enabled,
        created_at,
        updated_at
      )
      VALUES (
        ${id}::uuid,
        ${name},
        ${input.description?.trim() || null},
        ${input.type},
        ${JSON.stringify(input.config || {})}::jsonb,
        ${encrypted},
        ${enabled},
        NOW(),
        NOW()
      )
    `

    revalidatePath("/compute")
    return { success: true, id }
  } catch (err: any) {
    if (err?.code === "23505" || String(err?.message || "").includes("duplicate key")) {
      return { success: false, error: "A compute target with this name already exists." }
    }
    return { success: false, error: err?.message || "Failed to create compute target." }
  }
}

export async function updateComputeTargetAction(id: string, input: ComputeTargetInput) {
  try {
    const { error } = await requireActionPermission(Permissions.SETTINGS_MANAGE)
    if (error) return { success: false, error }

    const name = String(input.name || "").trim()
    if (!name) return { success: false, error: "Compute target name is required." }

    if (!VALID_TYPES.has(input.type)) {
      return { success: false, error: "Invalid compute target type." }
    }

    const cfgErr = validateConfig(input.type, input.config || {})
    if (cfgErr) return { success: false, error: cfgErr }

    const { encrypted, error: credErr } = normalizeCredentials(input.type, input.credentials)
    if (credErr) return { success: false, error: credErr }

    const enabled = input.enabled !== false

    if (encrypted) {
      await db.sql`
        UPDATE compute_targets
        SET
          name = ${name},
          description = ${input.description?.trim() || null},
          type = ${input.type},
          config = ${JSON.stringify(input.config || {})}::jsonb,
          credentials = ${encrypted},
          enabled = ${enabled},
          updated_at = NOW()
        WHERE id = ${id}::uuid
      `
    } else {
      await db.sql`
        UPDATE compute_targets
        SET
          name = ${name},
          description = ${input.description?.trim() || null},
          type = ${input.type},
          config = ${JSON.stringify(input.config || {})}::jsonb,
          enabled = ${enabled},
          updated_at = NOW()
        WHERE id = ${id}::uuid
      `
    }

    revalidatePath("/compute")
    return { success: true }
  } catch (err: any) {
    if (err?.code === "23505" || String(err?.message || "").includes("duplicate key")) {
      return { success: false, error: "A compute target with this name already exists." }
    }
    return { success: false, error: err?.message || "Failed to update compute target." }
  }
}

export async function toggleComputeTargetAction(id: string, enabled: boolean) {
  try {
    const { error } = await requireActionPermission(Permissions.SETTINGS_MANAGE)
    if (error) return { success: false, error }

    await db.sql`
      UPDATE compute_targets
      SET enabled = ${enabled}, updated_at = NOW()
      WHERE id = ${id}::uuid
    `
    revalidatePath("/compute")
    return { success: true }
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to toggle compute target." }
  }
}

export async function deleteComputeTargetAction(id: string) {
  try {
    const { error } = await requireActionPermission(Permissions.SETTINGS_MANAGE)
    if (error) return { success: false, error }

    await db.sql`DELETE FROM compute_targets WHERE id = ${id}::uuid`
    revalidatePath("/compute")
    return { success: true }
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to delete compute target." }
  }
}
