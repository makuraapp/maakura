"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Plus, Loader2, UserPlus } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { addWorkspaceMember } from "../actions/member-actions"
import { addTriggerButton } from "@/lib/ui-classes"

export function AddMemberDialog() {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [email, setEmail] = useState("")
  const [role, setRole] = useState<string>("viewer")
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)

    if (!email.trim()) {
      setError("Email is required")
      return
    }

    setLoading(true)
    try {
      const res = await addWorkspaceMember(email.trim(), role)

      if (!res.success) {
        setError(res.error || "Failed to add member")
        toast.error(res.error || "Failed to add member")
      } else {
        toast.success("Member added successfully")
        setOpen(false)
        setEmail("")
        setRole("viewer")
        router.refresh()
      }
    } catch (err: any) {
      setError(err.message || "An unexpected error occurred")
      toast.error("Failed to add member")
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button size="sm" className={addTriggerButton}>
            <Plus className="size-3.5" />
            <span>Add Member</span>
          </Button>
        }
      />
      <DialogContent className="sm:max-w-md">
        <form onSubmit={handleSubmit}>
          <DialogHeader className="space-y-1 pb-1">
            <div className="flex items-center gap-2">
              <UserPlus className="size-4 text-primary shrink-0" />
              <DialogTitle className="text-base font-semibold">Add Workspace Member</DialogTitle>
            </div>
            <DialogDescription className="text-xs">
              Invite an existing user to this workspace by their email address.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-5 py-4">
            {error && (
              <div className="p-3.5 text-xs rounded-md bg-destructive/10 text-destructive border border-destructive/20 font-medium">
                {error}
              </div>
            )}

            <div className="space-y-2">
              <label className="text-xs font-semibold text-foreground block">
                Email Address <span className="text-destructive">*</span>
              </label>
              <Input
                type="email"
                placeholder="user@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={loading}
                className="font-mono h-9"
                autoFocus
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-foreground">
                Role
              </label>
              <Select value={role} onValueChange={(val: any) => setRole(val || "viewer")}>
                <SelectTrigger className="font-sans text-xs">
                  <SelectValue placeholder="Select role..." />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="viewer" className="text-xs">
                    Viewer — View-only access to projects and runs
                  </SelectItem>
                  <SelectItem value="operator" className="text-xs">
                    Operator — View and execute crawlers, manage schedules
                  </SelectItem>
                  <SelectItem value="developer" className="text-xs">
                    Developer — Create and edit spiders, deployments, projects
                  </SelectItem>
                  <SelectItem value="admin" className="text-xs">
                    Admin — Full access, manage projects, members, and settings
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <DialogFooter className="gap-2.5 sm:gap-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setOpen(false)}
              disabled={loading}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={loading} className="gap-1.5 font-medium">
              {loading && <Loader2 className="size-3.5 animate-spin" />}
              <span>Add Member</span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
