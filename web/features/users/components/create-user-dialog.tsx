"use client"

import { useState, useCallback } from "react"
import { useRouter } from "next/navigation"
import { Plus, Loader2, UserPlus, Eye, EyeOff, RefreshCw } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { createUserAction } from "../actions/user-actions"
import { addTriggerButton } from "@/lib/ui-classes"
import { generatePassword } from "@/lib/generate-password"

interface CreateUserDialogProps {
  trigger?: React.ReactNode
  onSuccess?: () => void
  currentRole?: string
}

export function CreateUserDialog({ trigger, onSuccess, currentRole }: CreateUserDialogProps) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [name, setName] = useState("")
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [showPassword, setShowPassword] = useState(false)
  const [workspaceRole, setWorkspaceRole] = useState("developer")
  const [error, setError] = useState<string | null>(null)

  const handleGenerate = useCallback(() => {
    setPassword(generatePassword())
    setShowPassword(true)
  }, [])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)

    if (!name.trim() || !email.trim() || !password) {
      setError("All fields are required")
      return
    }

    if (password.length < 6) {
      setError("Password must be at least 6 characters")
      return
    }

    setLoading(true)
    try {
      const res = await createUserAction({
        name: name.trim(),
        email: email.trim(),
        password,
        workspaceRole: workspaceRole as any,
      })

      if (!res.success) {
        setError(res.error || "Failed to create user")
        toast.error(res.error || "Failed to create user")
      } else {
        toast.success(`User "${res.data?.name}" created successfully`)
        setOpen(false)
        setName("")
        setEmail("")
        setPassword("")
        setShowPassword(false)
        setWorkspaceRole("developer")
        router.refresh()
        onSuccess?.()
      }
    } catch (err: any) {
      setError(err.message || "An unexpected error occurred")
      toast.error("Failed to create user")
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          trigger ? (
            (trigger as any)
          ) : (
            <Button size="sm" className={addTriggerButton}>
              <Plus className="size-3.5" />
              <span>Add User</span>
            </Button>
          )
        }
      />
      <DialogContent className="sm:max-w-md">
        <form onSubmit={handleSubmit}>
          <DialogHeader className="space-y-1 pb-1">
            <div className="flex items-center gap-2">
              <UserPlus className="size-4 text-primary shrink-0" />
              <DialogTitle className="text-base font-semibold">Add Platform User</DialogTitle>
            </div>
            <DialogDescription className="text-xs">
              Create a new user account with login credentials and assigned workspace role.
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

            <div className="space-y-2">
              <label className="text-xs font-semibold text-foreground block">
                Temporary Password <span className="text-destructive">*</span>
              </label>
              <div className="flex gap-1.5">
                <div className="relative flex-1">
                  <Input
                    type={showPassword ? "text" : "password"}
                    placeholder="Minimum 6 characters"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    disabled={loading}
                    className="font-mono h-9 pr-9"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                    tabIndex={-1}
                  >
                    {showPassword ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                  </button>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  onClick={handleGenerate}
                  disabled={loading}
                  className="shrink-0 cursor-pointer"
                  title="Generate password"
                >
                  <RefreshCw className="size-3.5" />
                </Button>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-foreground">
                Workspace Role
              </label>
              <Select value={workspaceRole} onValueChange={(val: any) => setWorkspaceRole(val || "developer")}>
                <SelectTrigger size="sm" className="w-full font-sans text-xs">
                  <SelectValue placeholder="Select role..." />
                </SelectTrigger>
                <SelectContent>
                  {currentRole === "super_admin" && (
                    <SelectItem value="super_admin" className="text-xs">
                      Super Admin
                    </SelectItem>
                  )}
                  <SelectItem value="admin" className="text-xs">
                    Admin
                  </SelectItem>
                  <SelectItem value="developer" className="text-xs">
                    Developer
                  </SelectItem>
                  <SelectItem value="operator" className="text-xs">
                    Operator
                  </SelectItem>
                  <SelectItem value="viewer" className="text-xs">
                    Viewer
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
              <span>Create Account</span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
