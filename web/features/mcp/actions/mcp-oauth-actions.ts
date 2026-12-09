"use server"

import { revalidatePath } from "next/cache"
import { requireActionPermission } from "@/lib/action-auth"
import { Permissions } from "@/lib/rbac"
import { McpOAuthService } from "@/lib/mcp/mcp-oauth"

export async function revokeMcpOAuthConnectionAction(id: string) {
  try {
    const { error } = await requireActionPermission(Permissions.INTEGRATION_MANAGE)
    if (error) return { success: false, error }

    await McpOAuthService.revokeConnection(id)
    revalidatePath("/integrations/mcp")
    return { success: true }
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to revoke connection" }
  }
}
