import { redirect } from "next/navigation"
import { auth } from "@/auth"
import { getDefaultWorkspace, getWorkspaceMember, getWorkspacePermissions, hasPermission } from "@/lib/rbac"
import { Permissions } from "@/lib/rbac/permissions"
import { ApiKeyService } from "@/lib/services/api-key-service"
import { SettingsService } from "@/lib/settings"
import { MCP_TOOLS } from "@/lib/mcp/mcp-tools"
import { McpIntegrationView } from "@/features/mcp/components/mcp-integration-view"

export const metadata = {
  title: "Model Context Protocol (MCP) - Maakura",
}

export const dynamic = "force-dynamic"

export default async function McpIntegrationPage() {
  const session = await auth()
  if (!session?.user?.id) redirect("/login")

  const workspace = await getDefaultWorkspace()
  if (!workspace) redirect("/login")

  let workspaceRole = "viewer"
  if (workspace.ownerId === session.user.id) {
    workspaceRole = "super_admin"
  } else {
    const membership = await getWorkspaceMember(workspace.id, session.user.id)
    if (!membership) redirect("/")
    workspaceRole = membership.role
  }

  const permissions = getWorkspacePermissions(workspaceRole)
  if (!hasPermission(permissions, Permissions.INTEGRATION_VIEW)) redirect("/")
  const canManage = hasPermission(permissions, Permissions.INTEGRATION_MANAGE)

  const baseUrl = (await SettingsService.getPlatformPublicUrl()) || process.env.AUTH_URL || "https://maakura.aakashdhakal.com.np"
  const keys = await ApiKeyService.listKeys()

  return (
    <div className="space-y-6 w-full">
      <McpIntegrationView
        initialKeys={keys}
        baseUrl={baseUrl}
        tools={MCP_TOOLS}
        canManage={canManage}
      />
    </div>
  )
}
