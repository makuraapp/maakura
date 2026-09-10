"use client"

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { Rocket, Loader2, GitCommit } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu"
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
  const [isPending, startTransition] = useTransition()
  const [commitsOpen, setCommitsOpen] = useState(false)
  const [commits, setCommits] = useState<RepositoryCommit[] | null>(null)
  const [branch, setBranch] = useState<string>("")
  const [loadingCommits, setLoadingCommits] = useState(false)
  const [commitsError, setCommitsError] = useState<string | null>(null)

  function loadCommits() {
    if (commits || loadingCommits) return
    setLoadingCommits(true)
    setCommitsError(null)
    listCrawlerCommitsAction(crawlerId, projectId)
      .then((res) => {
        if (res.success && res.commits) {
          setCommits(res.commits)
          setBranch(res.branch || "")
        } else {
          setCommitsError(res.error || "Failed to load commits")
        }
      })
      .catch(() => setCommitsError("Failed to load commits"))
      .finally(() => setLoadingCommits(false))
  }

  function handleDeploy(commit?: RepositoryCommit) {
    startTransition(async () => {
      const result = await deployCrawlerAction(
        crawlerId,
        projectId,
        undefined,
        commit?.sha,
        commit?.message
      )
      if (result.success) {
        toast.success(
          commit
            ? `Deploying ${spiderName} ${commit.shortSha}...`
            : `Deploying latest ${spiderName}...`
        )
        router.refresh()
      } else {
        toast.error(result.error || "Failed to trigger deployment")
      }
    })
  }

  return (
    <DropdownMenu
      open={commitsOpen}
      onOpenChange={(open) => {
        setCommitsOpen(open)
        if (open) loadCommits()
      }}
    >
      <DropdownMenuTrigger
        render={
          <Button variant={variant} className="gap-2 cursor-pointer" disabled={isPending}>
            {isPending ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Rocket className="size-4" />
            )}
            <span>{isPending ? "Building..." : `Deploy ${spiderName}`}</span>
          </Button>
        }
      />
      <DropdownMenuContent align="end" className="w-72">
        <DropdownMenuLabel>Deploy Version</DropdownMenuLabel>
        <DropdownMenuItem
          onClick={() => {
            setCommitsOpen(false)
            handleDeploy()
          }}
          className="gap-2"
        >
          <Rocket className="size-3.5 text-primary" />
          <span className="font-semibold">Latest{branch ? ` on ${branch}` : ""}</span>
        </DropdownMenuItem>

        <DropdownMenuSeparator />

        {loadingCommits && (
          <div className="flex items-center gap-2 px-3 py-2.5 text-xs text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" />
            <span>Loading recent commits...</span>
          </div>
        )}

        {commitsError && (
          <div className="px-3 py-2.5 text-xs text-amber-600 dark:text-amber-400">
            {commitsError} — "Latest" will still deploy HEAD.
          </div>
        )}

        {commits && commits.length === 0 && (
          <div className="px-3 py-2.5 text-xs text-muted-foreground">No commits found.</div>
        )}

        {commits &&
          commits.map((c) => (
            <DropdownMenuItem
              key={c.sha}
              onClick={() => {
                setCommitsOpen(false)
                handleDeploy(c)
              }}
              className="gap-2"
            >
              <GitCommit className="size-3.5 text-muted-foreground shrink-0" />
              <span className="truncate min-w-0">
                <span className="font-mono text-xs text-muted-foreground mr-1.5">
                  {c.shortSha}
                </span>
                {c.message}
              </span>
            </DropdownMenuItem>
          ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
