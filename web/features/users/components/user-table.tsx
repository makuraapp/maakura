"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Users, Shield, User, Trash2, Loader2, Crown } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { EmptyState } from "@/components/shared/empty-state"
import { RelativeTime } from "@/components/shared/relative-time"
import { truncateId } from "@/lib/utils"
import { tableShell } from "@/lib/ui-classes"
import { deleteUserAction } from "../actions/user-actions"
import { updateMemberRole, removeWorkspaceMember } from "@/features/members/actions/member-actions"
import { EditUserDialog } from "./edit-user-dialog"
import { ChangePasswordDialog } from "./change-password-dialog"
import type { UserWithWorkspace } from "../queries/get-users"

import { ConfirmDialog } from "@/components/shared/confirm-dialog"

interface UserTableProps {
  users: UserWithWorkspace[]
  currentUserId?: string
  currentRole?: string
  canUpdateRole?: boolean
  canRemove?: boolean
}

const WORKSPACE_ROLE_OPTIONS = [
  { value: "super_admin", label: "Super Admin" },
  { value: "admin", label: "Admin" },
  { value: "developer", label: "Developer" },
  { value: "operator", label: "Operator" },
  { value: "viewer", label: "Viewer" },
]

const ROLE_BADGE: Record<string, { variant: "default" | "secondary" | "success" | "warning" | "info" | "outline"; icon: typeof Shield }> = {
  super_admin: { variant: "default", icon: Crown },
  owner: { variant: "default", icon: Crown },
  admin: { variant: "default", icon: Shield },
  developer: { variant: "info", icon: User },
  operator: { variant: "success", icon: User },
  viewer: { variant: "secondary", icon: User },
}

