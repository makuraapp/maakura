import { redirect } from "next/navigation"
import { auth } from "@/auth"
import { getDefaultWorkspace, getWorkspaceMember, getWorkspacePermissions, hasPermission } from "@/lib/rbac"
import { Permissions } from "@/lib/rbac/permissions"
import { EmailIntegrationView } from "@/features/integrations/components/email-integration-view"

export const metadata = {
  title: "Email (SMTP) Integration — MAAKURA",
}

export const dynamic = "force-dynamic"

export default async function EmailIntegrationPage() {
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

  return (
    <div className="space-y-6 w-full">
      <EmailIntegrationView canManage={canManage} />
    </div>
  )
}
