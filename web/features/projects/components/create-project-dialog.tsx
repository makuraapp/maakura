"use client"

import { useState, useEffect, useMemo } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import {
  Plus,
  Loader2,
  FolderPlus,
  FolderGit2,
  Search,
} from "lucide-react"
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
import { Textarea } from "@/components/ui/textarea"
import { Switch } from "@/components/ui/switch"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { createProjectAction } from "../actions/project-actions"
import {
  getConnectedRepositoriesAction,
  discoverCrawlersAction,
} from "@/features/settings/actions/settings-actions"
import type { DiscoveredCrawler } from "@/lib/github/crawler-discovery"

interface CreateProjectDialogProps {
  trigger?: React.ReactNode
  onSuccess?: (projectId: string) => void
}

export function CreateProjectDialog({ trigger, onSuccess }: CreateProjectDialogProps) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)

  // Fields
  const [name, setName] = useState("")
  const [description, setDescription] = useState("")
  const [branch, setBranch] = useState("main")
  const [autoDeploy, setAutoDeploy] = useState(true)

  // GitHub Repositories
  const [repositories, setRepositories] = useState<any[]>([])
  const [selectedRepoId, setSelectedRepoId] = useState<string>("")
  const [loadingRepos, setLoadingRepos] = useState(false)

  // GitHub Crawler Discovery in Dialog
  const [discovering, setDiscovering] = useState(false)
  const [discoveredCrawlers, setDiscoveredCrawlers] = useState<DiscoveredCrawler[]>([])
  const [selectedCrawlerPaths, setSelectedCrawlerPaths] = useState<Set<string>>(new Set())

  const [crawlerSearchQuery, setCrawlerSearchQuery] = useState("")

  const [error, setError] = useState<string | null>(null)

  // Fetch repositories when modal opens
  useEffect(() => {
    if (open) {
      setLoadingRepos(true)
      getConnectedRepositoriesAction()
        .then((res) => {
          const repos = res.repositories || []
          if (res.success && repos.length > 0) {
            setRepositories(repos)
            setSelectedRepoId(repos[0].id)
            setBranch(repos[0].defaultBranch || "main")
          }
        })
        .finally(() => setLoadingRepos(false))
    }
  }, [open])

  // Discover crawlers when repository changes
  useEffect(() => {
    if (selectedRepoId) {
      setDiscovering(true)
      discoverCrawlersAction(selectedRepoId, branch)
        .then((res) => {
          if (res.success && res.crawlers) {
            const crawlersArray = Array.isArray(res.crawlers) ? res.crawlers : res.crawlers.crawlers || []
            setDiscoveredCrawlers(crawlersArray)
            setSelectedCrawlerPaths(new Set())
          }
        })
        .finally(() => setDiscovering(false))
    } else {
      setDiscoveredCrawlers([])
      setSelectedCrawlerPaths(new Set())
    }
  }, [selectedRepoId, branch])

  const getCrawlerKey = (c: DiscoveredCrawler) => `${c.path}::${c.spiderName}`

  const toggleCrawler = (key: string) => {
    const next = new Set(selectedCrawlerPaths)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    setSelectedCrawlerPaths(next)
  }

  const filteredCrawlers = useMemo(() => {
    if (!crawlerSearchQuery.trim()) return discoveredCrawlers
    const q = crawlerSearchQuery.toLowerCase()
    return discoveredCrawlers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.spiderName.toLowerCase().includes(q) ||
        c.path.toLowerCase().includes(q)
    )
  }, [discoveredCrawlers, crawlerSearchQuery])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)

    if (!name.trim()) {
      setError("Project name is required")
      return
    }

    setLoading(true)
    try {
      const selectedCrawlers = discoveredCrawlers
        .filter((c) => selectedCrawlerPaths.has(getCrawlerKey(c)))
        .map((c) => ({
          name: c.name,
          spiderName: c.spiderName,
          path: c.path,
        }))

      const res = await createProjectAction({
        name: name.trim(),
        description: description.trim() || undefined,
        provider: "github",
        githubRepositoryId: selectedRepoId || undefined,
        branch: branch.trim() || "main",
        autoDeploy,
        selectedCrawlers,
      })

      if (!res.success) {
        setError(res.error || "Failed to create project")
        toast.error(res.error || "Failed to create project")
      } else {
        toast.success(`Project "${res.data?.name}" created!`)
        setOpen(false)
        setName("")
        setDescription("")
        if (onSuccess && res.data?.id) {
          onSuccess(res.data.id)
        } else if (res.data?.id) {
          router.push(`/projects/${res.data.id}`)
        }
      }
    } catch (err: any) {
      setError(err.message || "An unexpected error occurred")
      toast.error("Failed to create project")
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
              <Plus className="size-3.5" />
              <span>New Project</span>
            </Button>
          )
        }
      />
      <DialogContent className="sm:max-w-lg max-h-[85vh] overflow-y-auto">
        <form onSubmit={handleSubmit}>
          <DialogHeader className="space-y-1 pb-1">
            <div className="flex items-center gap-2">
              <FolderPlus className="size-4 text-primary shrink-0" />
              <DialogTitle className="text-base font-semibold">Create Project</DialogTitle>
            </div>
            <DialogDescription className="text-xs">
              Create a crawling project connected to your monorepo repository.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-5 py-4">
            {error && (
              <div className="p-3.5 text-xs rounded-md bg-destructive/10 text-destructive border border-destructive/20 font-medium">
                {error}
              </div>
            )}

            {/* Project Name */}
            <div className="space-y-2">
              <label htmlFor="project-name" className="text-xs font-semibold text-foreground block">
                Project Name <span className="text-destructive">*</span>
              </label>
              <Input
                id="project-name"
                placeholder="e.g. News Scraper"
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={loading}
                className="h-9"
                autoFocus
              />
            </div>

            {/* Project Description */}
            <div className="space-y-2">
              <label htmlFor="project-desc" className="text-xs font-semibold text-foreground block">
                Description (Optional)
              </label>
              <Textarea
                id="project-desc"
                placeholder="Brief description of crawlers and data collected..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                disabled={loading}
                rows={2}
              />
            </div>

            {/* GITHUB MONOREPO FIELDS */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-foreground">
                  Monorepo Repository
                </label>
                <span className="text-xs text-muted-foreground">
                  {repositories.length} connected
                </span>
              </div>
              {loadingRepos ? (
                <div className="flex items-center gap-2 p-3 rounded-md border border-border text-xs text-muted-foreground">
                  <Loader2 className="size-3.5 animate-spin" />
                  <span>Loading repositories...</span>
                </div>
              ) : repositories.length > 0 ? (
                <Select
                  value={selectedRepoId}
                  onValueChange={(val: any) => setSelectedRepoId(val || "")}
                >
                  <SelectTrigger className="font-mono text-xs h-9">
                    <SelectValue placeholder="-- Select Repository --" />
                  </SelectTrigger>
                  <SelectContent className="font-mono text-xs">
                    {repositories.map((r) => (
                      <SelectItem key={r.id} value={r.id}>
                        {r.fullName} ({r.defaultBranch})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <div className="p-3.5 rounded-lg border border-border bg-muted/20 text-xs space-y-1.5 text-muted-foreground">
                  <span>No GitHub App repositories connected yet.</span>
                  <div>
                    <a
                      href="/integrations/github"
                      className="text-primary font-semibold hover:underline"
                    >
                      Configure GitHub App in Integrations →
                    </a>
                  </div>
                </div>
              )}
            </div>

            {/* Branch & Auto Deploy Switch */}
            {selectedRepoId && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                <div className="space-y-2">
                  <label className="text-xs font-semibold text-foreground block">Branch</label>
                  <Input
                    value={branch}
                    onChange={(e) => setBranch(e.target.value)}
                    placeholder="main"
                    className="font-mono text-xs h-9"
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-semibold text-foreground block">Auto-Deploy</label>
                  <div className="flex items-center justify-between h-9 px-3 rounded-md border border-border bg-muted/20">
                    <span className="text-xs text-muted-foreground">Deploy on push</span>
                    <Switch
                      checked={autoDeploy}
                      onCheckedChange={setAutoDeploy}
                      aria-label="Auto Deploy on push"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Discovered Crawlers */}
            {selectedRepoId && (
              <div className="space-y-2 pt-2 border-t border-border">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-foreground">
                    Discovered Crawlers in Monorepo
                  </label>
                  <span className="text-xs text-muted-foreground">
                    {discoveredCrawlers.length} found
                  </span>
                </div>

                {discovering ? (
                  <div className="flex items-center gap-2 p-4 rounded-md border border-border bg-muted/20 text-xs text-muted-foreground">
                    <Loader2 className="size-3.5 animate-spin text-primary" />
                    <span>Scanning scrapy.cfg and spider files...</span>
                  </div>
                ) : discoveredCrawlers.length === 0 ? (
                  <div className="p-3 rounded-md border border-border bg-muted/20 text-xs text-muted-foreground">
                    No scrapy.cfg / spiders found in this branch. You can discover them later.
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <div className="relative">
                      <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
                      <Input
                        placeholder="Search crawlers..."
                        value={crawlerSearchQuery}
                        onChange={(e) => setCrawlerSearchQuery(e.target.value)}
                        className="h-8 pl-8 text-xs"
                      />
                    </div>
                    <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
                    {filteredCrawlers.map((c) => {
                      const cKey = getCrawlerKey(c)
                      const isSelected = selectedCrawlerPaths.has(cKey)
                      return (
                        <div
                          key={cKey}
                          onClick={() => toggleCrawler(cKey)}
                          className={`flex items-center justify-between p-2.5 rounded-md border text-xs cursor-pointer transition-colors ${
                            isSelected
                              ? "bg-primary/10 border-primary/40"
                              : "bg-card border-border hover:bg-muted/30"
                          }`}
                        >
                          <div className="flex items-center gap-2.5">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => { }}
                              className="size-3.5 rounded border-border text-primary cursor-pointer"
                            />
                            <div className="flex flex-col">
                              <div className="flex items-center gap-1.5">
                                <span className="font-bold text-foreground">{c.name}</span>
                                <span className="font-mono text-xs text-muted-foreground">
                                  ({c.spiderName})
                                </span>
                              </div>
                              <span className="font-mono text-xs text-muted-foreground truncate">
                                {c.path}
                              </span>
                            </div>
                          </div>

                          {c.assignedProjectId && c.assignedProjectName && (
                            <Link
                              href={`/projects/${c.assignedProjectId}`}
                              onClick={(e) => e.stopPropagation()}
                              className="text-xs text-muted-foreground hover:text-foreground underline underline-offset-2 transition-colors shrink-0"
                            >
                              Already used
                            </Link>
                          )}
                        </div>
                      )
                    })}
                    </div>
                  </div>
                )}
              </div>
            )}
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
              {loading && <Loader2 className="size-3.5 animate-spin" />}
              <span>Create Project</span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
