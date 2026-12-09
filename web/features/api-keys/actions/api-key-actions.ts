"use server"

import { revalidatePath } from "next/cache"
import { requireActionAuth } from "@/lib/action-auth"
import { ApiKeyService, ApiKeyRecord } from "@/lib/services/api-key-service"

export async function createApiKeyAction(data: {
  name: string
  role?: string
  projectId?: string
  expiresInDays?: number
}): Promise<{ success: boolean; data?: { rawKey: string; apiKey: ApiKeyRecord }; error?: string }> {
  try {
    const { error, session } = await requireActionAuth()
    if (error || !session?.user) {
      return { success: false, error: error || "Unauthorized" }
    }

    if (!data.name?.trim()) {
      return { success: false, error: "Key name is required" }
    }

    const userId = session.user.id || null
    const res = await ApiKeyService.createKey({
      name: data.name.trim(),
      userId,
      role: data.role || "admin",
      projectId: data.projectId || null,
      expiresInDays: data.expiresInDays || null,
    })

    try {
      revalidatePath("/api-keys")
      revalidatePath("/integrations/mcp")
    } catch {}

    return { success: true, data: res }
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to create API key" }
  }
}

export async function listApiKeysAction(): Promise<{ success: boolean; data?: ApiKeyRecord[]; error?: string }> {
  try {
    const { error, session } = await requireActionAuth()
    if (error || !session?.user) {
      return { success: false, error: error || "Unauthorized" }
    }

    const keys = await ApiKeyService.listKeys()
    return { success: true, data: keys }
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to list API keys" }
  }
}

export async function revokeApiKeyAction(id: string): Promise<{ success: boolean; error?: string }> {
  try {
    const { error, session } = await requireActionAuth()
    if (error || !session?.user) {
      return { success: false, error: error || "Unauthorized" }
    }

    const ok = await ApiKeyService.revokeKey(id)
    if (!ok) {
      return { success: false, error: "Failed to revoke key" }
    }

    try {
      revalidatePath("/api-keys")
      revalidatePath("/integrations/mcp")
    } catch {}

    return { success: true }
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to revoke API key" }
  }
}
