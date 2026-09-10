import { redirect } from "next/navigation"
import { auth } from "@/auth"
import { getDefaultWorkspace, getWorkspaceMember, getWorkspacePermissions, hasPermission } from "@/lib/rbac"
import { Permissions } from "@/lib/rbac/permissions"
import { PageHeader } from "@/components/layout/page-header"
import { SettingsService } from "@/lib/settings"
import { SettingsView } from "@/features/settings/components/settings-view"
import { TwoFactorSetup } from "@/features/users/components/two-factor-setup"

export const metadata = {
  title: "Platform Settings — MAAKURA",
}

export const dynamic = "force-dynamic"

export default async function SettingsPage() {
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

  const settings = await SettingsService.getPublicSummary()

  return (
    <div className="space-y-6 w-full">
      <PageHeader
        title="Platform Settings"
        description="Configure container registries, deployment defaults, and account security."
      />

      <SettingsView initialSettings={settings} />

      <TwoFactorSetup />
    </div>
  )
}
