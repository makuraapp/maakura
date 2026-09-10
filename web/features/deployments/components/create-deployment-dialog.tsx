"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Rocket, Loader2, GitBranch, GitCommit } from "lucide-react"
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
import { deployProjectCrawlersAction } from "@/features/crawlers/actions/crawler-actions"

interface CreateDeploymentDialogProps {
  projectId: string
  trigger?: React.ReactNode
  onSuccess?: () => void
}

export function CreateDeploymentDialog({
  projectId,
  trigger,
  onSuccess,
}: CreateDeploymentDialogProps) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [branch, setBranch] = useState("main")
  const [commit, setCommit] = useState("")
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)

    if (!branch.trim()) {
      setError("Git branch is required")
      return
    }

    setLoading(true)
    try {
      const res = await deployProjectCrawlersAction(
        projectId,
        branch.trim(),
        commit.trim() || undefined
      )

      if (!res.success) {
        setError(res.error || "Failed to trigger deployment")
        toast.error(res.error || "Failed to trigger deployment")
      } else {
        toast.success("GitHub deployment triggered successfully")
        setOpen(false)
        setBranch("main")
        setCommit("")
        router.refresh()
        onSuccess?.()
      }
    } catch (err: any) {
      setError(err.message || "An unexpected error occurred")
      toast.error("Failed to trigger deployment")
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
            <Button size="sm" className="gap-1.5 font-medium cursor-pointer">
              <Rocket className="size-3.5" />
              <span>Deploy from GitHub</span>
            </Button>
          )
        }
      />
      <DialogContent className="sm:max-w-md">
        <form onSubmit={handleSubmit}>
          <DialogHeader className="space-y-1 pb-1">
            <div className="flex items-center gap-2">
              <Rocket className="size-4 text-primary shrink-0" />
              <DialogTitle className="text-base font-semibold">Deploy from GitHub</DialogTitle>
            </div>
            <DialogDescription className="text-xs">
              Trigger an automated build and deployment from your connected GitHub repository.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-5 py-4">
            {error && (
              <div className="p-3.5 text-xs rounded-md bg-destructive/10 text-destructive border border-destructive/20 font-medium">
                {error}
              </div>
            )}

            <div className="space-y-2">
              <label htmlFor="git-branch" className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                <GitBranch className="size-3 text-muted-foreground" />
                <span>Git Branch <span className="text-destructive">*</span></span>
              </label>
              <Input
                id="git-branch"
                placeholder="e.g. main, master, production"
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                disabled={loading}
                autoFocus
                className="font-mono text-xs h-9"
              />
              <p className="text-xs text-muted-foreground leading-relaxed">
                Branch to pull code, Dockerfile, and spiders from.
              </p>
            </div>

            <div className="space-y-2">
              <label htmlFor="git-commit" className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                <GitCommit className="size-3 text-muted-foreground" />
                <span>Git Commit Hash</span>
                <span className="text-muted-foreground font-normal">(optional)</span>
              </label>
              <Input
                id="git-commit"
                placeholder="e.g. HEAD, 8f32a1c"
                value={commit}
                onChange={(e) => setCommit(e.target.value)}
                disabled={loading}
                className="font-mono text-xs h-9"
              />
              <p className="text-xs text-muted-foreground leading-relaxed">
                Leave blank to automatically build the latest commit on the branch.
              </p>
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setOpen(false)}
              disabled={loading}
              className="cursor-pointer"
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={loading} className="gap-1.5 font-medium cursor-pointer">
              {loading ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Rocket className="size-3.5" />
              )}
              <span>Trigger Build & Deploy</span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
