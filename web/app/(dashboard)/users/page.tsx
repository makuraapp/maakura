import { redirect } from "next/navigation"
import { PageHeader } from "@/components/layout/page-header"
import { getUsersWithWorkspace } from "@/features/users/queries/get-users"
import { UserTable } from "@/features/users/components/user-table"
import { CreateUserDialog } from "@/features/users/components/create-user-dialog"
import { auth } from "@/auth"
import { getDefaultWorkspace, getWorkspaceMember, getWorkspacePermissions, hasPermission } from "@/lib/rbac"
import { Permissions } from "@/lib/rbac/permissions"

export const dynamic = "force-dynamic"

export const metadata = {
  title: "Users & Teams - Maakura",
}

export default async function UsersPage() {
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
  const canView = hasPermission(permissions, Permissions.MEMBER_VIEW)
  const canInvite = hasPermission(permissions, Permissions.MEMBER_INVITE)

  if (!canView) redirect("/")

  const users = await getUsersWithWorkspace()

  return (
    <div className="space-y-6 w-full">
      <PageHeader
        title="Team & Users"
        description="Manage administrator and developer access permissions for this scraping cluster."
        actions={canInvite ? <CreateUserDialog currentRole={workspaceRole} /> : undefined}
      />

      <div className="space-y-3 w-full">
        <div>
          <h2 className="text-sm font-semibold text-foreground tracking-tight">
            Registered Platform Users ({users.length})
          </h2>
          <p className="text-xs text-muted-foreground">
            Members can execute spiders, inspect telemetry, and download yielded items.
          </p>
        </div>

        <UserTable
          users={users}
          currentUserId={session.user.id}
          currentRole={workspaceRole}
          canUpdateRole={hasPermission(permissions, Permissions.MEMBER_UPDATE_ROLE)}
          canRemove={hasPermission(permissions, Permissions.MEMBER_REMOVE)}
        />
      </div>
    </div>
  )
}
