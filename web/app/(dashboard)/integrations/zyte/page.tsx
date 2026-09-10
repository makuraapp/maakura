import { redirect } from "next/navigation"
import { auth } from "@/auth"
import { getDefaultWorkspace, getWorkspaceMember, getWorkspacePermissions, hasPermission } from "@/lib/rbac"
import { Permissions } from "@/lib/rbac/permissions"
import { SettingsService } from "@/lib/settings"
import { ZyteScrapyCloudClient } from "@/lib/zyte/client"
import { ZyteIntegrationView } from "@/features/integrations/components/zyte-integration-view"
import { db } from "@/lib/prisma"

export const metadata = {
  title: "Zyte Scrapy Cloud Integration — MAAKURA",
}

export const dynamic = "force-dynamic"

export default async function ZyteIntegrationPage() {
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

  const accounts = await SettingsService.getZyteAccountSummaries()
  let initialProjects: any[] = []
  let initialPlatformProjects: Array<{ id: string; name: string; zyteProjectId: string | null }> = []

  // Fetch discovered projects across accounts if configured
  if (accounts.some((a) => a.configured)) {
    try {
      const pData = await ZyteScrapyCloudClient.listProjectsV2()
      initialProjects = pData.results || []
    } catch {}
  }

  // Fetch projects from platform DB that are linked to Zyte
  try {
    const rows = await db.sql<{ id: string; name: string; zyte_project_id: string | null }>`
      SELECT id, name, zyte_project_id FROM projects WHERE provider = 'zyte' OR zyte_project_id IS NOT NULL ORDER BY name ASC
    `
    initialPlatformProjects = rows.map((r) => ({
      id: r.id,
      name: r.name,
      zyteProjectId: r.zyte_project_id,
    }))
  } catch {}

  const canManage = hasPermission(permissions, Permissions.INTEGRATION_MANAGE)

  return (
    <div className="space-y-6 w-full">
      <ZyteIntegrationView
        initialAccounts={accounts}
        initialProjects={initialProjects}
        initialPlatformProjects={initialPlatformProjects}
        canManage={canManage}
      />
    </div>
  )
}
