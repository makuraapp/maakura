"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Pencil, Loader2 } from "lucide-react"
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
import { updateUserAction } from "../actions/user-actions"
import type { User as UserType } from "../types"

interface EditUserDialogProps {
  user: UserType
}

export function EditUserDialog({ user }: EditUserDialogProps) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [name, setName] = useState(user.name)
  const [email, setEmail] = useState(user.email)
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)

    if (!name.trim() || !email.trim()) {
      setError("Name and email are required")
      return
    }

    setLoading(true)
    try {
      const res = await updateUserAction(user.id, {
        name: name.trim(),
        email: email.trim(),
        role: user.role,
      })

      if (!res.success) {
        setError(res.error || "Failed to update user")
        toast.error(res.error || "Failed to update user")
      } else {
        toast.success("User updated successfully")
        setOpen(false)
        router.refresh()
      }
    } catch (err: any) {
      setError(err.message || "An unexpected error occurred")
      toast.error("Failed to update user")
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => { setOpen(v); if (v) { setName(user.name); setEmail(user.email); setError(null) } }}>
      <DialogTrigger
        render={<Button size="icon-xs" variant="ghost" className="text-muted-foreground hover:text-foreground cursor-pointer" title="Edit profile"><Pencil className="size-3" /></Button>}
      />
      <DialogContent className="sm:max-w-md">
        <form onSubmit={handleSubmit}>
          <DialogHeader className="space-y-1 pb-1">
            <div className="flex items-center gap-2">
              <Pencil className="size-4 text-primary shrink-0" />
              <DialogTitle className="text-base font-semibold">Edit User</DialogTitle>
            </div>
            <DialogDescription className="text-xs">
              Update name or email for {user.name}.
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
                Full Name <span className="text-destructive">*</span>
              </label>
              <Input
                placeholder="e.g. John Doe"
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={loading}
                className="h-9"
                autoFocus
              />
            </div>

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
              />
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
              <span>Save Changes</span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
