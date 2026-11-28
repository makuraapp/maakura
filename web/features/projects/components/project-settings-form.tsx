"use client"

import { useState, useEffect } from "react"
import { useRouter } from "next/navigation"
import {
  KeyRound,
  Copy,
  Check,
  RefreshCw,
  Trash2,
  FolderGit2,
  AlertTriangle,
  ShieldCheck,
  Loader2,
  CheckCircle2,
  Save,
  Cloud,
  RotateCcw,
} from "lucide-react"
import { toast } from "sonner"
import { ZyteMigrationDialog } from "@/features/integrations/components/zyte-migration-dialog"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Switch } from "@/components/ui/switch"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { CopyButton } from "@/components/shared/copy-button"
import { formatDate } from "@/lib/utils"
import {
  updateProjectAction,
  deleteProjectAction,
  generateDeployTokenAction,
  revokeDeployTokenAction,
} from "../actions/project-actions"
import { getConnectedRepositoriesAction } from "@/features/settings/actions/settings-actions"
import { ConfirmDialog } from "@/components/shared/confirm-dialog"
import type { ProjectWithCounts } from "../types"

export function ProjectSettingsForm({ project }: { project: ProjectWithCounts }) {
  const router = useRouter()

  // Form State
  const [name, setName] = useState(project.name)
  const [description, setDescription] = useState(project.description || "")
  const [githubRepositoryId, setGithubRepositoryId] = useState(project.githubRepositoryId || "")
  const [branch, setBranch] = useState(project.branch || "main")
  const [autoDeploy, setAutoDeploy] = useState(project.autoDeploy !== false)
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)

  // Dialog State
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false)
  const [confirmRevokeOpen, setConfirmRevokeOpen] = useState(false)
  const [confirmRegenerateOpen, setConfirmRegenerateOpen] = useState(false)
  const [migrationOpen, setMigrationOpen] = useState(false)

  // Repositories List
  const [repositories, setRepositories] = useState<any[]>([])
  const [loadingRepos, setLoadingRepos] = useState(false)

  // Deploy Token State
  const [activeToken, setActiveToken] = useState<string | null>(null)
  const [generatingToken, setGeneratingToken] = useState(false)

  const originUrl = typeof window !== "undefined" ? window.location.origin : "http://localhost:3000"
  const webhookUrl = `${originUrl}/api/integrations/github/webhook`

  useEffect(() => {
    setLoadingRepos(true)
    getConnectedRepositoriesAction()
      .then((res) => {
        if (res.success) setRepositories(res.repositories || [])
      })
      .finally(() => setLoadingRepos(false))
  }, [])


  const handleSaveGeneral = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      const res = await updateProjectAction(project.id, {
        name: name.trim(),
        description: description.trim() || null,
        githubRepositoryId: githubRepositoryId || null,
        branch: branch.trim() || "main",
        autoDeploy,
      })

      if (!res.success) {
        toast.error(res.error || "Failed to update project")
      } else {
        toast.success("Project updated successfully")
        router.refresh()
      }
    } catch {
      toast.error("Failed to update project")
    } finally {
      setSaving(false)
    }
  }

  const handleConfirmGenerateToken = async () => {
    setGeneratingToken(true)
    try {
      const res = await generateDeployTokenAction(project.id)
      if (res.success && res.rawToken) {
        setActiveToken(res.rawToken)
        toast.success("New deployment token generated! Copy it now.")
        router.refresh()
      } else {
        toast.error(res.error || "Failed to generate token")
      }
    } catch {
      toast.error("Failed to generate token")
    } finally {
      setGeneratingToken(false)
      setConfirmRegenerateOpen(false)
    }
  }

  const handleGenerateTokenClick = () => {
    if (project.hasDeployToken) {
      setConfirmRegenerateOpen(true)
    } else {
      handleConfirmGenerateToken()
    }
  }

  const handleConfirmRevokeToken = async () => {
    try {
      const res = await revokeDeployTokenAction(project.id)
      if (res.success) {
        setActiveToken(null)
        toast.success("Deployment token revoked")
        router.refresh()
      } else {
        toast.error(res.error || "Failed to revoke token")
      }
    } catch {
      toast.error("Failed to revoke token")
    } finally {
      setConfirmRevokeOpen(false)
    }
  }

  const handleConfirmDeleteProject = async () => {
    setDeleting(true)
    try {
      const res = await deleteProjectAction(project.id)
      if (res.success) {
        toast.success("Project deleted")
        router.push("/projects")
        router.refresh()
      } else {
        toast.error(res.error || "Failed to delete project")
      }
    } catch {
      toast.error("Failed to delete project")
    } finally {
      setDeleting(false)
      setConfirmDeleteOpen(false)
    }
  }

  return (
    <div className="space-y-8 w-full">
      {/* 1. General & Source Settings */}
      <Card className="w-full">
        <form onSubmit={handleSaveGeneral}>
          <CardHeader>
            <CardTitle>Project Details & Source</CardTitle>
            <CardDescription>
              Configure project identity, connected GitHub monorepo, and branch settings.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="space-y-2">
              <label className="text-xs font-semibold text-foreground block">
                Project Name <span className="text-destructive">*</span>
              </label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. News Scraper"
                required
              />
            </div>

            <div className="space-y-2">
              <label className="text-xs font-semibold text-foreground block">
                Description
              </label>
              <Textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Brief summary of what this project crawls..."
                rows={2}
              />
            </div>

            {/* GitHub Monorepo Association */}
            <div className="space-y-2 pt-3 border-t border-border">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-foreground">
                  Connected GitHub Repository
                </label>
                {project.githubRepositoryFullName && (
                  <Badge variant="success">
                    <CheckCircle2 className="size-3" />
                    <span>Connected</span>
                  </Badge>
                )}
              </div>

              {loadingRepos ? (
                <div className="flex items-center gap-2 p-3 rounded-md border border-border text-xs text-muted-foreground">
                  <Loader2 className="size-3.5 animate-spin" />
                  <span>Loading GitHub repositories...</span>
                </div>
              ) : (
                <Select
                  value={githubRepositoryId || "__none__"}
                  onValueChange={(val: any) => setGithubRepositoryId(val === "__none__" ? "" : val)}
                >
                  <SelectTrigger className="w-full h-10 font-mono text-xs">
                    <SelectValue placeholder="Select repository" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__" className="font-mono text-xs text-muted-foreground">
                      -- Disconnected (No GitHub Repository) --
                    </SelectItem>
                    {repositories.map((r) => (
                      <SelectItem key={r.id} value={r.id} className="font-mono text-xs">
                        {r.fullName} ({r.defaultBranch})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              <p className="text-xs text-muted-foreground leading-relaxed">
                The monorepo containing <code className="font-mono">crawlers/</code> and shared <code className="font-mono">core/</code> code.
              </p>
            </div>

            {/* Branch & Auto Deploy */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 pt-1">
              <div className="space-y-2">
                <label className="text-xs font-semibold text-foreground block">
                  Target Branch
                </label>
                <Input
                  value={branch}
                  onChange={(e) => setBranch(e.target.value)}
                  placeholder="main"
                  className="font-mono"
                />
              </div>

              <div className="space-y-2">
                <label className="text-xs font-semibold text-foreground block">
                  Auto Deploy on Push
                </label>
                <div className="flex items-center justify-between h-10 px-3 rounded-md border border-border bg-muted/20">
                  <span className="text-xs text-muted-foreground">Automatically build on git push</span>
                  <Switch
                    checked={autoDeploy}
                    onCheckedChange={setAutoDeploy}
                    aria-label="Auto Deploy on Push"
                  />
                </div>
              </div>
            </div>

            <div className="pt-3">
              <Button type="submit" size="sm" disabled={saving} className="gap-2 font-medium cursor-pointer">
                {saving && <Loader2 className="size-3.5 animate-spin" />}
                <span>Save Project Settings</span>
              </Button>
            </div>
          </CardContent>
        </form>
      </Card>

      {/* 2. GitHub Webhook Configuration */}
      <Card className="w-full">
        <CardHeader>
          <div className="flex items-start gap-2.5">
            <FolderGit2 className="size-5 text-primary shrink-0 mt-0.5" />
            <div>
              <CardTitle>GitHub Webhook</CardTitle>
              <CardDescription className="mt-0.5">
                When configured, push events to your monorepo automatically build and deploy affected crawlers.
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between p-3 rounded-sm border border-border bg-card text-xs font-mono">
              <div className="flex flex-col gap-0.5">
                <span className="text-muted-foreground text-xs">Webhook Payload URL:</span>
                <strong className="text-foreground text-xs">{webhookUrl}</strong>
              </div>
              <CopyButton value={webhookUrl} label="Webhook URL copied" />
            </div>
            <p className="text-xs text-muted-foreground">
              Configure this in your GitHub App settings or repository webhooks with Content Type <code className="font-mono">application/json</code>.
            </p>
          </div>
        </CardContent>
      </Card>

      {/* 3. Manual Deploy Token (CI/CD Fallback) */}
      <Card className="w-full">
        <CardHeader>
          <div className="flex items-start gap-2.5">
            <KeyRound className="size-5 text-primary shrink-0 mt-0.5" />
            <div>
              <CardTitle>Deployment Token (CI/CD Fallback)</CardTitle>
              <CardDescription className="mt-0.5">
                Bearer token authentication for external CI/CD pipelines to trigger deployments via REST API.
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {activeToken && (
            <div className="p-4 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-foreground space-y-2">
              <div className="flex items-center gap-2 text-xs font-bold text-emerald-600 dark:text-emerald-400">
                <ShieldCheck className="size-4" />
                <span>New Deployment Token Generated</span>
              </div>
              <div className="flex items-center gap-2 p-2.5 rounded-md bg-background/80 border border-border font-mono text-xs select-all">
                <span className="truncate flex-1 font-bold text-foreground">{activeToken}</span>
                <CopyButton value={activeToken} label="Deploy token copied!" />
              </div>
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-sm border border-border bg-muted/20">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-foreground">Token:</span>
                {project.hasDeployToken ? (
                  <Badge variant="muted" className="font-mono">
                    {project.deployTokenPrefix || "Active"}
                  </Badge>
                ) : (
                  <span className="text-xs text-muted-foreground">None generated</span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <Button
                variant={project.hasDeployToken ? "outline" : "default"}
                size="sm"
                type="button"
                disabled={generatingToken}
                onClick={handleGenerateTokenClick}
                className="gap-1.5 font-medium cursor-pointer"
              >
                {generatingToken ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="size-3.5" />
                )}
                <span>{project.hasDeployToken ? "Regenerate Token" : "Generate Token"}</span>
              </Button>
              {project.hasDeployToken && (
                <Button
                  variant="ghost"
                  size="sm"
                  type="button"
                  onClick={() => setConfirmRevokeOpen(true)}
                  className="text-muted-foreground hover:text-destructive cursor-pointer"
                >
                  Revoke
                </Button>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 3b. Zyte Cloud Migration (if project is still linked to Zyte Cloud) */}
      {project.provider === "zyte" && (
        <Card className="border-border/70 w-full shadow-xs">
          <CardHeader>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Cloud className="size-4 text-primary" />
                <CardTitle>Zyte Scrapy Cloud Migration</CardTitle>
              </div>
              <Badge variant="warning" className="font-mono text-xs">
                Linked to Zyte Cloud
              </Badge>
            </div>
            <CardDescription>
              Migrate spiders, build deployments, periodic cron schedules, historical crawl runs, and egg bundles into platform database to make your project completely independent.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-md bg-muted/30 border border-border">
              <div className="space-y-1">
                <div className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                  <Cloud className="size-3.5 text-primary" />
                  <span>Migrate and Decouple Project</span>
                </div>
                <p className="text-xs text-muted-foreground">
                  Migrates all crawler definitions, schedules, execution logs, item datasets, and unpacks the Scrapy code package to run self-hosted without ongoing Zyte dependency.
                </p>
              </div>
              <Button
                type="button"
                onClick={() => setMigrationOpen(true)}
                className="gap-1.5 font-medium cursor-pointer shrink-0"
              >
                <RotateCcw className="size-3.5" />
                <span>Migrate from Zyte</span>
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* 4. Danger Zone */}
      <Card className="border-destructive/30 w-full">
        <CardHeader>
          <div className="flex items-center gap-2 text-destructive">
            <AlertTriangle className="size-4" />
            <CardTitle className="text-destructive">Danger Zone</CardTitle>
          </div>
          <CardDescription>
            Permanently delete this project and cascade delete all its assigned crawlers, deployments, and crawl runs.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button
            variant="destructive"
            size="sm"
            type="button"
            onClick={() => setConfirmDeleteOpen(true)}
            disabled={deleting}
            className="gap-2 font-medium cursor-pointer"
          >
            {deleting && <Loader2 className="size-3.5 animate-spin" />}
            <Trash2 className="size-4" />
            <span>Delete Project</span>
          </Button>
        </CardContent>
      </Card>

      {/* Regenerate Token Confirmation Dialog */}
      <ConfirmDialog
        open={confirmRegenerateOpen}
        onOpenChange={setConfirmRegenerateOpen}
        title="Regenerate Deployment Token"
        description="Regenerating this deployment token will immediately invalidate any previous token. Any CI/CD pipelines or deployment hooks using the old token will fail until updated."
        confirmText="Regenerate Token"
        variant="default"
        loading={generatingToken}
        onConfirm={handleConfirmGenerateToken}
      />

      {/* Revoke Token Confirmation Dialog */}
      <ConfirmDialog
        open={confirmRevokeOpen}
        onOpenChange={setConfirmRevokeOpen}
        title="Revoke Deployment Token"
        description="Are you sure you want to revoke this deployment token? Any webhook requests or external deployments using this token will be rejected immediately."
        confirmText="Revoke Token"
        variant="destructive"
        onConfirm={handleConfirmRevokeToken}
      />

      {/* Delete Project Confirmation Dialog */}
      <ConfirmDialog
        open={confirmDeleteOpen}
        onOpenChange={setConfirmDeleteOpen}
        title="Delete Project"
        description={`Are you sure you want to delete project "${project.name}"? This action will permanently remove all spiders, deployments, schedules, and crawl run histories associated with this project.`}
        confirmText="Delete Project"
        variant="destructive"
        loading={deleting}
        onConfirm={handleConfirmDeleteProject}
      />

      {/* Zyte Migration Dialog */}
      {(project.provider === "zyte" || project.zyteProjectId) && (
        <ZyteMigrationDialog
          open={migrationOpen}
          onOpenChange={setMigrationOpen}
          targets={[
            {
              id: project.zyteProjectId || project.id,
              name: project.name,
              zyteProjectId: project.zyteProjectId,
              platformProjectId: project.id,
              isImported: true,
            },
          ]}
          onSuccess={() => router.refresh()}
        />
      )}
    </div>
  )
}
