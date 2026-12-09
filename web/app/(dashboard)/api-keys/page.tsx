import { redirect } from "next/navigation"
import { auth } from "@/auth"
import {
  getDefaultWorkspace,
  getWorkspaceMember,
  getWorkspacePermissions,
  hasPermission,
} from "@/lib/rbac"
import { Permissions } from "@/lib/rbac/permissions"
import { ApiKeyService } from "@/lib/services/api-key-service"
import { ApiKeysView } from "@/features/api-keys/components/api-keys-view"

export const metadata = {
  title: "API Keys",
}

export const dynamic = "force-dynamic"

export default async function ApiKeysPage() {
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
  if (!hasPermission(permissions, Permissions.SETTINGS_VIEW)) redirect("/")

  const canManage = hasPermission(permissions, Permissions.SETTINGS_MANAGE)
  const keys = await ApiKeyService.listKeys()

  return <ApiKeysView initialKeys={keys} canManage={canManage} />
}
