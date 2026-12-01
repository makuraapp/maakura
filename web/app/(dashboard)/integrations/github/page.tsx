import { redirect } from "next/navigation"
import { auth } from "@/auth"
import { getDefaultWorkspace, getWorkspaceMember, getWorkspacePermissions, hasPermission } from "@/lib/rbac"
import { Permissions } from "@/lib/rbac/permissions"
import { SettingsService } from "@/lib/settings"
import { GitHubIntegrationView } from "@/features/integrations/components/github-integration-view"

export const metadata = {
  title: "GitHub App Integration",
}

export const dynamic = "force-dynamic"

export default async function GitHubIntegrationPage() {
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
  const apps = await SettingsService.getGitHubAppSummaries()
  const hasPat = Boolean(await SettingsService.get("GITHUB_PAT"))

  return (
    <div className="space-y-6 w-full">
      <GitHubIntegrationView initialApps={apps} initialHasPat={hasPat} canManage={canManage} />
    </div>
  )
}
