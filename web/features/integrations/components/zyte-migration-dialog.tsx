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
  ArrowRight,
  Sliders,
  FolderGit2,
  ExternalLink,
  Eye,
  EyeOff,
  Lock,
} from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Switch } from "@/components/ui/switch"
import { Label } from "@/components/ui/label"
import { Input } from "@/components/ui/input"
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

function toRepoSlug(value: string) {
  return (
    "zyte-" +
    value
      .toLowerCase()
      .replace(/[^a-z0-9-_]/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "")
  )
}

export function ZyteMigrationDialog({
  open,
  onOpenChange,
  targets,
  onSuccess,
}: ZyteMigrationDialogProps) {
  const router = useRouter()

  // Options State
  const [makeIndependent, setMakeIndependent] = useState(true)
  const [requireGithubRepo, setRequireGithubRepo] = useState(true)

  // Repository Resolution State (single project: detected on Zyte, otherwise created)
  const [detectingRepo, setDetectingRepo] = useState(false)
  const [detectedRepository, setDetectedRepository] = useState<{
    id: string
    fullName: string
  } | null>(null)
  const [unconnectedRepoName, setUnconnectedRepoName] = useState<string | null>(null)
  const [repoDetectionError, setRepoDetectionError] = useState<string | null>(null)

  // New Repository State
  const [newRepoName, setNewRepoName] = useState<string>("")
  const [newRepoPrivate, setNewRepoPrivate] = useState<boolean>(true)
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
  const willCreateRepo = makeIndependent && !isMultiple && !detectedRepository

  // Detect the repository linked on Zyte. A detected repository is used as-is,
  // otherwise a new GitHub repository is created automatically.
  useEffect(() => {
    if (!open) return

    setDetectedRepository(null)
    setUnconnectedRepoName(null)
    setRepoDetectionError(null)

    if (targets[0]?.name) {
      setNewRepoName(toRepoSlug(targets[0].name))
    }

    // Batch migrations resolve repositories per project on the server.
    if (isMultiple || !targets[0]) return

    let cancelled = false
    const target = targets[0]
    const zyteId = target.zyteProjectId || target.id

    setDetectingRepo(true)
    fetch(`/api/integrations/zyte/detect-repo?projectId=${zyteId}`)
      .then((res) => res.json())
      .then((data) => {
        if (cancelled) return
        if (data.detected) {
          if (data.isPlatformConnected && data.connectedRepositoryId) {
            setDetectedRepository({
              id: data.connectedRepositoryId,
              fullName: data.connectedRepositoryFullName || data.zyteRepository,
            })
          } else {
            setUnconnectedRepoName(data.zyteRepository || null)
            const shortName = String(data.zyteRepository || "").split("/").pop()
            if (shortName) setNewRepoName(toRepoSlug(shortName))
          }
        } else {
          setRepoDetectionError("No GitHub repository is linked to this project on Zyte.")
        }
      })
      .catch((err) => {
        if (cancelled) return
        setRepoDetectionError(err.message || "Could not check Zyte for a repository.")
      })
      .finally(() => {
        if (!cancelled) setDetectingRepo(false)
      })

    return () => {
      cancelled = true
    }
  }, [open, isMultiple, targets])

  const newRepoNameMissing = willCreateRepo && !newRepoName.trim()

  const handleStartMigration = async () => {
    if (newRepoNameMissing) {
      toast.error("Enter a name for the new GitHub repository.")
      return
    }

    setMigrating(true)
    setMigrationResults(null)
    setCurrentStep(
      isMultiple
        ? `Preparing migration for ${targets.length} projects...`
        : `Connecting to Zyte Scrapy Cloud for "${targets[0]?.name}"...`
    )

    try {
      const createNewRepo = makeIndependent && !detectedRepository
      const options = {
        makeIndependent,
        githubRepositoryId:
          !isMultiple && detectedRepository ? detectedRepository.id : undefined,
        requireGithubRepo,
        createNewRepo,
        newRepoName:
          createNewRepo && !isMultiple ? newRepoName.trim() || undefined : undefined,
        newRepoPrivate,
        newRepoDescription: createNewRepo ? `Migrated Scrapy Crawler Project from Zyte` : undefined,
        githubPat: githubPat.trim() || undefined,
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
        }),
        { spiders: 0, deployments: 0, schedules: 0, runs: 0, items: 0, logs: 0 }
      )
    : null

  const summaryTiles = aggregatedStats
    ? [
        { label: "Spiders", value: aggregatedStats.spiders.toLocaleString() },
        { label: "Deployments", value: aggregatedStats.deployments.toLocaleString() },
        { label: "Schedules", value: aggregatedStats.schedules.toLocaleString() },
        { label: "Runs", value: aggregatedStats.runs.toLocaleString() },
        { label: "Items", value: aggregatedStats.items.toLocaleString() },
        { label: "Logs", value: aggregatedStats.logs.toLocaleString() },
      ]
    : []

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="sm:max-w-lg max-h-[85vh] overflow-y-auto p-5">
        <DialogHeader className="space-y-1 pb-1">
          <div className="flex items-center gap-2">
            <Cloud className="size-4 text-primary shrink-0" />
            <DialogTitle className="text-base font-semibold">
              {isMultiple ? `Migrate ${targets.length} Projects` : "Migrate Project"}
            </DialogTitle>
          </div>
          <DialogDescription className="text-xs">
            Import this project from Zyte Scrapy Cloud into the platform.
          </DialogDescription>
        </DialogHeader>

        {/* Finished State: Compact Summary */}
        {migrationResults && aggregatedStats ? (
          <div className="space-y-4 py-1">
            <div className="flex items-start gap-2 p-3 rounded-md border border-border bg-muted/30">
              <CheckCircle2 className="size-4 text-primary shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="text-xs font-semibold text-foreground">Migration completed</p>
                <p className="text-[11px] text-muted-foreground leading-relaxed">
                  {isMultiple
                    ? `${migrationResults.length} projects were imported into this platform.`
                    : `"${migrationResults[0]?.projectName}" was imported into this platform.`}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {summaryTiles.map((tile) => (
                <div key={tile.label} className="p-2 rounded-md border border-border bg-muted/20">
                  <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
                    {tile.label}
                  </div>
                  <div className="text-sm font-semibold font-mono text-foreground">
                    {tile.value}
                  </div>
                </div>
              ))}
            </div>

            <div className="space-y-1.5">
              {migrationResults.map((res) => (
                <div
                  key={res.projectId || res.zyteProjectId}
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md border border-border text-xs"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="font-medium text-foreground truncate">{res.projectName}</span>
                    {res.githubRepositoryFullName && (
                      <a
                        href={res.repoUrl || `https://github.com/${res.githubRepositoryFullName}`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground min-w-0"
                      >
                        <FolderGit2 className="size-3 shrink-0" />
                        <span className="truncate">{res.githubRepositoryFullName}</span>
                      </a>
                    )}
                  </div>
                  {res.projectId && (
                    <Link
                      href={`/projects/${res.projectId}`}
                      onClick={handleClose}
                      className="inline-flex items-center gap-1 shrink-0 text-primary hover:underline font-medium text-xs"
                    >
                      <span>Open</span>
                      <ArrowRight className="size-3" />
                    </Link>
                  )}
                </div>
              ))}
            </div>
          </div>
        ) : (
          /* Pre-Migration State */
          <div className="space-y-4 py-1">
            {/* Target Project */}
            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-md border border-border bg-muted/30 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-medium text-foreground truncate">
                  {isMultiple ? `${targets.length} projects selected` : targets[0]?.name}
                </span>
                {!isMultiple && (
                  <Badge variant="outline" className="font-mono text-[10px] shrink-0">
                    #{targets[0]?.zyteProjectId || targets[0]?.id}
                  </Badge>
                )}
              </div>
              <Badge variant="secondary" className="text-[10px] shrink-0">
                {isMultiple ? "Batch" : "Zyte"}
              </Badge>
            </div>

            {/* Independence & Repository */}
            <div className="space-y-3 p-3 rounded-md border border-border bg-muted/20">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <Label htmlFor="make-independent-toggle" className="text-xs font-semibold cursor-pointer">
                    Make independent
                  </Label>
                  <p className="text-[11px] text-muted-foreground">
                    Run this crawler on the platform instead of Zyte.
                  </p>
                </div>
                <Switch
                  id="make-independent-toggle"
                  checked={makeIndependent}
                  onCheckedChange={setMakeIndependent}
                  className="shrink-0"
                />
              </div>

              {makeIndependent && (
                <div className="space-y-2 pt-3 border-t border-border">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-semibold flex items-center gap-1.5">
                      <FolderGit2 className="size-3 text-primary" />
                      <span>GitHub repository</span>
                    </Label>
                    {detectingRepo && <Loader2 className="size-3 animate-spin text-muted-foreground" />}
                  </div>

                  {isMultiple ? (
                    <p className="text-[11px] text-muted-foreground leading-relaxed">
                      Each project&apos;s repository is detected on Zyte. A new repository is created
                      for projects that don&apos;t have one.
                    </p>
                  ) : detectingRepo ? (
                    <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                      <Loader2 className="size-3 animate-spin shrink-0" />
                      <span>Checking Zyte for a linked repository...</span>
                    </p>
                  ) : detectedRepository ? (
                    <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md border border-border bg-background text-xs">
                      <span className="font-mono truncate text-foreground">
                        {detectedRepository.fullName}
                      </span>
                      <span className="inline-flex items-center gap-1 shrink-0 text-[10px] text-emerald-600 dark:text-emerald-400">
                        <Lock className="size-2.5" />
                        Detected
                      </span>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <p className="flex items-start gap-1.5 text-[11px] text-muted-foreground leading-relaxed">
                        <AlertCircle className="size-3 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
                        <span>
                          {unconnectedRepoName
                            ? `${unconnectedRepoName} is linked on Zyte but not connected here, so a new repository will be created.`
                            : repoDetectionError ||
                              "No repository found on Zyte, so a new one will be created."}
                        </span>
                      </p>

                      <Input
                        aria-label="New repository name"
                        value={newRepoName}
                        onChange={(e) => setNewRepoName(e.target.value)}
                        placeholder="zyte-my-project"
                        className="h-8 font-mono text-xs"
                      />

                      <div className="flex items-center justify-between">
                        <Label
                          htmlFor="new-repo-private"
                          className="text-xs text-muted-foreground cursor-pointer"
                        >
                          Private repository
                        </Label>
                        <Switch
                          id="new-repo-private"
                          checked={newRepoPrivate}
                          onCheckedChange={setNewRepoPrivate}
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* What gets imported */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] text-muted-foreground">
              <span className="inline-flex items-center gap-1"><Bug className="size-3 text-primary" />Spiders</span>
              <span className="inline-flex items-center gap-1"><Layers className="size-3 text-primary" />Deployments</span>
              <span className="inline-flex items-center gap-1"><Clock className="size-3 text-primary" />Schedules</span>
              <span className="inline-flex items-center gap-1"><Play className="size-3 text-primary" />Runs</span>
              <span className="inline-flex items-center gap-1"><Database className="size-3 text-primary" />Items</span>
              <span className="inline-flex items-center gap-1"><FileText className="size-3 text-primary" />Logs & stats</span>
            </div>

            {/* Advanced Options */}
            <details className="group rounded-md border border-border/60 bg-muted/10 p-2.5 text-xs">
              <summary className="flex items-center justify-between cursor-pointer list-none select-none font-semibold text-muted-foreground group-open:text-foreground">
                <span className="flex items-center gap-1.5 text-xs">
                  <Sliders className="size-3.5" />
                  <span>Advanced options</span>
                </span>
                <span className="text-muted-foreground text-xs group-open:rotate-180 transition-transform">
                  ▼
                </span>
              </summary>

              <div className="space-y-3 pt-3 mt-2 border-t border-border/50">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="opt-items" className="text-xs cursor-pointer font-normal text-muted-foreground">
                      Scraped items
                    </Label>
                    <Switch id="opt-items" checked={migrateItems} onCheckedChange={setMigrateItems} />
                  </div>
                  <div className="flex items-center justify-between">
                    <Label htmlFor="opt-logs" className="text-xs cursor-pointer font-normal text-muted-foreground">
                      Execution logs
                    </Label>
                    <Switch id="opt-logs" checked={migrateLogs} onCheckedChange={setMigrateLogs} />
                  </div>
                  <div className="flex items-center justify-between">
                    <Label htmlFor="opt-stats" className="text-xs cursor-pointer font-normal text-muted-foreground">
                      Scrapy stats
                    </Label>
                    <Switch id="opt-stats" checked={migrateStats} onCheckedChange={setMigrateStats} />
                  </div>
                  <div className="flex items-center justify-between">
                    <Label htmlFor="opt-schedules" className="text-xs cursor-pointer font-normal text-muted-foreground">
                      Periodic schedules
                    </Label>
                    <Switch id="opt-schedules" checked={migrateSchedules} onCheckedChange={setMigrateSchedules} />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 pt-2 border-t border-border/40">
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground font-normal">Runs limit</Label>
                    <Select value={String(runsLimit)} onValueChange={(val: string) => setRunsLimit(Number(val))}>
                      <SelectTrigger className="w-full h-8 font-mono text-xs">
                        <SelectValue placeholder="Select limit" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="20" className="text-xs">20 runs</SelectItem>
                        <SelectItem value="50" className="text-xs">50 runs</SelectItem>
                        <SelectItem value="100" className="text-xs">100 runs</SelectItem>
                        <SelectItem value="200" className="text-xs">200 runs</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground font-normal">Items per run</Label>
                    <Select value={String(itemsLimitPerRun)} onValueChange={(val: string) => setItemsLimitPerRun(Number(val))}>
                      <SelectTrigger className="w-full h-8 font-mono text-xs">
                        <SelectValue placeholder="Select limit" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="50" className="text-xs">50 items</SelectItem>
                        <SelectItem value="100" className="text-xs">100 items</SelectItem>
                        <SelectItem value="250" className="text-xs">250 items</SelectItem>
                        <SelectItem value="500" className="text-xs">500 items</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {makeIndependent && (
                  <div className="space-y-1 pt-2 border-t border-border/40">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="github-pat" className="text-xs text-muted-foreground font-normal">
                        GitHub token <span className="text-[10px]">(optional)</span>
                      </Label>
                      <a
                        href="https://github.com/settings/tokens/new?scopes=repo&description=Maakura+Zyte+Migration"
                        target="_blank"
                        rel="noreferrer"
                        className="text-[10px] text-primary hover:underline inline-flex items-center gap-0.5"
                      >
                        <span>Generate</span>
                        <ExternalLink className="size-2.5" />
                      </a>
                    </div>
                    <div className="relative">
                      <Input
                        id="github-pat"
                        type={showPat ? "text" : "password"}
                        value={githubPat}
                        onChange={(e) => setGithubPat(e.target.value)}
                        placeholder="ghp_... (only needed to create the repository)"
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
                  </div>
                )}

                <div className="flex items-center justify-between pt-2 border-t border-border/40">
                  <Label htmlFor="require-github-toggle" className="text-xs cursor-pointer font-normal text-muted-foreground">
                    Require GitHub repository
                  </Label>
                  <Switch
                    id="require-github-toggle"
                    checked={requireGithubRepo}
                    onCheckedChange={setRequireGithubRepo}
                  />
                </div>
              </div>
            </details>

            {/* Progress */}
            {migrating && (
              <div className="space-y-2 p-3 rounded-md border border-border bg-muted/30">
                <div className="flex items-center gap-2 text-xs font-medium text-foreground">
                  <Loader2 className="size-3.5 animate-spin text-primary shrink-0" />
                  <span className="truncate">{currentStep || "Processing migration..."}</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                  <div className="h-full w-2/3 animate-pulse rounded-full bg-primary" />
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Keep this dialog open while data is imported.
                </p>
              </div>
            )}
          </div>
        )}

        <DialogFooter className="pt-2">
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
                disabled={
                  migrating ||
                  targets.length === 0 ||
                  detectingRepo ||
                  newRepoNameMissing
                }
                className="gap-1.5 font-medium cursor-pointer"
              >
                {migrating ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Cloud className="size-3.5" />
                )}
                <span>{migrating ? "Migrating..." : "Migrate"}</span>
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
