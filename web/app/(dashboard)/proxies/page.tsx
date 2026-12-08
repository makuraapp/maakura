import { redirect } from "next/navigation"
import { auth } from "@/auth"
import {
  getDefaultWorkspace,
  getWorkspaceMember,
  getWorkspacePermissions,
  hasPermission,
} from "@/lib/rbac"
import { Permissions } from "@/lib/rbac/permissions"
import { getAllProxies, getProxyProfiles } from "@/features/proxies/queries/get-proxies"
import { ProxyProfilesView } from "@/features/proxies/components/proxy-profiles-view"

export const metadata = {
  title: "Proxies",
}

export const dynamic = "force-dynamic"

export default async function ProxiesPage({
  searchParams,
}: {
  searchParams: Promise<{ profile?: string }>
}) {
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
  const [proxies, profiles, params] = await Promise.all([
    getAllProxies(),
    getProxyProfiles(),
    searchParams,
  ])

  return (
    <ProxyProfilesView
      initialProxies={proxies}
      initialProfiles={profiles}
      canManage={canManage}
      activeTab="proxies"
      initialProfileFilter={params?.profile || "all"}
    />
  )
}
