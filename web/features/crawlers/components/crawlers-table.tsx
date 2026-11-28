"use client"

import { useState, useEffect } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import {
  Bug,
  Plus,
  Play,
  Rocket,
  Layers,
  GitCommit,
  GitBranch,
  Trash2,
  Power,
  PowerOff,
  RefreshCw,
  Loader2,
  CheckCircle2,
  Clock,
  Calendar,
  AlertTriangle,
  FolderGit2,
  ExternalLink,
  MoreVertical,
  Edit2,
  Sparkles,
  Cloud,
} from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { CopyButton } from "@/components/shared/copy-button"
import { EmptyState } from "@/components/shared/empty-state"
import { RelativeTime } from "@/components/shared/relative-time"
import { formatDate, formatRelativeTime, truncateId } from "@/lib/utils"
import { cn } from "@/lib/utils"
import { tableShell } from "@/lib/ui-classes"
import { getStatusPillStyle } from "@/lib/status-styles"
import {
  addCrawlersToProjectAction,
  toggleCrawlerEnabledAction,
  deleteCrawlerAction,
  deployCrawlerAction,
  deployProjectCrawlersAction,
} from "../actions/crawler-actions"
import {
  toggleScheduleAction,
  deleteScheduleAction,
  runScheduleNowAction,
} from "@/features/schedules/actions/schedule-actions"
import {
  discoverCrawlersAction,
  getConnectedRepositoriesAction,
} from "@/features/settings/actions/settings-actions"
import { ScheduleDialog } from "@/features/schedules/components/schedule-dialog"
import { ZytePeriodicJobDialog } from "@/features/schedules/components/zyte-periodic-job-dialog"
import { ConfirmDialog } from "@/components/shared/confirm-dialog"
import type { Crawler } from "../types"
import type { CrawlSchedule } from "@/features/schedules/types"
import type { DiscoveredCrawler } from "@/lib/github/crawler-discovery"

interface CrawlersTableProps {
  crawlers: Crawler[]
  projectId: string
  provider?: string
  zyteProjectId?: string | null
  schedules?: CrawlSchedule[]
  githubRepositoryId?: string | null
  branch?: string
  onRunSpider?: (spiderName: string, deploymentId?: string) => void
}

