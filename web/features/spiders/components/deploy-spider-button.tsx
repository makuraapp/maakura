"use client"

import { useState, useTransition, useEffect } from "react"
import { useRouter } from "next/navigation"
import { Rocket, Loader2, GitBranch, GitCommit } from "lucide-react"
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
import {
  deployCrawlerAction,
  listCrawlerCommitsAction,
  type RepositoryCommit,
} from "@/features/crawlers/actions/crawler-actions"

interface DeploySpiderButtonProps {
  crawlerId: string
  projectId: string
  spiderName: string
  variant?: "default" | "outline"
}

export function DeploySpiderButton({
  crawlerId,
  projectId,
  spiderName,
  variant = "default",
}: DeploySpiderButtonProps) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [isPending, startTransition] = useTransition()

  const [branch, setBranch] = useState("main")
  const [selectedSha, setSelectedSha] = useState<string>("latest")
  const [customCommit, setCustomCommit] = useState("")

  const [commits, setCommits] = useState<RepositoryCommit[] | null>(null)
  const [loadingCommits, setLoadingCommits] = useState(false)
  const [commitsError, setCommitsError] = useState<string | null>(null)

  // Load commits when dialog opens
  useEffect(() => {
    if (!open) return
    if (commits) return

    setLoadingCommits(true)
    setCommitsError(null)

    listCrawlerCommitsAction(crawlerId, projectId)
      .then((res) => {
        if (res.success && res.commits) {
          setCommits(res.commits)
          if (res.branch) setBranch(res.branch)
        } else {
          setCommitsError(res.error || "No GitHub commits available")
        }
      })
      .catch(() => setCommitsError("Failed to load commits"))
      .finally(() => setLoadingCommits(false))
  }, [open, crawlerId, projectId, commits])

  const selectedCommitObj = (commits || []).find((c) => c.sha === selectedSha)

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()

    startTransition(async () => {
      const commitSha =
        selectedSha === "latest"
          ? customCommit.trim() || undefined
          : selectedSha

      const commitMessage = selectedCommitObj?.message || undefined

      const result = await deployCrawlerAction(
        crawlerId,
        projectId,
        branch.trim() || undefined,
        commitSha,
        commitMessage
      )

      if (result.success) {
        toast.success(
          selectedCommitObj
            ? `Deploying ${spiderName} (${selectedCommitObj.shortSha})...`
            : `Deploying latest ${spiderName}...`
        )
        setOpen(false)
        router.refresh()
      } else {
        toast.error(result.error || "Failed to trigger deployment")
      }
    })
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button variant={variant} className="gap-2 cursor-pointer" disabled={isPending}>
            <Rocket className="size-3.5" />
            <span>Deploy</span>
          </Button>
        }
      />

      <DialogContent className="sm:max-w-lg">
        <form onSubmit={handleSubmit}>
          <DialogHeader className="space-y-1 pb-1">
            <div className="flex items-center gap-2">
              <Rocket className="size-4 text-primary shrink-0" />
              <DialogTitle className="text-base font-semibold">Deploy {spiderName}</DialogTitle>
            </div>
            <DialogDescription className="text-xs">
              Trigger an automated container build and deployment from a Git branch and commit.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-3">
            {/* Git Branch */}
            <div className="space-y-1.5">
              <label htmlFor="deploy-branch" className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                <GitBranch className="size-3.5 text-muted-foreground" />
                <span>Git Branch</span>
              </label>
              <Input
                id="deploy-branch"
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                placeholder="main"
                className="font-mono text-xs h-9"
                required
              />
            </div>

            {/* Commit Version Select */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                <GitCommit className="size-3.5 text-muted-foreground" />
                <span>Commit Version</span>
              </label>

              {loadingCommits ? (
                <div className="h-9 flex items-center px-3 rounded-md border border-input bg-muted/20 text-xs text-muted-foreground gap-2">
                  <Loader2 className="size-3.5 animate-spin text-primary" />
                  <span>Loading recent commits...</span>
                </div>
              ) : commits && commits.length > 0 ? (
                <Select
                  value={selectedSha}
                  onValueChange={(val: any) => setSelectedSha(val || "latest")}
                >
                  <SelectTrigger className="text-xs h-9 font-sans w-full">
                    <SelectValue placeholder="Select commit to deploy..." />
                  </SelectTrigger>
                  <SelectContent className="max-h-64">
                    <SelectItem
                      value="latest"
                      label={`Latest (HEAD on ${branch || "main"})`}
                    >
                      <div className="flex items-center gap-2 font-medium min-w-0">
                        <Rocket className="size-3 text-primary shrink-0" />
                        <span className="truncate">Latest Commit (HEAD on {branch || "main"})</span>
                      </div>
                    </SelectItem>
                    {commits.map((c) => {
                      const cleanMsg = c.message ? c.message.replace(/\s+/g, ' ').trim() : ''
                      const triggerLabel = `${c.shortSha} — ${cleanMsg.length > 50 ? `${cleanMsg.slice(0, 47)}...` : cleanMsg}`
                      return (
                        <SelectItem
                          key={c.sha}
                          value={c.sha}
                          label={triggerLabel}
                        >
                          <div className="flex flex-col gap-0.5 text-xs py-0.5 w-full min-w-0">
                            <div className="flex items-center gap-2 w-full min-w-0">
                              <span className="font-mono font-semibold text-primary shrink-0 bg-primary/10 px-1.5 py-0.5 rounded text-[11px]">
                                {c.shortSha}
                              </span>
                              <span className="truncate text-foreground font-medium min-w-0 flex-1">
                                {cleanMsg}
                              </span>
                            </div>
                            {(c.author || c.date) && (
                              <div className="text-[10px] text-muted-foreground flex items-center gap-1.5 pl-0.5 truncate min-w-0">
                                {c.author && <span className="truncate max-w-[140px]">{c.author}</span>}
                                {c.author && c.date && <span>•</span>}
                                {c.date && <span>{new Date(c.date).toLocaleDateString()}</span>}
                              </div>
                            )}
                          </div>
                        </SelectItem>
                      )
                    })}
                  </SelectContent>
                </Select>
              ) : (
                <Input
                  value={customCommit}
                  onChange={(e) => setCustomCommit(e.target.value)}
                  placeholder="Leave blank for HEAD, or enter commit SHA"
                  className="font-mono text-xs h-9"
                />
              )}

              {commitsError && (
                <p className="text-[11px] text-muted-foreground">
                  {commitsError} — leave blank to build HEAD or enter a specific commit SHA.
                </p>
              )}
            </div>
          </div>

          <DialogFooter className="pt-2 flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setOpen(false)}
              disabled={isPending}
              className="cursor-pointer"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={isPending}
              className="gap-1.5 font-semibold cursor-pointer"
            >
              {isPending ? (
                <>
                  <Loader2 className="size-3.5 animate-spin" />
                  <span>Deploying...</span>
                </>
              ) : (
                <>
                  <Rocket className="size-3.5" />
                  <span>Trigger Deploy</span>
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
