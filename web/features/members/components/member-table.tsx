"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Shield, User, Trash2, Loader2, Crown } from "lucide-react"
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
import { ConfirmDialog } from "@/components/shared/confirm-dialog"
import { tableShell } from "@/lib/ui-classes"
import { Users } from "lucide-react"
import { updateMemberRole, removeWorkspaceMember } from "../actions/member-actions"
import { AddMemberDialog } from "./add-member-dialog"

interface Member {
  id: string
  user_id: string
  role: string
  created_at: string
  updated_at: string
  user_name: string
  user_email: string
}

interface Owner {
  id: string
  name: string
  email: string
}

interface MemberTableProps {
  members: Member[]
  owner: Owner | null
  currentUserId?: string
}

const ROLE_OPTIONS = [
  { value: "admin", label: "Admin" },
  { value: "developer", label: "Developer" },
  { value: "operator", label: "Operator" },
  { value: "viewer", label: "Viewer" },
]

const ROLE_BADGE_VARIANT: Record<string, "default" | "secondary" | "success" | "warning" | "info" | "outline"> = {
  owner: "default",
  admin: "default",
  developer: "info",
  operator: "success",
  viewer: "secondary",
}

export function MemberTable({ members, owner, currentUserId }: MemberTableProps) {
  const router = useRouter()
  const [changingRoleId, setChangingRoleId] = useState<string | null>(null)
  const [removingId, setRemovingId] = useState<string | null>(null)
  const [memberToRemove, setMemberToRemove] = useState<Member | null>(null)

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

  const handleConfirmRemove = async () => {
    if (!memberToRemove) return
    const id = memberToRemove.id
    setRemovingId(id)
    try {
      const res = await removeWorkspaceMember(id)
      if (res.success) {
        toast.success("Member removed")
        router.refresh()
      } else {
        toast.error(res.error || "Failed to remove member")
      }
    } catch {
      toast.error("Failed to remove member")
    } finally {
      setRemovingId(null)
      setMemberToRemove(null)
    }
  }

  if (members.length === 0 && !owner) {
    return (
      <EmptyState
        icon={Users}
        title="No workspace members"
        description="Add team members to collaborate on crawler projects."
        action={<AddMemberDialog />}
      />
    )
  }

  return (
    <div className={`${tableShell} w-full`}>
      <div className="overflow-x-auto w-full">
        <table className="w-full text-xs text-left">
          <thead className="bg-muted/40 text-muted-foreground font-semibold border-b border-border">
            <tr>
              <th className="px-4 py-3">Name</th>
              <th className="px-4 py-3">Email</th>
              <th className="px-4 py-3">Role</th>
              <th className="px-4 py-3">Joined</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {/* Owner row */}
            {owner && (
              <tr className="hover:bg-muted/20 transition-colors">
                <td className="px-4 py-3">
                  <div className="flex items-center gap-2.5">
                    <div className="size-7 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 flex items-center justify-center font-bold text-xs shrink-0">
                      <Crown className="size-3.5" />
                    </div>
                    <span className="font-semibold text-foreground">{owner.name}</span>
                  </div>
                </td>
                <td className="px-4 py-3 font-mono text-muted-foreground">{owner.email}</td>
                <td className="px-4 py-3">
                  <Badge variant="default" className="gap-1 capitalize">
                    <Crown className="size-3" />
                    <span>Owner</span>
                  </Badge>
                </td>
                <td className="px-4 py-3 text-muted-foreground">—</td>
                <td className="px-4 py-3 text-right">
                  <span className="text-xs text-muted-foreground italic">Workspace owner</span>
                </td>
              </tr>
            )}

            {/* Member rows */}
            {members.map((m) => {
              const isSelf = currentUserId === m.user_id
              const isChangingRole = changingRoleId === m.id

              return (
                <tr key={m.id} className="hover:bg-muted/20 transition-colors">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2.5">
                      <div className="size-7 rounded-full bg-primary/10 text-primary border border-primary/20 flex items-center justify-center font-bold text-xs shrink-0">
                        {m.user_name.slice(0, 2).toUpperCase()}
                      </div>
                      <div className="flex flex-col">
                        <span className="font-semibold text-foreground flex items-center gap-1.5">
                          {m.user_name}
                          {isSelf && <Badge variant="muted">You</Badge>}
                        </span>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3 font-mono text-muted-foreground">{m.user_email}</td>
                  <td className="px-4 py-3">
                    {isChangingRole ? (
                      <div className="flex items-center gap-1.5">
                        <Loader2 className="size-3 animate-spin text-muted-foreground" />
                        <span className="text-xs text-muted-foreground">Updating...</span>
                      </div>
                    ) : (
                      <Select
                        value={m.role}
                        onValueChange={(val: any) => {
                          if (val && val !== m.role) handleRoleChange(m.id, val)
                        }}
                      >
                        <SelectTrigger size="sm" className="w-32 h-7 text-xs font-sans">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {ROLE_OPTIONS.map((opt) => (
                            <SelectItem key={opt.value} value={opt.value} className="text-xs">
                              {opt.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">
                    <RelativeTime date={m.created_at} />
                  </td>
                  <td className="px-4 py-3 text-right">
                    {!isSelf && (
                      <Button
                        size="icon-xs"
                        variant="ghost"
                        onClick={() => setMemberToRemove(m)}
                        disabled={removingId === m.id}
                        className="text-muted-foreground hover:text-destructive cursor-pointer"
                        title="Remove member"
                      >
                        {removingId === m.id ? (
                          <Loader2 className="size-3 animate-spin" />
                        ) : (
                          <Trash2 className="size-3" />
                        )}
                      </Button>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {/* Remove Member Confirmation Dialog */}
      <ConfirmDialog
        open={Boolean(memberToRemove)}
        onOpenChange={(open) => !open && setMemberToRemove(null)}
        title="Remove Workspace Member"
        description={`Are you sure you want to remove ${memberToRemove?.user_name} (${memberToRemove?.user_email}) from this workspace? They will lose access to all workspace resources.`}
        confirmText="Remove Member"
        variant="destructive"
        loading={removingId === memberToRemove?.id}
        onConfirm={handleConfirmRemove}
      />
    </div>
  )
}
