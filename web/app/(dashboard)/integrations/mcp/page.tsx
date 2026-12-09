import { redirect } from "next/navigation"
import { auth } from "@/auth"
import { getDefaultWorkspace, getWorkspaceMember, getWorkspacePermissions, hasPermission } from "@/lib/rbac"
import { Permissions } from "@/lib/rbac/permissions"
import { McpOAuthService } from "@/lib/mcp/mcp-oauth"
import { SettingsService } from "@/lib/settings"
import { MCP_TOOLS } from "@/lib/mcp/mcp-tools"
import { McpIntegrationView } from "@/features/mcp/components/mcp-integration-view"

export const metadata = {
  title: "Model Context Protocol (MCP)",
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

  const [baseUrlRaw, connections] = await Promise.all([
    SettingsService.getPlatformPublicUrl(),
    McpOAuthService.listConnections(),
  ])
  const baseUrl = baseUrlRaw || process.env.AUTH_URL || "http://localhost:3000"

  return (
    <div className="space-y-6 w-full">
      <McpIntegrationView
        initialConnections={connections}
        baseUrl={baseUrl}
        tools={MCP_TOOLS}
        canManage={canManage}
      />
    </div>
  )
}
