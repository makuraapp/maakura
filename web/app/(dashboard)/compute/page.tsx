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
import { getComputeTargets } from "@/features/compute/queries/get-compute-targets"
import { ComputeTargetsView } from "@/features/compute/components/compute-targets-view"

export const metadata = {
  title: "Compute",
}

export const dynamic = "force-dynamic"

export default async function ComputePage() {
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
  const targets = await getComputeTargets()

  return (
    <div className="space-y-6 w-full">
      <PageHeader
        title="Compute Targets"
        description="Configure AWS ECS Fargate and Google Cloud Run Jobs to run spider containers remotely."
      />

      <ComputeTargetsView initialTargets={targets} canManage={canManage} />
    </div>
  )
}