export function CrawlersTable({
  crawlers,
  projectId,
  provider,
  zyteProjectId,
  schedules = [],
  githubRepositoryId: initialGithubRepositoryId,
  branch = "main",
  onRunSpider,
}: CrawlersTableProps) {
  const router = useRouter()

  const [syncingZyte, setSyncingZyte] = useState(false)

  const handleSyncZyteSpiders = async () => {
    setSyncingZyte(true)
    try {
      const res = await fetch(`/api/projects/${projectId}/zyte/sync`, {
        method: "POST",
      })
      const data = await res.json()
      if (data.success) {
        toast.success(`Successfully synced ${data.count} spiders from Zyte Scrapy Cloud!`)
        router.refresh()
      } else {
        toast.error(data.error || "Failed to sync Zyte spiders")
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to sync Zyte spiders")
    } finally {
      setSyncingZyte(false)
    }
  }

  // Discovery Dialog State
  const [discoverOpen, setDiscoverOpen] = useState(false)
  const [discovering, setDiscovering] = useState(false)
  const [discoveredList, setDiscoveredList] = useState<DiscoveredCrawler[]>([])
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set())
  const [savingSelection, setSavingSelection] = useState(false)

  // Repository selection inside modal if project doesn't have one attached yet
  const [activeRepoId, setActiveRepoId] = useState<string>(initialGithubRepositoryId || "")
  const [repositories, setRepositories] = useState<any[]>([])
  const [loadingRepos, setLoadingRepos] = useState(false)

  // Action State
  const [deployingId, setDeployingId] = useState<string | null>(null)
  const [deployingProject, setDeployingProject] = useState(false)
  const [togglingId, setTogglingId] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [runningScheduleId, setRunningScheduleId] = useState<string | null>(null)

  // Confirmation Dialog States
  const [deployAllConfirmOpen, setDeployAllConfirmOpen] = useState(false)
  const [crawlerToDelete, setCrawlerToDelete] = useState<Crawler | null>(null)
  const [scheduleToDelete, setScheduleToDelete] = useState<CrawlSchedule | null>(null)

  // Scheduling State
  const [scheduleDialogOpen, setScheduleDialogOpen] = useState(false)
  const [zyteScheduleDialogOpen, setZyteScheduleDialogOpen] = useState(false)
  const [selectedSpiderForSchedule, setSelectedSpiderForSchedule] = useState<string | undefined>()
  const [selectedScheduleToEdit, setSelectedScheduleToEdit] = useState<CrawlSchedule | null>(null)

  const scheduleMap = new Map<string, CrawlSchedule>()
  for (const s of schedules) {
    scheduleMap.set(s.spiderName, s)
  }

  const handleOpenDiscovery = async () => {
    setDiscoverOpen(true)
    setSelectedPaths(new Set())

    // If project already has a repo attached, discover directly
    if (activeRepoId) {
      loadCrawlersForRepo(activeRepoId)
      return
    }

    // Otherwise load available repositories so user can pick one right in the modal
    setLoadingRepos(true)
    try {
      const res = await getConnectedRepositoriesAction()
      const repos = res.repositories || []
      if (res.success && repos.length > 0) {
        setRepositories(repos)
        const firstId = repos[0].id
        setActiveRepoId(firstId)
        loadCrawlersForRepo(firstId)
      } else {
        setRepositories([])
      }
    } catch {
      toast.error("Failed to load repositories")
    } finally {
      setLoadingRepos(false)
    }
  }

  const loadCrawlersForRepo = async (repoId: string) => {
    setDiscovering(true)
    try {
      const res = await discoverCrawlersAction(repoId, branch)
      if (res.success && res.crawlers) {
        const crawlersArray = Array.isArray(res.crawlers) ? res.crawlers : res.crawlers.crawlers || []
        setDiscoveredList(crawlersArray)
      } else {
        toast.error(res.error || "Failed to inspect repository")
      }
    } catch {
      toast.error("Failed to inspect repository")
    } finally {
      setDiscovering(false)
    }
  }

  const getCrawlerKey = (item: DiscoveredCrawler) => `${item.path}::${item.spiderName}`

  const handleToggleSelect = (key: string) => {
    const next = new Set(selectedPaths)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    setSelectedPaths(next)
  }

  const handleSaveDiscoveredCrawlers = async () => {
    if (selectedPaths.size === 0) return
    setSavingSelection(true)
    try {
      const selected = discoveredList.filter((c) => selectedPaths.has(getCrawlerKey(c)))
      const res = await addCrawlersToProjectAction(projectId, selected, activeRepoId)
      if (res.success) {
        toast.success(`Added ${selected.length} crawlers to project!`)
        setDiscoverOpen(false)
        router.refresh()
      } else {
        toast.error(res.error || "Failed to add crawlers")
      }
    } catch {
      toast.error("Failed to add crawlers")
    } finally {
      setSavingSelection(false)
    }
  }

  const handleDeployCrawler = async (crawler: Crawler) => {
    setDeployingId(crawler.id)
    try {
      const res = await deployCrawlerAction(crawler.id, projectId, branch)
      if (res.success) {
        toast.success(`Build queued for "${crawler.name}"! Docker image compiling...`)
        router.refresh()
      } else {
        toast.error(res.error || "Failed to trigger build")
      }
    } catch {
      toast.error("Failed to trigger build")
    } finally {
      setDeployingId(null)
    }
  }

  const handleConfirmDeployAll = async () => {
    setDeployingProject(true)
    try {
      const res = await deployProjectCrawlersAction(projectId, branch)
      if (res.success) {
        toast.success(`Builds triggered for all crawlers!`)
        router.refresh()
      } else {
        toast.error(res.error || "Failed to trigger project deployment")
      }
    } catch {
      toast.error("Failed to trigger project deployment")
    } finally {
      setDeployingProject(false)
      setDeployAllConfirmOpen(false)
    }
  }

  const handleToggleStatus = async (crawler: Crawler) => {
    setTogglingId(crawler.id)
    try {
      const res = await toggleCrawlerEnabledAction(crawler.id, !crawler.enabled, projectId)
      if (res.success) {
        toast.success(`Crawler ${!crawler.enabled ? "enabled" : "disabled"}`)
        router.refresh()
      } else {
        toast.error(res.error || "Failed to update crawler")
      }
    } catch {
      toast.error("Failed to update crawler")
    } finally {
      setTogglingId(null)
    }
  }

  const handleConfirmDeleteCrawler = async () => {
    if (!crawlerToDelete) return
    const id = crawlerToDelete.id
    setDeletingId(id)
    try {
      const res = await deleteCrawlerAction(id, projectId)
      if (res.success) {
        toast.success("Crawler removed from project")
        router.refresh()
      } else {
        toast.error(res.error || "Failed to delete crawler")
      }
    } catch {
      toast.error("Failed to delete crawler")
    } finally {
      setDeletingId(null)
      setCrawlerToDelete(null)
    }
  }

  // Schedule Actions
  const handleOpenScheduleCreate = (spider: string) => {
    setSelectedSpiderForSchedule(spider)
    setSelectedScheduleToEdit(null)
    setScheduleDialogOpen(true)
  }

  const handleOpenScheduleEdit = (schedule: CrawlSchedule) => {
    setSelectedSpiderForSchedule(schedule.spiderName)
    setSelectedScheduleToEdit(schedule)
    setScheduleDialogOpen(true)
  }

  const handleToggleSchedule = async (schedule: CrawlSchedule) => {
    try {
      const res = await toggleScheduleAction(schedule.id, !schedule.enabled, projectId)
      if (res.success) {
        toast.success(`Schedule ${!schedule.enabled ? "enabled" : "disabled"}`)
        router.refresh()
      } else {
        toast.error(res.error || "Failed to update schedule")
      }
    } catch (err: any) {
      toast.error(err.message)
    }
  }

  const handleConfirmDeleteSchedule = async () => {
    if (!scheduleToDelete) return
    const id = scheduleToDelete.id
    try {
      const res = await deleteScheduleAction(id, projectId)
      if (res.success) {
        toast.success("Schedule deleted")
        router.refresh()
      } else {
        toast.error(res.error || "Failed to delete schedule")
      }
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setScheduleToDelete(null)
    }
  }

  const handleRunScheduleNow = async (schedule: CrawlSchedule) => {
    setRunningScheduleId(schedule.id)
    try {
      const res = await runScheduleNowAction(schedule.id, projectId)
      if (res.success) {
        toast.success(`Spider "${schedule.spiderName}" crawl queued immediately!`)
        router.refresh()
      } else {
        toast.error((res as any).error || "Failed to trigger spider run")
      }
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setRunningScheduleId(null)
    }
  }

  return (
    <div className="space-y-4 w-full">
      {/* Header Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-foreground">Project Crawlers</h3>
          <p className="text-xs text-muted-foreground">
            Spiders assigned to this project from the connected GitHub monorepo.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {provider === "zyte" && (
            <Button
              variant="outline"
              size="sm"
              onClick={handleSyncZyteSpiders}
              disabled={syncingZyte}
              className="gap-1.5 font-medium cursor-pointer border-emerald-500/30 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10"
            >
              {syncingZyte ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Cloud className="size-3.5" />
              )}
              <span>Sync with Zyte</span>
            </Button>
          )}

          {provider !== "zyte" && crawlers.length > 0 && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setDeployAllConfirmOpen(true)}
              disabled={deployingProject}
              className="gap-1.5 font-medium cursor-pointer"
            >
              {deployingProject ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Rocket className="size-3.5 text-primary" />
              )}
              <span>Deploy All Crawlers</span>
            </Button>
          )}

          {provider !== "zyte" && (
            <Button
              size="sm"
              onClick={handleOpenDiscovery}
              className="gap-1.5 font-medium cursor-pointer"
            >
              <Plus className="size-3.5" />
              <span>Discover & Add Crawlers</span>
            </Button>
          )}
        </div>
      </div>

      {/* Crawlers Table */}
      {crawlers.length === 0 ? (
        <EmptyState
          icon={Bug}
          title="No crawlers assigned"
          description="Click 'Discover & Add Crawlers' to inspect the connected GitHub monorepo and assign spiders."
        />
      ) : (
        <div className={`${tableShell} w-full`}>
          <div className="overflow-x-auto w-full">
            <table className="w-full text-sm text-left">
              <thead className="bg-muted/40 text-muted-foreground font-semibold border-b border-border">
                <tr>
                  <th className="px-5 py-3.5 whitespace-nowrap">Crawler Name</th>
                  <th className="px-5 py-3.5 whitespace-nowrap">Spider / Path</th>
                  <th className="px-5 py-3.5 whitespace-nowrap">Status</th>
                  <th className="px-5 py-3.5 whitespace-nowrap">Schedule</th>
                  <th className="px-5 py-3.5 whitespace-nowrap">Latest Deployment</th>
                  <th className="px-5 py-3.5 text-center whitespace-nowrap">Runs</th>
                  <th className="px-5 py-3.5 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {crawlers.map((crawler) => {
                  const dep = crawler.latestDeployment
                  const schedule = scheduleMap.get(crawler.spiderName)

                  return (
                    <tr key={crawler.id} className="hover:bg-muted/20 transition-colors">
                      {/* Name */}
                      <td className="px-5 py-3.5 font-semibold text-foreground">
                        <div className="flex items-center gap-2">
                          <Bug className="size-4 text-muted-foreground" />
                          <span>{crawler.name}</span>
                        </div>
                      </td>

                      {/* Spider Name & Path */}
                      <td className="px-5 py-3.5 font-mono text-xs">
                        <div className="flex flex-col gap-0.5">
                          <span className="font-semibold text-foreground">
                            scrapy crawl {crawler.spiderName}
                          </span>
                          <span className="text-muted-foreground">{crawler.path}</span>
                        </div>
                      </td>

                      {/* Enabled Status */}
                      <td className="px-5 py-3.5">
                        <Badge
                          variant={crawler.enabled ? "success" : "muted"}
                          className="gap-1 text-xs"
                        >
                          <span
                            className={`size-1.5 rounded-full ${crawler.enabled ? "bg-emerald-500" : "bg-muted-foreground"
                              }`}
                          />
                          <span>{crawler.enabled ? "Enabled" : "Disabled"}</span>
                        </Badge>
                      </td>

                      {/* Schedule Column */}
                      <td className="px-5 py-3.5">
                        {schedule ? (
                          <div className="flex flex-col gap-1 text-xs">
                            <div className="flex items-center gap-1.5">
                              <Badge
                                variant={schedule.enabled ? "info" : "muted"}
                                className="text-xs font-mono gap-1 select-none whitespace-nowrap"
                              >
                                <span
                                  className={`size-1.5 rounded-full ${schedule.enabled ? "bg-primary" : "bg-muted-foreground"
                                    }`}
                                />
                                <span className="whitespace-nowrap">{schedule.cron}</span>
                              </Badge>
                              <span className="text-xs text-muted-foreground font-mono truncate max-w-[80px]">
                                {schedule.timezone}
                              </span>
                            </div>
                            <div className="flex items-center gap-1 text-xs text-muted-foreground whitespace-nowrap">
                              <Clock className="size-3 text-primary/70 shrink-0" />
                              <span>
                                Next: {formatRelativeTime(schedule.nextRunAt)}
                              </span>
                            </div>
                          </div>
                        ) : (
                          <Button
                            variant="ghost"
                            size="xs"
                            onClick={() => {
                              if (provider === "zyte") {
                                setSelectedSpiderForSchedule(crawler.spiderName)
                                setZyteScheduleDialogOpen(true)
                              } else {
                                handleOpenScheduleCreate(crawler.spiderName)
                              }
                            }}
                            className="text-xs text-muted-foreground hover:text-foreground gap-1 h-7 cursor-pointer"
                          >
                            <Calendar className="size-3" />
                            <span>Set Schedule</span>
                          </Button>
                        )}
                      </td>

                      {/* Latest Deployment */}
                      <td className="px-5 py-3.5">
                        {provider === "zyte" ? (
                          <div className="flex items-center gap-1.5">
                            <Badge variant="info" className="text-xs gap-1 py-0.5">
                              <Cloud className="size-3" />
                              <span>Zyte Cloud</span>
                            </Badge>
                          </div>
                        ) : dep ? (
                          <div className="flex flex-col gap-1 text-xs">
                            <div className="flex items-center gap-1.5">
                              <Badge
                                variant="outline"
                                className={cn(
                                  "text-xs gap-1.5",
                                  dep.status === "READY" && getStatusPillStyle("READY").bgClass,
                                  dep.status === "READY" && getStatusPillStyle("READY").textClass,
                                  dep.status === "READY" && getStatusPillStyle("READY").borderClass,
                                  (dep.status === "BUILDING" || dep.status === "QUEUED" || dep.status === "CLONING" || dep.status === "STORING") && getStatusPillStyle("BUILDING").bgClass,
                                  (dep.status === "BUILDING" || dep.status === "QUEUED" || dep.status === "CLONING" || dep.status === "STORING") && getStatusPillStyle("BUILDING").textClass,
                                  (dep.status === "BUILDING" || dep.status === "QUEUED" || dep.status === "CLONING" || dep.status === "STORING") && getStatusPillStyle("BUILDING").borderClass,
                                  dep.status === "FAILED" && getStatusPillStyle("FAILED").bgClass,
                                  dep.status === "FAILED" && getStatusPillStyle("FAILED").textClass,
                                  dep.status === "FAILED" && getStatusPillStyle("FAILED").borderClass
                                )}
                              >
                                {dep.status === "BUILDING" && (
                                  <Loader2 className="size-2.5 animate-spin mr-1 inline" />
                                )}
                                <span>{dep.status}</span>
                              </Badge>
                              {dep.gitCommit && (
                                <span className="font-mono text-muted-foreground">
                                  {truncateId(dep.gitCommit, 7)}
                                </span>
                              )}
                            </div>
                            <span className="text-xs text-muted-foreground">
                              <RelativeTime date={dep.createdAt} />
                            </span>
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground italic">
                            Never deployed
                          </span>
                        )}
                      </td>

                      {/* Runs Count */}
                      <td className="px-5 py-3.5 text-center font-mono font-bold text-foreground">
                        {crawler.runsCount ?? 0}
                      </td>

                      {/* Actions */}
                      <td className="px-5 py-3.5 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {/* Run Spider Button */}
                          {onRunSpider && crawler.enabled && (provider === "zyte" || dep?.status === "READY") && (
                            <Button
                              size="xs"
                              variant="secondary"
                              onClick={() => onRunSpider(crawler.spiderName, dep?.id)}
                              className="gap-1 font-sans cursor-pointer"
                            >
                              <Play className="size-3 text-primary" />
                              <span>Run</span>
                            </Button>
                          )}

                          {/* Deploy Trigger */}
                          {provider !== "zyte" && (
                            <Button
                              size="xs"
                              variant="outline"
                              onClick={() => handleDeployCrawler(crawler)}
                              disabled={deployingId === crawler.id || !crawler.enabled}
                              className="gap-1 font-sans cursor-pointer"
                            >
                              {deployingId === crawler.id ? (
                                <Loader2 className="size-3 animate-spin" />
                              ) : (
                                <Rocket className="size-3 text-muted-foreground" />
                              )}
                              <span>Deploy</span>
                            </Button>
                          )}

                          {/* Schedule Dropdown Menu if schedule exists */}
                          {schedule && (
                            <DropdownMenu>
                              <DropdownMenuTrigger
                                render={
                                  <Button
                                    variant="ghost"
                                    size="icon-xs"
                                    className="text-muted-foreground hover:text-foreground cursor-pointer"
                                    title="Schedule Actions"
                                  >
                                    <Calendar className="size-3.5 text-primary" />
                                  </Button>
                                }
                              />
                              <DropdownMenuContent align="end" className="w-44">
                                <DropdownMenuItem
                                  onClick={() => handleRunScheduleNow(schedule)}
                                  disabled={runningScheduleId === schedule.id}
                                  className="cursor-pointer gap-2 text-xs"
                                >
                                  {runningScheduleId === schedule.id ? (
                                    <Loader2 className="size-3.5 animate-spin" />
                                  ) : (
                                    <Play className="size-3.5 text-emerald-500" />
                                  )}
                                  <span>Run Now</span>
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  onClick={() => handleOpenScheduleEdit(schedule)}
                                  className="cursor-pointer gap-2 text-xs"
                                >
                                  <Edit2 className="size-3.5" />
                                  <span>Edit Schedule</span>
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  onClick={() => handleToggleSchedule(schedule)}
                                  className="cursor-pointer gap-2 text-xs"
                                >
                                  <Power className="size-3.5" />
                                  <span>
                                    {schedule.enabled ? "Disable Schedule" : "Enable Schedule"}
                                  </span>
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                  onClick={() => setScheduleToDelete(schedule)}
                                  className="cursor-pointer gap-2 text-xs text-rose-500 focus:text-rose-500"
                                >
                                  <Trash2 className="size-3.5" />
                                  <span>Delete Schedule</span>
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          )}

                          {/* Toggle Status */}
                          <Button
                            size="icon-xs"
                            variant="ghost"
                            onClick={() => handleToggleStatus(crawler)}
                            disabled={togglingId === crawler.id}
                            className="text-muted-foreground hover:text-foreground cursor-pointer"
                            title={crawler.enabled ? "Disable crawler" : "Enable crawler"}
                          >
                            {crawler.enabled ? (
                              <Power className="size-3.5 text-emerald-500" />
                            ) : (
                              <PowerOff className="size-3.5 text-muted-foreground" />
                            )}
                          </Button>

                          {/* Delete Crawler */}
                          <Button
                            size="icon-xs"
                            variant="ghost"
                            onClick={() => setCrawlerToDelete(crawler)}
                            disabled={deletingId === crawler.id}
                            className="text-muted-foreground hover:text-destructive cursor-pointer"
                            title="Remove crawler from project"
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Discovery & Assignment Modal */}
      <Dialog open={discoverOpen} onOpenChange={setDiscoverOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader className="space-y-1 pb-1">
            <div className="flex items-center gap-2">
              <FolderGit2 className="size-4 text-primary shrink-0" />
              <DialogTitle className="text-base font-semibold">Discover & Add Crawlers</DialogTitle>
            </div>
            <DialogDescription className="text-xs">
              Select crawlers from your GitHub monorepo to assign to this project.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-5 py-4">
            {/* If project has no repository, let the user select one right here */}
            {repositories.length > 0 && !initialGithubRepositoryId && (
              <div className="space-y-1.5 p-3 rounded-lg bg-muted/20 border border-border">
                <label className="text-xs font-semibold text-foreground">
                  Select Monorepo Repository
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
                  <SelectTrigger className="w-full h-9 text-xs font-mono">
                    <SelectValue placeholder="Select repository" />
                  </SelectTrigger>
                  <SelectContent>
                    {repositories.map((r) => (
                      <SelectItem key={r.id} value={r.id} className="font-mono text-xs">
                        {r.fullName} ({r.defaultBranch})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {loadingRepos ? (
              <div className="py-8 flex flex-col items-center justify-center gap-2 text-muted-foreground">
                <Loader2 className="size-5 animate-spin text-primary" />
                <span className="text-xs">Loading connected repositories...</span>
              </div>
            ) : !activeRepoId && repositories.length === 0 ? (
              <div className="p-4 rounded-lg border border-amber-500/30 bg-amber-500/5 text-xs space-y-2 text-foreground">
                <div className="flex items-center gap-1.5 font-bold text-amber-600 dark:text-amber-400">
                  <AlertTriangle className="size-4" />
                  <span>No GitHub App Repositories Connected</span>
                </div>
                <p className="text-muted-foreground">
                  Make sure you have entered your GitHub App credentials in Settings and installed the App on your crawler monorepo.
                </p>
                <div className="pt-1">
                  <Link
                    href="/settings"
                    className="inline-flex items-center gap-1 text-primary font-semibold hover:underline"
                  >
                    <span>Open Settings to configure GitHub App</span>
                    <ExternalLink className="size-3" />
                  </Link>
                </div>
              </div>
            ) : discovering ? (
              <div className="py-12 flex flex-col items-center justify-center gap-2 text-muted-foreground">
                <Loader2 className="size-6 animate-spin text-primary" />
                <span className="text-xs">
                  Inspecting repository for Scrapy spiders...
                </span>
              </div>
            ) : discoveredList.length === 0 ? (
              <div className="py-8 text-center text-xs text-muted-foreground">
                No Scrapy spiders detected in repository.
              </div>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {discoveredList.map((item) => {
                  const itemKey = getCrawlerKey(item)
                  const isAssignedToThis = crawlers.some(
                    (c) => c.spiderName === item.spiderName || c.path === item.path
                  )
                  const isAssignedOther =
                    item.assignedProjectId && item.assignedProjectId !== projectId
                  const isSelected = selectedPaths.has(itemKey)

                  return (
                    <div
                      key={itemKey}
                      onClick={() => {
                        if (!isAssignedToThis && !isAssignedOther) handleToggleSelect(itemKey)
                      }}
                      className={`flex items-center justify-between p-3 rounded-lg border text-xs transition-colors ${isAssignedToThis || isAssignedOther
                        ? "bg-muted/40 border-border opacity-70 cursor-not-allowed"
                        : isSelected
                          ? "bg-primary/10 border-primary/40 cursor-pointer"
                          : "bg-card border-border hover:bg-muted/30 cursor-pointer"
                        }`}
                    >
                      <div className="flex items-center gap-3">
                        <input
                          type="checkbox"
                          checked={isAssignedToThis || isSelected}
                          disabled={isAssignedToThis}
                          onChange={() => { }}
                          className="size-4 rounded border-border text-primary cursor-pointer"
                        />
                        <div className="flex flex-col">
                          <span className="font-bold text-foreground">{item.name}</span>
                          <span className="font-mono text-xs text-muted-foreground">
                            {item.path} (spider: {item.spiderName})
                          </span>
                        </div>
                      </div>

                      <div>
                        {isAssignedToThis ? (
                          <Badge variant="outline" className="text-xs bg-muted">
                            Already Added
                          </Badge>
                        ) : isAssignedOther ? (
                          <Badge variant="outline" className="text-xs text-muted-foreground">
                            In {item.assignedProjectName}
                          </Badge>
                        ) : null}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setDiscoverOpen(false)}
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
              {savingSelection && <Loader2 className="size-3.5 animate-spin" />}
              <span>Add Selected Crawlers ({selectedPaths.size})</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Schedule Dialog */}
      <ScheduleDialog
        open={scheduleDialogOpen}
        onOpenChange={setScheduleDialogOpen}
        projectId={projectId}
        spiderName={selectedSpiderForSchedule}
        crawlers={crawlers.map((c) => ({ spiderName: c.spiderName, name: c.name }))}
        scheduleToEdit={selectedScheduleToEdit}
        onSuccess={() => router.refresh()}
      />

      {/* Zyte Periodic Job Dialog */}
      <ZytePeriodicJobDialog
        open={zyteScheduleDialogOpen}
        onOpenChange={setZyteScheduleDialogOpen}
        projectId={projectId}
        spiderName={selectedSpiderForSchedule}
        crawlers={crawlers.map((c) => ({ spiderName: c.spiderName, name: c.name }))}
        onSuccess={() => router.refresh()}
      />

      {/* Deploy All Confirmation Dialog */}
      <ConfirmDialog
        open={deployAllConfirmOpen}
        onOpenChange={setDeployAllConfirmOpen}
        title="Deploy All Crawlers"
        description={`Trigger Docker container builds for all enabled crawlers in this project using branch "${branch}"?`}
        confirmText="Deploy All"
        variant="default"
        loading={deployingProject}
        onConfirm={handleConfirmDeployAll}
      />

      {/* Delete Crawler Confirmation Dialog */}
      <ConfirmDialog
        open={Boolean(crawlerToDelete)}
        onOpenChange={(open) => !open && setCrawlerToDelete(null)}
        title="Remove Crawler"
        description={`Are you sure you want to remove crawler "${crawlerToDelete?.name}" from this project? Associated schedules will also be removed.`}
        confirmText="Remove Crawler"
        variant="destructive"
        loading={deletingId === crawlerToDelete?.id}
        onConfirm={handleConfirmDeleteCrawler}
      />

      {/* Delete Schedule Confirmation Dialog */}
      <ConfirmDialog
        open={Boolean(scheduleToDelete)}
        onOpenChange={(open) => !open && setScheduleToDelete(null)}
        title="Delete Schedule"
        description={`Are you sure you want to permanently delete schedule "${scheduleToDelete?.name}"? Automated recurring runs will stop.`}
        confirmText="Delete Schedule"
        variant="destructive"
        onConfirm={handleConfirmDeleteSchedule}
      />
    </div>
  )
}
