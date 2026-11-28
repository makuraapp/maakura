"use client"

import { useState, useEffect } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import {
  Cloud,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Bug,
  Layers,
  Clock,
  Play,
  Database,
  FileText,
  BarChart3,
  Package,
  ArrowRight,
  Sliders,
  FolderGit2,
  ExternalLink,
  PlusCircle,
  Eye,
  EyeOff,
  UploadCloud,
} from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Switch } from "@/components/ui/switch"
import { Label } from "@/components/ui/label"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { getConnectedRepositoriesAction } from "@/features/settings/actions/settings-actions"
import type { ProjectMigrationResult } from "@/lib/zyte/migration"

export interface ZyteMigrationTarget {
  id: string // Zyte project ID (e.g. "855145") or platform project ID
  name: string
  zyteProjectId?: string | null
  version?: string
  organization?: string
  isImported?: boolean
  platformProjectId?: string | null
}

interface ZyteMigrationDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  targets: ZyteMigrationTarget[]
  onSuccess?: (results: ProjectMigrationResult[]) => void
}

export function ZyteMigrationDialog({
  open,
  onOpenChange,
  targets,
  onSuccess,
}: ZyteMigrationDialogProps) {
  const router = useRouter()

  // Options State
  const [showAdvanced, setShowAdvanced] = useState(false)
  const [makeIndependent, setMakeIndependent] = useState(true)
  const [selectedGithubRepoId, setSelectedGithubRepoId] = useState<string>("")
  const [requireGithubRepo, setRequireGithubRepo] = useState(true)
  const [repositories, setRepositories] = useState<any[]>([])
  const [loadingRepos, setLoadingRepos] = useState(false)
  const [detectingRepo, setDetectingRepo] = useState(false)
  const [detectedRepoName, setDetectedRepoName] = useState<string | null>(null)
  const [repoDetectionError, setRepoDetectionError] = useState<string | null>(null)

  // GitHub Integration & Repo Creation State
  const [repoMode, setRepoMode] = useState<"existing" | "new">("existing")
  const [newRepoName, setNewRepoName] = useState<string>("")
  const [newRepoPrivate, setNewRepoPrivate] = useState<boolean>(true)
  const [newRepoDescription, setNewRepoDescription] = useState<string>("")
  const [githubPat, setGithubPat] = useState<string>("")
  const [showPat, setShowPat] = useState<boolean>(false)

  const [migrateSpiders, setMigrateSpiders] = useState(true)
  const [migrateDeployments, setMigrateDeployments] = useState(true)
  const [migrateSchedules, setMigrateSchedules] = useState(true)
  const [migrateRuns, setMigrateRuns] = useState(true)
  const [migrateItems, setMigrateItems] = useState(true)
  const [migrateLogs, setMigrateLogs] = useState(true)
  const [migrateStats, setMigrateStats] = useState(true)
  const [runsLimit, setRunsLimit] = useState(50)
  const [itemsLimitPerRun, setItemsLimitPerRun] = useState(100)

  // Execution State
  const [migrating, setMigrating] = useState(false)
  const [currentStep, setCurrentStep] = useState<string>("")
  const [migrationResults, setMigrationResults] = useState<ProjectMigrationResult[] | null>(null)

  const isMultiple = targets.length > 1

  // Fetch connected GitHub repositories & auto-detect Zyte repository
  useEffect(() => {
    if (open) {
      setLoadingRepos(true)
      setRepoDetectionError(null)
      setDetectedRepoName(null)

      if (targets[0]?.name) {
        const sanitized = "zyte-" + targets[0].name.toLowerCase().replace(/[^a-z0-9-_]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "")
        setNewRepoName(sanitized)
      }

      getConnectedRepositoriesAction()
        .then((res) => {
          if (res.success && Array.isArray(res.repositories)) {
            setRepositories(res.repositories)
          }
        })
        .finally(() => setLoadingRepos(false))

      // If single project, trigger automatic repository detection from Zyte
      if (!isMultiple && targets[0]) {
        const target = targets[0]
        const zyteId = target.zyteProjectId || target.id
        setDetectingRepo(true)
        fetch(`/api/integrations/zyte/detect-repo?projectId=${zyteId}`)
          .then((res) => res.json())
          .then((data) => {
            if (data.success && data.detected) {
              setDetectedRepoName(data.zyteRepository)
              if (data.isPlatformConnected && data.connectedRepositoryId) {
                setSelectedGithubRepoId(data.connectedRepositoryId)
                setRepoDetectionError(null)
                setRepoMode("existing")
              } else {
                setRepoDetectionError(
                  data.error ||
                    `Repository "${data.zyteRepository}" detected on Zyte, but not connected to Maakura.`
                )
              }
            } else if (data.error) {
              setRepoDetectionError(data.error)
            }
          })
          .catch((err) => {
            setRepoDetectionError(err.message || "Failed to inspect repository on Zyte")
          })
          .finally(() => setDetectingRepo(false))
      }
    }
  }, [open, isMultiple, targets])

  const handleStartMigration = async () => {
    // Validate repository selection or creation
    if (requireGithubRepo) {
      if (repoMode === "existing" && !selectedGithubRepoId) {
        toast.error("Please select a connected GitHub repository to complete migration.")
        return
      }
      if (repoMode === "new" && !isMultiple && !newRepoName.trim()) {
        toast.error("Please enter a valid repository name for GitHub creation.")
        return
      }
    }

    setMigrating(true)
    setMigrationResults(null)
    setCurrentStep(
      isMultiple
        ? `Preparing migration for ${targets.length} projects...`
        : `Connecting to Zyte Scrapy Cloud for "${targets[0]?.name}"...`
    )

    try {
      const options = {
        makeIndependent,
        githubRepositoryId: repoMode === "existing" ? selectedGithubRepoId || undefined : undefined,
        requireGithubRepo,
        createNewRepo: repoMode === "new",
        newRepoName: repoMode === "new" && !isMultiple ? newRepoName.trim() : undefined,
        newRepoPrivate,
        newRepoDescription: repoMode === "new" ? `Migrated Scrapy Crawler Project from Zyte` : undefined,
        githubPat: repoMode === "new" && githubPat.trim() ? githubPat.trim() : undefined,
        migrateSpiders,
        migrateDeployments,
        migrateSchedules,
        migrateRuns,
        migrateItems,
        migrateLogs,
        migrateStats,
        runsLimit,
        itemsLimitPerRun,
      }

      let res: Response
      if (isMultiple) {
        const projectIds = targets.map((t) => t.zyteProjectId || t.id)
        setCurrentStep("Migrating spiders, deployments, schedules, runs & items in parallel...")
        res = await fetch("/api/integrations/zyte/migrate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ projectIds, options }),
        })
      } else {
        const target = targets[0]
        const zyteId = target.zyteProjectId || target.id
        setCurrentStep("Migrating spiders, deployments, schedules, runs & items...")
        res = await fetch("/api/integrations/zyte/migrate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            projectId: target.platformProjectId || undefined,
            zyteProjectId: zyteId,
            options,
          }),
        })
      }

      const data = await res.json()

      if (data.success) {
        const resultsList: ProjectMigrationResult[] = isMultiple
          ? data.migratedProjects || []
          : [data]

        setMigrationResults(resultsList)
        setCurrentStep("Migration completed successfully!")
        toast.success(
          isMultiple
            ? `Successfully migrated ${targets.length} projects from Zyte!`
            : `Successfully migrated "${targets[0]?.name}" from Zyte!`
        )
        if (onSuccess) {
          onSuccess(resultsList)
        }
        router.refresh()
      } else {
        toast.error(data.error || "Failed to complete Zyte migration")
        setCurrentStep(`Error: ${data.error || "Migration failed"}`)
      }
    } catch (err: any) {
      toast.error(err.message || "Network error during migration")
      setCurrentStep(`Error: ${err.message || "Network error"}`)
    } finally {
      setMigrating(false)
    }
  }

  const handleClose = () => {
    if (migrating) return
    onOpenChange(false)
    // Reset results after dialog closes
    setTimeout(() => {
      setMigrationResults(null)
      setCurrentStep("")
      setShowAdvanced(false)
    }, 200)
  }

  // Calculate aggregated stats if results are ready
  const aggregatedStats = migrationResults
    ? migrationResults.reduce(
        (acc, r) => ({
          spiders: acc.spiders + (r.stats?.spiders || 0),
          deployments: acc.deployments + (r.stats?.deployments || 0),
          schedules: acc.schedules + (r.stats?.schedules || 0),
          runs: acc.runs + (r.stats?.runs || 0),
          items: acc.items + (r.stats?.items || 0),
          logs: acc.logs + (r.stats?.logs || 0),
          stats: acc.stats + (r.stats?.stats || 0),
          eggs: acc.eggs + (r.stats?.eggDownloaded ? 1 : 0),
          codePushed: acc.codePushed + (r.stats?.codePushedToGithub ? 1 : 0),
          repos: acc.repos + (r.githubRepositoryFullName ? 1 : 0),
        }),
        { spiders: 0, deployments: 0, schedules: 0, runs: 0, items: 0, logs: 0, stats: 0, eggs: 0, codePushed: 0, repos: 0 }
      )
    : null

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="sm:max-w-lg max-h-[88vh] overflow-y-auto">
        <DialogHeader className="space-y-1 pb-1">
          <div className="flex items-center gap-2">
            <Cloud className="size-4 text-primary shrink-0" />
            <DialogTitle className="text-base font-semibold">
              {isMultiple
                ? `Migrate ${targets.length} Projects`
                : "Migrate Project"}
            </DialogTitle>
          </div>
          <DialogDescription className="text-xs">
            {isMultiple
              ? `Import spiders, deployments, schedules, runs, and items for ${targets.length} projects.`
              : `Import spiders, deployments, schedules, runs, and items from Zyte Scrapy Cloud.`}
          </DialogDescription>
        </DialogHeader>

        {/* Finished State: Detailed Summary */}
        {migrationResults && aggregatedStats ? (
          <div className="space-y-4 py-2">
            <div className="p-3.5 rounded-md bg-muted/40 border border-border text-foreground space-y-1.5">
              <div className="flex items-center gap-2 font-semibold text-xs text-foreground">
                <CheckCircle2 className="size-4 text-primary shrink-0" />
                <span>Migration Completed Successfully</span>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                All crawler configurations, schedules, and historical runs have been imported and synchronized with your local platform database.
              </p>
            </div>

            {/* Breakdown Metrics Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
              <div className="p-2.5 rounded-md bg-muted/30 border border-border flex flex-col justify-between">
                <div className="flex items-center justify-between text-muted-foreground mb-1">
                  <span className="text-[11px] font-medium uppercase tracking-wider">Spiders</span>
                  <Bug className="size-3.5 text-muted-foreground" />
                </div>
                <div className="text-lg font-bold font-mono text-foreground">
                  {aggregatedStats.spiders}
                </div>
              </div>

              <div className="p-2.5 rounded-md bg-muted/30 border border-border flex flex-col justify-between">
                <div className="flex items-center justify-between text-muted-foreground mb-1">
                  <span className="text-[11px] font-medium uppercase tracking-wider">Deployments</span>
                  <Layers className="size-3.5 text-muted-foreground" />
                </div>
                <div className="text-lg font-bold font-mono text-foreground">
                  {aggregatedStats.deployments}
                </div>
              </div>

              <div className="p-2.5 rounded-md bg-muted/30 border border-border flex flex-col justify-between">
                <div className="flex items-center justify-between text-muted-foreground mb-1">
                  <span className="text-[11px] font-medium uppercase tracking-wider">Schedules</span>
                  <Clock className="size-3.5 text-muted-foreground" />
                </div>
                <div className="text-lg font-bold font-mono text-foreground">
                  {aggregatedStats.schedules}
                </div>
              </div>

              <div className="p-2.5 rounded-md bg-muted/30 border border-border flex flex-col justify-between">
                <div className="flex items-center justify-between text-muted-foreground mb-1">
                  <span className="text-[11px] font-medium uppercase tracking-wider">Crawl Runs</span>
                  <Play className="size-3.5 text-muted-foreground" />
                </div>
                <div className="text-lg font-bold font-mono text-foreground">
                  {aggregatedStats.runs}
                </div>
              </div>

              <div className="p-2.5 rounded-md bg-muted/30 border border-border flex flex-col justify-between">
                <div className="flex items-center justify-between text-muted-foreground mb-1">
                  <span className="text-[11px] font-medium uppercase tracking-wider">Items Scraped</span>
                  <Database className="size-3.5 text-muted-foreground" />
                </div>
                <div className="text-lg font-bold font-mono text-foreground">
                  {aggregatedStats.items.toLocaleString()}
                </div>
              </div>

              <div className="p-2.5 rounded-md bg-muted/30 border border-border flex flex-col justify-between">
                <div className="flex items-center justify-between text-muted-foreground mb-1">
                  <span className="text-[11px] font-medium uppercase tracking-wider">Logs Cached</span>
                  <FileText className="size-3.5 text-muted-foreground" />
                </div>
                <div className="text-lg font-bold font-mono text-foreground">
                  {aggregatedStats.logs.toLocaleString()}
                </div>
              </div>

              <div className="p-2.5 rounded-md bg-muted/30 border border-border flex flex-col justify-between">
                <div className="flex items-center justify-between text-muted-foreground mb-1">
                  <span className="text-[11px] font-medium uppercase tracking-wider">Stats Saved</span>
                  <BarChart3 className="size-3.5 text-muted-foreground" />
                </div>
                <div className="text-lg font-bold font-mono text-foreground">
                  {aggregatedStats.stats}
                </div>
              </div>

              <div className="p-2.5 rounded-md bg-muted/30 border border-border flex flex-col justify-between">
                <div className="flex items-center justify-between text-muted-foreground mb-1">
                  <span className="text-[11px] font-medium uppercase tracking-wider">Egg Bundle</span>
                  <Package className="size-3.5 text-muted-foreground" />
                </div>
                <div className="text-xs font-semibold text-foreground pt-1">
                  {aggregatedStats.eggs > 0 ? "Preserved" : "Direct / Git"}
                </div>
              </div>
            </div>

            {/* Target Projects Direct Links */}
            <div className="pt-1 space-y-2">
              <label className="text-xs font-semibold text-foreground block">
                Migrated Platform Projects
              </label>
              <div className="space-y-1.5 max-h-36 overflow-y-auto">
                {migrationResults.map((res) => (
                  <div
                    key={res.projectId || res.zyteProjectId}
                    className="flex items-center justify-between p-2 rounded-md bg-muted/30 border border-border text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-semibold text-foreground truncate">{res.projectName}</span>
                      <Badge variant="outline" className="font-mono text-[10px] shrink-0">
                        #{res.zyteProjectId}
                      </Badge>
                      {res.githubRepositoryFullName && (
                        <a
                          href={res.repoUrl || `https://github.com/${res.githubRepositoryFullName}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 hover:underline text-primary"
                        >
                          <Badge variant="secondary" className="font-mono text-[10px] shrink-0 flex items-center gap-1 cursor-pointer hover:bg-muted">
                            <FolderGit2 className="size-2.5 text-primary" />
                            <span>{res.githubRepositoryFullName}</span>
                            {res.isNewRepoCreated && (
                              <span className="text-[9px] text-primary font-semibold">(Created & Pushed)</span>
                            )}
                            <ExternalLink className="size-2.5 ml-0.5 opacity-70" />
                          </Badge>
                        </a>
                      )}
                    </div>
                    {res.projectId && (
                      <Link
                        href={`/projects/${res.projectId}`}
                        onClick={handleClose}
                        className="inline-flex items-center gap-1 text-primary hover:underline font-semibold shrink-0 text-xs"
                      >
                        <span>Open Project</span>
                        <ArrowRight className="size-3" />
                      </Link>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : (
          /* Pre-Migration Configuration & Trigger State */
          <div className="space-y-4 py-2">
            {/* Target Projects Overview */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-foreground block">
                Target Project
              </label>
              <div className="flex items-center justify-between p-2.5 rounded-md border border-border bg-muted/30 text-xs">
                <div className="flex items-center gap-2 truncate">
                  <span className="font-mono font-bold text-foreground truncate">
                    {isMultiple ? `${targets.length} projects selected` : targets[0]?.name}
                  </span>
                  {!isMultiple && (
                    <Badge variant="outline" className="font-mono text-[10px]">
                      #{targets[0]?.zyteProjectId || targets[0]?.id}
                    </Badge>
                  )}
                </div>
                <Badge variant="secondary" className="text-[10px] shrink-0">
                  {isMultiple ? "Batch" : "Zyte Project"}
                </Badge>
              </div>
            </div>

            {/* Independence Mode & GitHub Link Card */}
            <div className="p-3 rounded-md border border-border bg-muted/20 space-y-3">
              <div className="flex items-center justify-between">
                <div className="space-y-0.5 pr-2">
                  <div className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                    <Package className="size-3.5 text-primary" />
                    <span>Make Completely Independent</span>
                  </div>
                  <p className="text-[11px] text-muted-foreground leading-relaxed">
                    Decouples project into a standalone Docker workspace, unpacks Scrapy egg, and executes future runs locally.
                  </p>
                </div>
                <Switch
                  id="make-independent-toggle"
                  checked={makeIndependent}
                  onCheckedChange={setMakeIndependent}
                  className="shrink-0"
                />
              </div>

              {/* GitHub Repository Link & Push Mode */}
              {makeIndependent && (
                <div className="pt-2.5 border-t border-border space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                      <FolderGit2 className="size-3.5 text-primary" />
                      <span>GitHub Repository Integration</span>
                    </label>
                    <Badge
                      variant={
                        (repoMode === "existing" && selectedGithubRepoId) ||
                        (repoMode === "new" && newRepoName)
                          ? "secondary"
                          : "outline"
                      }
                      className="text-[10px]"
                    >
                      {repoMode === "new"
                        ? "New Repo"
                        : selectedGithubRepoId
                        ? "Linked"
                        : "Optional"}
                    </Badge>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    Source code repository for autonomous deployments and continuous integration in Maakura.
                  </p>

                  {/* Mode Selector */}
                  <div className="grid grid-cols-2 p-0.5 rounded-md bg-muted/60 border border-border text-xs">
                    <button
                      type="button"
                      onClick={() => setRepoMode("existing")}
                      className={cn(
                        "flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-md font-medium text-xs transition-all",
                        repoMode === "existing"
                          ? "bg-background text-foreground shadow-2xs font-semibold"
                          : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      <FolderGit2 className="size-3.5" />
                      <span>Link Existing Repo</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setRepoMode("new")}
                      className={cn(
                        "flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-md font-medium text-xs transition-all",
                        repoMode === "new"
                          ? "bg-background text-foreground shadow-2xs font-semibold"
                          : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      <PlusCircle className="size-3.5" />
                      <span>Create New Repo</span>
                    </button>
                  </div>

                  {repoMode === "existing" ? (
                    /* Option 1: Existing Connected Repository Selection */
                    <div className="space-y-2 pt-0.5">
                      {/* Auto-Detection Status */}
                      {detectingRepo && (
                        <div className="flex items-center gap-2 p-2 rounded-md border border-border bg-muted/40 text-xs text-muted-foreground">
                          <Loader2 className="size-3.5 animate-spin text-primary" />
                          <span>Inspecting Zyte project for linked GitHub repository...</span>
                        </div>
                      )}

                      {!detectingRepo && detectedRepoName && selectedGithubRepoId && (
                        <div className="flex items-center gap-2 p-2 rounded-md border border-emerald-500/20 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200 text-xs">
                          <CheckCircle2 className="size-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          <span>
                            Automatically detected from Zyte: <strong className="font-mono">{detectedRepoName}</strong>
                          </span>
                        </div>
                      )}

                      {!detectingRepo && repoDetectionError && (
                        <div className="flex items-start gap-2 p-2.5 rounded-md border border-destructive/20 bg-destructive/10 text-destructive text-xs">
                          <AlertCircle className="size-4 shrink-0 mt-0.5" />
                          <div className="space-y-1">
                            <span className="font-semibold block">Repository Requirement Warning</span>
                            <p className="text-[11px] leading-relaxed">{repoDetectionError}</p>
                            <div className="flex items-center gap-3 pt-0.5">
                              <button
                                type="button"
                                onClick={() => setRepoMode("new")}
                                className="text-primary hover:underline font-semibold text-[11px] inline-flex items-center gap-1"
                              >
                                <PlusCircle className="size-3" />
                                <span>Create New Repository Instead</span>
                              </button>
                              <Link
                                href="/integrations/github"
                                target="_blank"
                                className="inline-flex items-center gap-1 text-primary hover:underline font-medium text-[11px]"
                              >
                                <span>Connect in Settings</span>
                                <ArrowRight className="size-3" />
                              </Link>
                            </div>
                          </div>
                        </div>
                      )}

                      {loadingRepos ? (
                        <div className="flex items-center gap-2 p-2 rounded-md border border-border bg-background text-xs text-muted-foreground">
                          <Loader2 className="size-3.5 animate-spin" />
                          <span>Loading connected repositories...</span>
                        </div>
                      ) : (
                        <Select
                          value={selectedGithubRepoId || "__none__"}
                          onValueChange={(val: string) => setSelectedGithubRepoId(val === "__none__" ? "" : val)}
                        >
                          <SelectTrigger id="github-repo-select" className="w-full h-9 font-mono text-xs">
                            <SelectValue placeholder="Select connected repository..." />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="__none__" className="font-mono text-xs text-muted-foreground">
                              -- No repository (use preserved egg & self-hosted container) --
                            </SelectItem>
                            {repositories.map((r) => (
                              <SelectItem key={r.id} value={r.id} className="font-mono text-xs">
                                {r.fullName} ({r.defaultBranch})
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}

                      {repositories.length === 0 && !loadingRepos && (
                        <div className="p-2 rounded-md bg-muted/40 border border-border text-[11px] text-muted-foreground flex items-center justify-between">
                          <span>No GitHub App repositories connected yet.</span>
                          <Link
                            href="/integrations/github"
                            className="text-primary hover:underline font-medium text-[11px] flex items-center gap-1"
                            target="_blank"
                          >
                            <span>Connect GitHub</span>
                            <ArrowRight className="size-3" />
                          </Link>
                        </div>
                      )}
                    </div>
                  ) : (
                    /* Option 2: Create New Repository & Push Code */
                    <div className="space-y-3 pt-0.5">
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <Label htmlFor="new-repo-name" className="text-xs font-semibold text-foreground">
                            New Repository Name
                          </Label>
                          <span className="text-[10px] text-muted-foreground font-mono">github.com/[owner]/...</span>
                        </div>
                        <Input
                          id="new-repo-name"
                          value={newRepoName}
                          onChange={(e) => setNewRepoName(e.target.value)}
                          placeholder="zyte-ecommerce-scraper"
                          className="h-8 font-mono text-xs"
                        />
                        <p className="text-[10px] text-muted-foreground">
                          {isMultiple
                            ? "Each selected project will be created with its sanitized name prefixed by 'zyte-'."
                            : "The repository will be created directly on GitHub and registered in Maakura."}
                        </p>
                      </div>

                      <div className="flex items-center justify-between p-2 rounded-md bg-muted/30 border border-border">
                        <div className="space-y-0.5">
                          <Label htmlFor="new-repo-private" className="text-xs font-medium text-foreground cursor-pointer">
                            Private Repository
                          </Label>
                          <p className="text-[10px] text-muted-foreground">
                            Recommended for proprietary crawler business logic.
                          </p>
                        </div>
                        <Switch
                          id="new-repo-private"
                          checked={newRepoPrivate}
                          onCheckedChange={setNewRepoPrivate}
                          className="scale-90"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <Label htmlFor="github-pat" className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                            <span>Personal Access Token (PAT)</span>
                            <Badge variant="outline" className="text-[9px] py-0 px-1 font-normal text-muted-foreground">
                              Optional / Recommended
                            </Badge>
                          </Label>
                          <a
                            href="https://github.com/settings/tokens/new?scopes=repo&description=Maakura+Zyte+Migration"
                            target="_blank"
                            rel="noreferrer"
                            className="text-[10px] text-primary hover:underline inline-flex items-center gap-0.5"
                          >
                            <span>Generate PAT</span>
                            <ExternalLink className="size-2.5" />
                          </a>
                        </div>
                        <div className="relative">
                          <Input
                            id="github-pat"
                            type={showPat ? "text" : "password"}
                            value={githubPat}
                            onChange={(e) => setGithubPat(e.target.value)}
                            placeholder="ghp_xxxxxxxxxxxxxxxxxxxx (needs 'repo' scope)"
                            className="h-8 pr-8 font-mono text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPat(!showPat)}
                            className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                            tabIndex={-1}
                          >
                            {showPat ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                          </button>
                        </div>
                        <p className="text-[10px] text-muted-foreground leading-tight">
                          Required if your GitHub App is on a personal user account or has read-only access. Token is stored securely and never exposed.
                        </p>
                      </div>

                      {/* Code Push Notice */}
                      <div className="p-2.5 rounded-md border border-primary/20 bg-primary/5 text-xs text-foreground flex items-start gap-2">
                        <UploadCloud className="size-4 text-primary shrink-0 mt-0.5" />
                        <p className="text-[11px] text-muted-foreground leading-relaxed">
                          Maakura will unpack your Scrapy egg bundle, scaffold <strong className="text-foreground">scrapy.cfg</strong>, commit all spider code, push to <strong className="font-mono text-foreground">{newRepoName.trim() || "main"}</strong>, and auto-deploy crawlers.
                        </p>
                      </div>
                    </div>
                  )}

                  <div className="flex items-center gap-2 pt-1">
                    <Switch
                      id="require-github-toggle"
                      checked={requireGithubRepo}
                      onCheckedChange={setRequireGithubRepo}
                      className="scale-75"
                    />
                    <Label htmlFor="require-github-toggle" className="text-xs text-muted-foreground cursor-pointer font-normal">
                      Require GitHub repository for migration
                    </Label>
                  </div>
                </div>
              )}
            </div>

            {/* Included in Migration Checklist Grid */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-foreground block">
                Included in Migration
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                <div className="flex items-center gap-2 p-2 rounded-md bg-muted/30 border border-border">
                  <Bug className="size-3.5 text-primary shrink-0" />
                  <div className="min-w-0">
                    <span className="block text-xs font-medium text-foreground truncate">Spiders</span>
                    <span className="text-[10px] text-muted-foreground block truncate">Code & definitions</span>
                  </div>
                </div>

                <div className="flex items-center gap-2 p-2 rounded-md bg-muted/30 border border-border">
                  <Layers className="size-3.5 text-primary shrink-0" />
                  <div className="min-w-0">
                    <span className="block text-xs font-medium text-foreground truncate">Deployments</span>
                    <span className="text-[10px] text-muted-foreground block truncate">Egg & versions</span>
                  </div>
                </div>

                <div className="flex items-center gap-2 p-2 rounded-md bg-muted/30 border border-border">
                  <Clock className="size-3.5 text-primary shrink-0" />
                  <div className="min-w-0">
                    <span className="block text-xs font-medium text-foreground truncate">Schedules</span>
                    <span className="text-[10px] text-muted-foreground block truncate">Standard cron</span>
                  </div>
                </div>

                <div className="flex items-center gap-2 p-2 rounded-md bg-muted/30 border border-border">
                  <Play className="size-3.5 text-primary shrink-0" />
                  <div className="min-w-0">
                    <span className="block text-xs font-medium text-foreground truncate">Crawl Runs</span>
                    <span className="text-[10px] text-muted-foreground block truncate">Past executions</span>
                  </div>
                </div>

                <div className="flex items-center gap-2 p-2 rounded-md bg-muted/30 border border-border">
                  <Database className="size-3.5 text-primary shrink-0" />
                  <div className="min-w-0">
                    <span className="block text-xs font-medium text-foreground truncate">Scraped Items</span>
                    <span className="text-[10px] text-muted-foreground block truncate">Data collections</span>
                  </div>
                </div>

                <div className="flex items-center gap-2 p-2 rounded-md bg-muted/30 border border-border">
                  <FileText className="size-3.5 text-primary shrink-0" />
                  <div className="min-w-0">
                    <span className="block text-xs font-medium text-foreground truncate">Logs & Stats</span>
                    <span className="text-[10px] text-muted-foreground block truncate">Stdout & metrics</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Advanced Configuration Collapsible */}
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => setShowAdvanced(!showAdvanced)}
                className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground cursor-pointer transition-colors"
              >
                <Sliders className="size-3.5 text-primary" />
                <span>Advanced Migration Options</span>
                <span className="text-[10px] text-muted-foreground">({showAdvanced ? "hide" : "show"})</span>
              </button>

              {showAdvanced && (
                <div className="p-3 rounded-md border border-border bg-muted/20 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="opt-items" className="text-xs cursor-pointer font-normal text-muted-foreground">
                        Mirror Scraped Items
                      </Label>
                      <Switch
                        id="opt-items"
                        checked={migrateItems}
                        onCheckedChange={setMigrateItems}
                        className="scale-90"
                      />
                    </div>

                    <div className="flex items-center justify-between">
                      <Label htmlFor="opt-logs" className="text-xs cursor-pointer font-normal text-muted-foreground">
                        Mirror Execution Logs
                      </Label>
                      <Switch
                        id="opt-logs"
                        checked={migrateLogs}
                        onCheckedChange={setMigrateLogs}
                        className="scale-90"
                      />
                    </div>

                    <div className="flex items-center justify-between">
                      <Label htmlFor="opt-stats" className="text-xs cursor-pointer font-normal text-muted-foreground">
                        Mirror Scrapy Stats
                      </Label>
                      <Switch
                        id="opt-stats"
                        checked={migrateStats}
                        onCheckedChange={setMigrateStats}
                        className="scale-90"
                      />
                    </div>

                    <div className="flex items-center justify-between">
                      <Label htmlFor="opt-schedules" className="text-xs cursor-pointer font-normal text-muted-foreground">
                        Convert Periodic Schedules
                      </Label>
                      <Switch
                        id="opt-schedules"
                        checked={migrateSchedules}
                        onCheckedChange={setMigrateSchedules}
                        className="scale-90"
                      />
                    </div>
                  </div>

                  <div className="pt-2 border-t border-border grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label className="text-xs text-muted-foreground font-normal">Historical Runs Limit</Label>
                      <Select
                        value={String(runsLimit)}
                        onValueChange={(val: string) => setRunsLimit(Number(val))}
                      >
                        <SelectTrigger className="w-full h-8 font-mono text-xs">
                          <SelectValue placeholder="Select limit" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="20" className="font-mono text-xs">20 runs</SelectItem>
                          <SelectItem value="50" className="font-mono text-xs">50 runs (recommended)</SelectItem>
                          <SelectItem value="100" className="font-mono text-xs">100 runs</SelectItem>
                          <SelectItem value="200" className="font-mono text-xs">200 runs</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-1">
                      <Label className="text-xs text-muted-foreground font-normal">Items Limit per Run</Label>
                      <Select
                        value={String(itemsLimitPerRun)}
                        onValueChange={(val: string) => setItemsLimitPerRun(Number(val))}
                      >
                        <SelectTrigger className="w-full h-8 font-mono text-xs">
                          <SelectValue placeholder="Select limit" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="50" className="font-mono text-xs">50 items</SelectItem>
                          <SelectItem value="100" className="font-mono text-xs">100 items</SelectItem>
                          <SelectItem value="250" className="font-mono text-xs">250 items</SelectItem>
                          <SelectItem value="500" className="font-mono text-xs">500 items</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Active Migration Progress Indicator */}
            {migrating && (
              <div className="p-3 rounded-md bg-muted/40 border border-border space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                  <Loader2 className="size-3.5 animate-spin text-primary shrink-0" />
                  <span>{currentStep || "Processing migration..."}</span>
                </div>
                <div className="w-full bg-muted rounded-full h-1.5 overflow-hidden">
                  <div className="bg-primary h-full w-2/3 animate-pulse rounded-full" />
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Please keep this dialog open while assets, schedules, and runs are safely imported.
                </p>
              </div>
            )}
          </div>
        )}

        <DialogFooter className="gap-2 sm:gap-0 pt-2 border-t border-border">
          {migrationResults ? (
            <Button size="sm" onClick={handleClose} className="w-full sm:w-auto font-medium cursor-pointer">
              Done
            </Button>
          ) : (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleClose}
                disabled={migrating}
                className="cursor-pointer"
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={handleStartMigration}
                disabled={migrating || targets.length === 0 || detectingRepo || (requireGithubRepo && !selectedGithubRepoId)}
                className="gap-1.5 font-medium cursor-pointer"
              >
                {migrating ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Cloud className="size-3.5" />
                )}
                <span>
                  {migrating ? "Migrating..." : "Migrate"}
                </span>
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
