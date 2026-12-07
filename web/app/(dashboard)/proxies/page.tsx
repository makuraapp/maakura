import { redirect } from "next/navigation"
import { auth } from "@/auth"
import {
  getDefaultWorkspace,
  getWorkspaceMember,
  getWorkspacePermissions,
  hasPermission,
} from "@/lib/rbac"
import { Permissions } from "@/lib/rbac/permissions"
import { PageHeader } from "@/components/layout/page-header"
import { getProxyProfiles } from "@/features/proxies/queries/get-proxies"
import { ProxyProfilesView } from "@/features/proxies/components/proxy-profiles-view"

export const metadata = {
  title: "Proxies",
}

export const dynamic = "force-dynamic"

export default async function ProxiesPage() {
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
  const profiles = await getProxyProfiles()

  return (
    <div className="space-y-6 w-full">
      <PageHeader
        title="Proxies"
        description="Manage reusable proxy profiles and rotating proxy pools for spider runs and schedules."
      />

      <ProxyProfilesView initialProfiles={profiles} canManage={canManage} />
    </div>
  )
}
