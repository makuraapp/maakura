"use client"

import { useState, useMemo } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import {
  FolderGit2,
  Bug,
  Loader2,
  RefreshCw,
  Plus,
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
} from "@/components/ui/dialog"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  discoverCrawlersAction,
  getConnectedRepositoriesAction,
} from "@/features/settings/actions/settings-actions"
import { addCrawlersToProjectAction } from "@/features/crawlers/actions/crawler-actions"
import type { DiscoveredCrawler } from "@/lib/github/crawler-discovery"

interface CreateSpiderDialogProps {
  projectId: string
  githubRepositoryId?: string | null
  branch?: string
  triggerVariant?: "default" | "outline" | "ghost" | "destructive"
}

export function CreateSpiderDialog({
  projectId,
  githubRepositoryId: initialGithubRepositoryId,
  branch = "main",
  triggerVariant = "default",
}: CreateSpiderDialogProps) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [discovering, setDiscovering] = useState(false)
  const [discoveredList, setDiscoveredList] = useState<DiscoveredCrawler[]>([])
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set())
  const [savingSelection, setSavingSelection] = useState(false)

  const [activeRepoId, setActiveRepoId] = useState<string>(initialGithubRepositoryId || "")
  const [repositories, setRepositories] = useState<any[]>([])
  const [loadingRepos, setLoadingRepos] = useState(false)
  const [searchQuery, setSearchQuery] = useState("")

  const getCrawlerKey = (c: DiscoveredCrawler) => `${c.path}::${c.spiderName}`

  const loadCrawlersForRepo = async (repoId: string) => {
    setDiscovering(true)
    try {
      const res = await discoverCrawlersAction(repoId, branch)
      if (res.success && res.crawlers) {
        const crawlersArray = Array.isArray(res.crawlers) ? res.crawlers : res.crawlers.crawlers || []
        setDiscoveredList(crawlersArray)
        // Pre-select unassigned crawlers
        const unassigned = new Set<string>()
        for (const c of crawlersArray) {
          if (!c.assignedProjectId) {
            unassigned.add(getCrawlerKey(c))
          }
        }
        setSelectedPaths(unassigned)
      } else {
        toast.error(res.error || "Failed to inspect repository")
        setDiscoveredList([])
      }
    } catch {
      toast.error("Failed to inspect repository")
      setDiscoveredList([])
    } finally {
      setDiscovering(false)
    }
  }

  const handleOpenDiscovery = async () => {
    setOpen(true)
    setSelectedPaths(new Set())

    if (activeRepoId) {
      loadCrawlersForRepo(activeRepoId)
      return
    }

    setLoadingRepos(true)
    try {
      const res = await getConnectedRepositoriesAction()
      if (res.success && res.repositories && res.repositories.length > 0) {
        setRepositories(res.repositories)
        setActiveRepoId(res.repositories[0].id)
        loadCrawlersForRepo(res.repositories[0].id)
      } else {
        setRepositories([])
      }
    } catch {
      toast.error("Failed to load repositories")
    } finally {
      setLoadingRepos(false)
    }
  }

  const toggleSelectAll = () => {
    const available = discoveredList.filter((c) => !c.assignedProjectId || c.assignedProjectId === projectId)
    if (selectedPaths.size === available.length) {
      setSelectedPaths(new Set())
    } else {
      setSelectedPaths(new Set(available.map((c) => getCrawlerKey(c))))
    }
  }

  const toggleSelectOne = (key: string) => {
    const next = new Set(selectedPaths)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    setSelectedPaths(next)
  }

  const filteredDiscoveredList = useMemo(() => {
    if (!searchQuery.trim()) return discoveredList
    const q = searchQuery.toLowerCase()
    return discoveredList.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.spiderName.toLowerCase().includes(q) ||
        c.path.toLowerCase().includes(q)
    )
  }, [discoveredList, searchQuery])

  const handleSaveDiscoveredCrawlers = async () => {
    if (selectedPaths.size === 0) return
    const selected = discoveredList.filter((c) => selectedPaths.has(getCrawlerKey(c)))
    setSavingSelection(true)
    try {
      const res = await addCrawlersToProjectAction(
        projectId,
        selected.map((c) => ({
          name: c.name,
          spiderName: c.spiderName,
          path: c.path,
        })),
        activeRepoId || undefined
      )

      if (res.success) {
        toast.success(`Added ${selected.length} spider(s) to project`)
        setOpen(false)
        router.refresh()
      } else {
        toast.error(res.error || "Failed to add spiders")
      }
    } catch {
      toast.error("Failed to add spiders")
    } finally {
      setSavingSelection(false)
    }
  }

  return (
    <>
      <Button
        size="sm"
        variant={triggerVariant}
        onClick={handleOpenDiscovery}
        className="gap-1.5 font-medium cursor-pointer rounded-sm"
      >
        <Plus className="size-4" />
        <span>Add Spiders from GitHub</span>
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col p-0 gap-0 rounded-sm">
          <DialogHeader className="p-5 border-b border-border bg-card space-y-1">
            <div className="flex items-center gap-2.5">
              <FolderGit2 className="size-4.5 shrink-0" />
              <DialogTitle className="text-base font-bold text-foreground">
                Add Spiders from Monorepo
              </DialogTitle>
            </div>
            <DialogDescription className="text-xs">
              Detects Scrapy spiders declared in <code>settings.py</code> (SPIDER_MODULES) and repository files.
            </DialogDescription>
          </DialogHeader>

          <div className="p-5 space-y-4 overflow-y-auto flex-1">
            {/* Repository Selector if multiple available */}
            {repositories.length > 1 && (
              <div className="space-y-1.5 pb-3 border-b border-border">
                <label className="text-xs font-semibold text-foreground">
                  Select Monorepo / Repository:
                </label>
                <Select
                  value={activeRepoId}
                  onValueChange={(val: any) => {
                    if (val) {
                      setActiveRepoId(val)
                      loadCrawlersForRepo(val)
                    }
                  }}
                >
                  <SelectTrigger className="w-full h-8 text-xs font-mono">
                    <SelectValue placeholder="Select repository" />
                  </SelectTrigger>
                  <SelectContent>
                    {repositories.map((r) => (
                      <SelectItem key={r.id} value={r.id} className="font-mono text-xs">
                        {r.fullName || r.full_name || r.name} ({r.defaultBranch || r.default_branch || "main"})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {/* Loading state */}
            {(discovering || loadingRepos) && (
              <div className="py-12 flex flex-col items-center justify-center gap-3 text-muted-foreground text-xs font-mono">
                <Loader2 className="size-6 animate-spin text-primary" />
                <span>Inspecting settings.py & parsing spider modules...</span>
              </div>
            )}

            {/* Empty state when no spiders found */}
            {!discovering && !loadingRepos && discoveredList.length === 0 && (
              <div className="py-10 text-center space-y-3">
                <Bug className="size-8 text-muted-foreground/50 mx-auto" />
                <div>
                  <p className="text-sm font-semibold text-foreground">No Spiders Detected</p>
                  <p className="text-xs text-muted-foreground max-w-sm mx-auto mt-1">
                    No Scrapy spiders or SPIDER_MODULES were detected in branch &quot;{branch}&quot;.
                  </p>
                </div>
                {activeRepoId && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => loadCrawlersForRepo(activeRepoId)}
                    className="gap-1.5 text-xs rounded-sm"
                  >
                    <RefreshCw className="size-3.5" />
                    <span>Retry Discovery</span>
                  </Button>
                )}
              </div>
            )}

            {/* List of Discovered Spiders */}
            {!discovering && !loadingRepos && discoveredList.length > 0 && (
                <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-foreground">
                    Detected Spiders ({discoveredList.length})
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={toggleSelectAll}
                    className="text-xs font-medium cursor-pointer"
                  >
                    {selectedPaths.size === discoveredList.filter((c) => !c.assignedProjectId || c.assignedProjectId === projectId).length
                      ? "Deselect All"
                      : "Select All Available"}
                  </Button>
                </div>

                <div className="relative">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
                  <Input
                    placeholder="Search spiders..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="h-8 pl-8 text-xs"
                  />
                </div>

                <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
                  {filteredDiscoveredList.map((c) => {
                    const cKey = getCrawlerKey(c)
                    const isAssignedOther = c.assignedProjectId && c.assignedProjectId !== projectId
                    const isSelected = selectedPaths.has(cKey)

                    return (
                      <div
                        key={cKey}
                        onClick={() => !isAssignedOther && toggleSelectOne(cKey)}
                        className={`p-3 rounded-sm border transition-all text-xs flex items-start gap-3 select-none ${isAssignedOther
                          ? "bg-muted/40 border-border/40 opacity-60 cursor-not-allowed"
                          : isSelected
                            ? "bg-primary/5 border-primary/40 cursor-pointer shadow-xs"
                            : "bg-card border-border hover:border-border cursor-pointer"
                          }`}
                      >
                        <input
                          type="checkbox"
                          checked={isSelected}
                          disabled={Boolean(isAssignedOther)}
                          onChange={() => { }}
                          className="mt-0.5 rounded-sm border-border text-primary focus:ring-primary size-4 shrink-0"
                        />

                        <div className="flex-1 min-w-0 space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-foreground truncate">{c.name}</span>
                            <span className="font-mono text-xs text-muted-foreground">({c.spiderName})</span>
                            {c.assignedProjectId === projectId && (
                              <Badge variant="success">
                                Added
                              </Badge>
                            )}
                            {isAssignedOther && (
                              <Link
                                href={`/projects/${c.assignedProjectId}`}
                                onClick={(e) => e.stopPropagation()}
                                className="text-xs text-muted-foreground hover:text-foreground underline underline-offset-2 transition-colors"
                              >
                                Already used
                              </Link>
                            )}
                          </div>

                          <div className="text-xs font-mono text-muted-foreground truncate">
                            {c.path}
                          </div>

                          {c.description && (
                            <p className="text-xs text-muted-foreground line-clamp-1 italic">
                              {c.description}
                            </p>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}
          </div>

          <DialogFooter className="p-4 bg-card flex items-center justify-end gap-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setOpen(false)}
              className="cursor-pointer"
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handleSaveDiscoveredCrawlers}
              disabled={selectedPaths.size === 0 || savingSelection}
              className="gap-1.5 font-medium cursor-pointer"
            >
              {savingSelection ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Plus className="size-3.5" />
              )}
              <span>Add Selected ({selectedPaths.size})</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