export function UserTable({ users, currentUserId, currentRole, canUpdateRole = false, canRemove = false }: UserTableProps) {
  const router = useRouter()
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [userToDelete, setUserToDelete] = useState<UserWithWorkspace | null>(null)
  const [changingRoleId, setChangingRoleId] = useState<string | null>(null)
  const [removingMemberId, setRemovingMemberId] = useState<string | null>(null)
  const [memberToRemove, setMemberToRemove] = useState<UserWithWorkspace | null>(null)

  const handleConfirmDelete = async () => {
    if (!userToDelete) return
    const id = userToDelete.id
    setDeletingId(id)
    try {
      const res = await deleteUserAction(id)
      if (res.success) {
        toast.success("User deleted")
        router.refresh()
      } else {
        toast.error(res.error || "Failed to delete user")
      }
    } catch {
      toast.error("Failed to delete user")
    } finally {
      setDeletingId(null)
      setUserToDelete(null)
    }
  }

  const handleRoleChange = async (memberId: string, newRole: string) => {
    setChangingRoleId(memberId)
    try {
      const res = await updateMemberRole(memberId, newRole)
      if (res.success) {
        toast.success("Role updated")
        router.refresh()
      } else {
        toast.error(res.error || "Failed to update role")
      }
    } catch {
      toast.error("Failed to update role")
    } finally {
      setChangingRoleId(null)
    }
  }

  const handleConfirmRemoveMember = async () => {
    if (!memberToRemove?.workspaceMemberId) return
    const id = memberToRemove.workspaceMemberId
    setRemovingMemberId(id)
    try {
      const res = await removeWorkspaceMember(id)
      if (res.success) {
        toast.success("Member removed from workspace")
        router.refresh()
      } else {
        toast.error(res.error || "Failed to remove member")
      }
    } catch {
      toast.error("Failed to remove member")
    } finally {
      setRemovingMemberId(null)
      setMemberToRemove(null)
    }
  }

  if (users.length === 0) {
    return (
      <EmptyState
        icon={Users}
        title="No users registered"
        description="Add team members to grant access to crawler projects and execution controls."
      />
    )
  }

  return (
    <div className={`${tableShell} w-full`}>
      <div className="overflow-x-auto w-full">
        <table className="w-full text-xs text-left">
          <thead className="bg-muted/40 text-muted-foreground font-semibold border-b border-border">
            <tr>
              <th className="px-4 py-3">User</th>
              <th className="px-4 py-3">Email</th>
              <th className="px-4 py-3">Workspace Role</th>
              <th className="px-4 py-3">User ID</th>
              <th className="px-4 py-3">Added</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {users.map((u) => {
              const isSelf = currentUserId === u.id
              const wsRole = u.workspaceRole || "viewer"
              const badge = ROLE_BADGE[wsRole] || ROLE_BADGE.viewer
              const RoleIcon = badge.icon
              const isOwner = u.isOwner
              const isSuperAdmin = wsRole === "super_admin" || isOwner
              const iAmSuperAdmin = currentRole === "super_admin"
              const isTargetProtected = isSuperAdmin && !iAmSuperAdmin
              const isChangingRole = changingRoleId === u.workspaceMemberId
              const visibleRoleOptions = iAmSuperAdmin
                ? WORKSPACE_ROLE_OPTIONS
                : WORKSPACE_ROLE_OPTIONS.filter((o) => o.value !== "super_admin")

              return (
                <tr key={u.id} className="hover:bg-muted/20 transition-colors">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2.5">
                      <div className={`size-7 rounded-full flex items-center justify-center font-bold text-xs shrink-0 border ${
                        isSuperAdmin
                          ? "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20"
                          : "bg-primary/10 text-primary border-primary/20"
                      }`}>
                        {isSuperAdmin ? <Crown className="size-3.5" /> : u.name.slice(0, 2).toUpperCase()}
                      </div>
                      <div className="flex flex-col">
                        <span className="font-semibold text-foreground flex items-center gap-1.5">
                          {u.name}
                          {isSelf && (
                            <Badge variant="muted">You</Badge>
                          )}
                        </span>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3 font-mono text-muted-foreground">
                    {u.email}
                  </td>
                  <td className="px-4 py-3">
                    {isSuperAdmin ? (
                      <Badge variant="default" className="gap-1 capitalize">
                        <Crown className="size-3" />
                        <span>Super Admin</span>
                      </Badge>
                    ) : isChangingRole ? (
                      <div className="flex items-center gap-1.5">
                        <Loader2 className="size-3 animate-spin text-muted-foreground" />
                        <span className="text-xs text-muted-foreground">Updating...</span>
                      </div>
                    ) : u.workspaceMemberId && canUpdateRole && !isTargetProtected ? (
                      <Select
                        value={wsRole}
                        onValueChange={(val: any) => {
                          if (val && val !== wsRole) handleRoleChange(u.workspaceMemberId!, val)
                        }}
                      >
                        <SelectTrigger size="sm" className="w-36 h-7 text-xs font-sans">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {visibleRoleOptions.map((opt) => (
                            <SelectItem key={opt.value} value={opt.value} className="text-xs">
                              {opt.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ) : (
                      <Badge variant={badge.variant} className="capitalize text-xs">
                        {wsRole === "super_admin" ? "Super Admin" : wsRole}
                      </Badge>
                    )}
                  </td>
                  <td className="px-4 py-3 font-mono text-muted-foreground text-xs">
                    {truncateId(u.id, 10)}
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">
                    <RelativeTime date={u.createdAt} />
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="flex items-center justify-end gap-1">
                      {canUpdateRole && !isTargetProtected && <EditUserDialog user={u} />}
                      {canUpdateRole && !isTargetProtected && <ChangePasswordDialog user={u} />}
                      {canRemove && !isSelf && u.workspaceMemberId && !isTargetProtected && (
                        <Button
                          size="icon-xs"
                          variant="ghost"
                          onClick={() => setMemberToRemove(u)}
                          disabled={removingMemberId === u.workspaceMemberId}
                          className="text-muted-foreground hover:text-destructive cursor-pointer"
                          title="Remove from workspace"
                        >
                          {removingMemberId === u.workspaceMemberId ? (
                            <Loader2 className="size-3 animate-spin" />
                          ) : (
                            <Trash2 className="size-3" />
                          )}
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {/* Delete User Confirmation Dialog */}
      <ConfirmDialog
        open={Boolean(userToDelete)}
        onOpenChange={(open) => !open && setUserToDelete(null)}
        title="Remove Team Member"
        description={`Are you sure you want to remove ${userToDelete?.name} (${userToDelete?.email})? They will immediately lose access to all projects and credentials.`}
        confirmText="Remove Member"
        variant="destructive"
        loading={deletingId === userToDelete?.id}
        onConfirm={handleConfirmDelete}
      />

      {/* Remove Workspace Member Confirmation Dialog */}
      <ConfirmDialog
        open={Boolean(memberToRemove)}
        onOpenChange={(open) => !open && setMemberToRemove(null)}
        title="Remove from Workspace"
        description={`Are you sure you want to remove ${memberToRemove?.name} (${memberToRemove?.email}) from this workspace? They will lose access to all workspace resources.`}
        confirmText="Remove"
        variant="destructive"
        loading={removingMemberId === memberToRemove?.workspaceMemberId}
        onConfirm={handleConfirmRemoveMember}
      />
    </div>
  )
}
