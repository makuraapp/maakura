"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import {
  Cloud,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Loader2,
  Save,
  ExternalLink,
  ShieldCheck,
  FolderGit2,
  ArrowUpRight,
  Download,
  Trash2,
  RotateCcw,
  Plus,
  Edit2,
  Building2,
  KeyRound,
  Mail,
  Info,
} from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { PasswordInput } from "@/components/ui/password-input"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { ConfirmDialog } from "@/components/shared/confirm-dialog"
import { tableShell } from "@/lib/ui-classes"
import { deleteProjectAction } from "@/features/projects/actions/project-actions"
import type { ZyteProjectV2 } from "@/lib/zyte/client"
import type { ZyteAccountSummary, ZyteAccountConfig } from "@/lib/settings"
import { PageHeader } from "@/components/layout/page-header"
import { ZyteMigrationDialog, type ZyteMigrationTarget } from "./zyte-migration-dialog"

interface PlatformProjectSummary {
  id: string
  name: string
  zyteProjectId: string | null
}

interface ZyteIntegrationViewProps {
  initialAccounts?: ZyteAccountSummary[]
  initialProjects?: ZyteProjectV2[]
  initialPlatformProjects?: PlatformProjectSummary[]
  canManage?: boolean
}

export function ZyteIntegrationView({
  initialAccounts = [],
  initialProjects = [],
  initialPlatformProjects = [],
  canManage = true,
}: ZyteIntegrationViewProps) {
  const router = useRouter()

  const [accounts, setAccounts] = useState<ZyteAccountSummary[]>(initialAccounts)
  const [projects, setProjects] = useState<ZyteProjectV2[]>(initialProjects)
  const [platformProjects, setPlatformProjects] = useState<PlatformProjectSummary[]>(initialPlatformProjects)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())

  // Modal State for Add / Edit Account
  const [modalOpen, setModalOpen] = useState(false)
  const [editingAccountId, setEditingAccountId] = useState<string | null>(null)
  const [accountName, setAccountName] = useState("")
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [apiKey, setApiKey] = useState("")
  const [organizationId, setOrganizationId] = useState("")
  const [savingAccount, setSavingAccount] = useState(false)
  const [testingAccount, setTestingAccount] = useState(false)
  const [testResult, setTestResult] = useState<{ success: boolean; message: string } | null>(null)

  // Account Delete State
  const [accountToDelete, setAccountToDelete] = useState<ZyteAccountSummary | null>(null)
  const [deletingAccount, setDeletingAccount] = useState(false)

  // Project Actions State
  const [importing, setImporting] = useState(false)
  const [resyncingId, setResyncingId] = useState<string | null>(null)
  const [projectToDelete, setProjectToDelete] = useState<{ platformId: string; name: string } | null>(null)
  const [deletingProject, setDeletingProject] = useState(false)

  // Migration Dialog State
  const [migrationOpen, setMigrationOpen] = useState(false)
  const [migrationTargets, setMigrationTargets] = useState<ZyteMigrationTarget[]>([])

  const handleOpenMigrateModal = (target: ZyteMigrationTarget) => {
    setMigrationTargets([target])
    setMigrationOpen(true)
  }

  const handleOpenMigrateSelectedModal = () => {
    const targets: ZyteMigrationTarget[] = []
    selectedIds.forEach((id) => {
      const proj = projects.find((p) => String(p.id) === id)
      const existing = platformProjectMap.get(id)
      targets.push({
        id,
        name: proj?.name || `Project ${id}`,
        zyteProjectId: id,
        platformProjectId: existing?.id,
        isImported: Boolean(existing),
      })
    })
    if (targets.length === 0) {
      toast.info("Please select at least one project to migrate")
      return
    }
    setMigrationTargets(targets)
    setMigrationOpen(true)
  }

  const handleMigrationSuccess = async () => {
    await refreshPlatformProjects()
    setSelectedIds(new Set())
    router.refresh()
  }

  // Map of zyte_project_id -> platform project
  const platformProjectMap = new Map<string, PlatformProjectSummary>()
  platformProjects.forEach((p) => {
    if (p.zyteProjectId) {
      platformProjectMap.set(String(p.zyteProjectId), p)
    }
  })

  // Open modal for new account
  const handleOpenAddModal = () => {
    setEditingAccountId(null)
    setAccountName("")
    setEmail("")
    setPassword("")
    setApiKey("")
    setOrganizationId("")
    setTestResult(null)
    setModalOpen(true)
  }

  // Open modal for editing account
  const handleOpenEditModal = (acc: ZyteAccountSummary) => {
    setEditingAccountId(acc.id)
    setAccountName(acc.name || "")
    setEmail(acc.email || "")
    setPassword("") // keep blank unless replacing
    setApiKey("") // keep blank unless replacing
    setOrganizationId(acc.organizationId || "")
    setTestResult(null)
    setModalOpen(true)
  }

  // Test account credentials inside dialog
  const handleTestInModal = async () => {
    setTestingAccount(true)
    setTestResult(null)
    try {
      const res = await fetch("/api/integrations/zyte/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim() || undefined,
          password: password.trim() || undefined,
          apiKey: apiKey.trim() || undefined,
        }),
      })
      const data = await res.json()
      setTestResult({
        success: data.success,
        message: data.message || (data.success ? "Connection verified!" : data.error || "Connection failed"),
      })
      if (data.success) {
        toast.success("Zyte connection verified!")
        if (data.projects && data.projects.length > 0) {
          setProjects(data.projects)
        }
      } else {
        toast.error(data.message || data.error || "Connection test failed")
      }
    } catch (err: any) {
      setTestResult({
        success: false,
        message: err.message || "Network error while connecting to Zyte",
      })
      toast.error("Network error while connecting to Zyte")
    } finally {
      setTestingAccount(false)
    }
  }

  // Save / Update account
  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault()
    setSavingAccount(true)
    try {
      const res = await fetch("/api/integrations/zyte/accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: editingAccountId || undefined,
          name: accountName.trim() || undefined,
          email: email.trim() || undefined,
          password: password.trim() || undefined,
          apiKey: apiKey.trim() || undefined,
          organizationId: organizationId.trim() || undefined,
        }),
      })

      const data = await res.json()
      if (data.success) {
        toast.success(editingAccountId ? "Zyte account updated!" : "Zyte account added!")
        if (data.accounts) setAccounts(data.accounts)
        if (data.projects && data.projects.length > 0) setProjects(data.projects)
        setModalOpen(false)
        router.refresh()
      } else {
        toast.error(data.error || "Failed to save Zyte account")
      }
    } catch (err: any) {
      toast.error(err.message || "Error saving Zyte account")
    } finally {
      setSavingAccount(false)
    }
  }

  // Delete account and cascade delete all projects
  const handleDeleteAccount = async () => {
    if (!accountToDelete) return
    setDeletingAccount(true)
    try {
      const res = await fetch(`/api/integrations/zyte/accounts?id=${encodeURIComponent(accountToDelete.id)}`, {
        method: "DELETE",
      })
      const data = await res.json()
      if (data.success) {
        toast.success(data.message || `Account deleted and removed associated projects`)
        if (data.accounts) setAccounts(data.accounts)
        // Clear or refresh platform projects
        setPlatformProjects([])
        setProjects([])
        setAccountToDelete(null)
        router.refresh()
      } else {
        toast.error(data.error || "Failed to delete account")
      }
    } catch (err: any) {
      toast.error(err.message || "Error deleting account")
    } finally {
      setDeletingAccount(false)
    }
  }

  // Refresh platform projects
  const refreshPlatformProjects = async () => {
    try {
      const res = await fetch("/api/projects")
      if (res.ok) {
        const data = await res.json()
        const zyteProjs: PlatformProjectSummary[] = (data.data || data || [])
          .filter((p: any) => p.zyteProjectId || p.provider === "zyte")
          .map((p: any) => ({
            id: p.id,
            name: p.name,
            zyteProjectId: p.zyteProjectId ? String(p.zyteProjectId) : null,
          }))
        setPlatformProjects(zyteProjs)
      }
    } catch { }
  }

  const toggleSelectProject = (zyteId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(zyteId)) next.delete(zyteId)
      else next.add(zyteId)
      return next
    })
  }

  const toggleSelectAll = () => {
    const unimportedZyteIds = projects
      .filter((p) => !platformProjectMap.has(String(p.id)))
      .map((p) => String(p.id))

    if (selectedIds.size === unimportedZyteIds.length && unimportedZyteIds.length > 0) {
      setSelectedIds(new Set())
    } else {
      setSelectedIds(new Set(unimportedZyteIds))
    }
  }

  const handleImportSelected = async (targetIds?: string[]) => {
    const idsToImport = targetIds || Array.from(selectedIds)
    if (idsToImport.length === 0) {
      toast.info("Please select at least one project to import")
      return
    }

    setImporting(true)
    try {
      const res = await fetch("/api/integrations/zyte/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectIds: idsToImport }),
      })
      const data = await res.json()
      if (data.success) {
        toast.success(`Imported ${data.projectsCount} project(s) and ${data.spidersCount} spider(s)!`)
        setSelectedIds(new Set())
        await refreshPlatformProjects()
        router.refresh()
      } else {
        toast.error(data.error || "Failed to import selected Zyte projects")
      }
    } catch (err: any) {
      toast.error(err.message || "Error importing Zyte projects")
    } finally {
      setImporting(false)
    }
  }

  const handleResyncSpiders = async (platformProjectId: string, projectName: string) => {
    setResyncingId(platformProjectId)
    try {
      const res = await fetch("/api/integrations/zyte/sync-project", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId: platformProjectId }),
      })
      const data = await res.json()
      if (data.success) {
        toast.success(`Resynced ${data.spidersCount} spider(s) for "${projectName}"!`)
      } else {
        toast.error(data.error || "Failed to resync spiders")
      }
    } catch (err: any) {
      toast.error(err.message || "Error resyncing spiders")
    } finally {
      setResyncingId(null)
    }
  }

  const handleDeleteProjectFromPlatform = async () => {
    if (!projectToDelete) return
    setDeletingProject(true)
    try {
      const res = await deleteProjectAction(projectToDelete.platformId)
      if (res.success) {
        toast.success(`Removed "${projectToDelete.name}" from platform database`)
        setPlatformProjects((prev) => prev.filter((p) => p.id !== projectToDelete.platformId))
        router.refresh()
      } else {
        toast.error(res.error || "Failed to remove project")
      }
    } catch (err: any) {
      toast.error(err.message || "Error removing project")
    } finally {
      setDeletingProject(false)
      setProjectToDelete(null)
    }
  }

  const unimportedCount = projects.filter((p) => !platformProjectMap.has(String(p.id))).length

  return (
    <div className="space-y-6 w-full">
      {/* Page Header with Add Account Button */}
      <PageHeader
        title="Zyte Scrapy Cloud Integration"
        description="Connect and manage your Zyte accounts to run spiders on Scrapy Cloud, stream real-time logs, inspect stats, and download scraped items."
        actions={
          canManage !== false && (
            <Button
              size="sm"
              onClick={handleOpenAddModal}
              className="gap-1.5 font-medium cursor-pointer"
            >
              <Plus className="size-4" />
              <span>Add Account</span>
            </Button>
          )
        }
      />

      {/* No Accounts Configured: Info State (NO duplicate button in middle) */}
      {accounts.length === 0 ? (
        <Card className="border-border/60 bg-muted/20 w-full rounded-sm">
          <CardContent className="pt-6 pb-6">
            <div className="space-y-2">
              <div className="flex items-center gap-2.5">
                <Cloud className="size-5 text-primary shrink-0" />
                <h3 className="text-base font-bold text-foreground tracking-tight">
                  No Zyte Accounts Configured
                </h3>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed max-w-2xl">
                Connect your Zyte Scrapy Cloud account using the <strong>&quot;Add Account&quot;</strong> button in the top header. You can provide your account login (for automated token refresh and project discovery) and your 32-character Scrapy Cloud API key to run crawlers.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 text-xs">
                <div className="p-3 rounded-md bg-card border border-border">
                  <strong className="text-foreground block mb-0.5">1. Add Credentials</strong>
                  <span className="text-muted-foreground text-xs">
                    Enter your Zyte email and password or 32-character Scrapy Cloud API key.
                  </span>
                </div>
                <div className="p-3 rounded-md bg-card border border-border">
                  <strong className="text-foreground block mb-0.5">2. Discover & Import</strong>
                  <span className="text-muted-foreground text-xs">
                    Your cloud projects and spiders will be automatically discovered and listed.
                  </span>
                </div>
                <div className="p-3 rounded-md bg-card border border-border">
                  <strong className="text-foreground block mb-0.5">3. Run & Monitor</strong>
                  <span className="text-muted-foreground text-xs">
                    Trigger cloud crawl runs, stream live logs, inspect stats, and view output items.
                  </span>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      ) : (
        /* Configured Accounts List */
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-foreground flex items-center gap-2">
              <Building2 className="size-4 text-primary" />
              <span>Connected Zyte Accounts ({accounts.length})</span>
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {accounts.map((acc) => (
              <Card key={acc.id} className="border-border/70 shadow-xs hover:border-border transition-colors">
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <Cloud className="size-4 text-primary shrink-0" />
                        <CardTitle className="text-sm font-semibold truncate">
                          {acc.name}
                        </CardTitle>
                      </div>
                      {acc.email && (
                        <CardDescription className="text-xs flex items-center gap-1.5 text-muted-foreground truncate">
                          <Mail className="size-3 shrink-0" />
                          <span className="truncate">{acc.email}</span>
                        </CardDescription>
                      )}
                    </div>

                    <div className="shrink-0">
                      {acc.configured ? (
                        <Badge variant="success" className="text-xs gap-1 px-2 py-0.5 font-medium">
                          <CheckCircle2 className="size-3" />
                          Active
                        </Badge>
                      ) : (
                        <Badge variant="warning" className="text-xs gap-1 px-2 py-0.5 font-medium">
                          <AlertCircle className="size-3" />
                          Incomplete
                        </Badge>
                      )}
                    </div>
                  </div>
                </CardHeader>

                <CardContent className="space-y-4 pt-0">
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div className="space-y-1">
                      <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider block">
                        Organization ID
                      </span>
                      <span className="font-mono text-xs font-semibold text-foreground block">
                        {acc.organizationId ? `#${acc.organizationId}` : "Auto-detected"}
                      </span>
                    </div>

                    <div className="space-y-1">
                      <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider block">
                        Authentication
                      </span>
                      <span className="font-mono text-xs text-foreground block truncate">
                        {acc.apiKeyMasked || (acc.hasPassword ? "Password / SSO" : "Not configured")}
                      </span>
                    </div>
                  </div>

                  {canManage !== false && (
                    <div className="flex items-center justify-end gap-2.5 pt-1">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleOpenEditModal(acc)}
                        className="gap-1.5 text-xs h-8 px-3 cursor-pointer"
                      >
                        <Edit2 className="size-3" />
                        <span>Edit</span>
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setAccountToDelete(acc)}
                        className="gap-1.5 text-xs h-8 px-3 text-destructive hover:bg-destructive/10 cursor-pointer"
                      >
                        <Trash2 className="size-3.5" />
                        <span>Delete</span>
                      </Button>
                    </div>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      )}

      {/* Discovered Zyte Projects Table */}
      {projects.length > 0 && (
        <Card className="border-border/60 shadow-xs w-full rounded-sm">
          <CardHeader className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 space-y-0 pb-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <FolderGit2 className="size-5 text-primary shrink-0" />
                <CardTitle className="text-base font-semibold">
                  Zyte Cloud Projects ({projects.length})
                </CardTitle>
              </div>
              <CardDescription className="text-xs">
                Select projects to import into your platform control plane.
              </CardDescription>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              {canManage !== false && (
                <Button
                  size="sm"
                  onClick={handleOpenMigrateSelectedModal}
                  disabled={selectedIds.size === 0}
                  className="gap-1.5 cursor-pointer text-xs font-medium"
                  title="Migrate selected projects"
                >
                  <Download className="size-3.5" />
                  <span>Migrate Selected {selectedIds.size > 0 ? `(${selectedIds.size})` : ""}</span>
                </Button>
              )}
            </div>
          </CardHeader>
          <CardContent className="p-0">
            <div className={`${tableShell} border-x-0 border-b-0 rounded-none w-full`}>
              <div className="overflow-x-auto w-full">
                <table className="w-full text-sm text-left">
                  <thead className="bg-muted/40 text-muted-foreground font-semibold border-b border-border">
                    <tr>
                      <th className="px-4 py-3.5 w-10 text-center">
                        <input
                          type="checkbox"
                          checked={
                            unimportedCount > 0 && selectedIds.size === unimportedCount
                          }
                          onChange={toggleSelectAll}
                          disabled={unimportedCount === 0}
                          className="rounded border-border text-primary cursor-pointer size-4 align-middle"
                          aria-label="Select all unimported projects"
                          title={unimportedCount > 0 ? "Select all unimported projects" : "All projects imported"}
                        />
                      </th>
                      <th className="px-4 py-3.5">Project Name</th>
                      <th className="px-4 py-3.5">Zyte Project ID</th>
                      <th className="px-4 py-3.5">Version</th>
                      <th className="px-4 py-3.5">Organization</th>
                      <th className="px-4 py-3.5">Status</th>
                      <th className="px-4 py-3.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {projects.map((proj) => {
                      const zyteId = String(proj.id)
                      const existingPlatformProject = platformProjectMap.get(zyteId)
                      const isImported = Boolean(existingPlatformProject)
                      const isSelected = selectedIds.has(zyteId)

                      return (
                        <tr
                          key={proj.id}
                          className={`hover:bg-muted/30 transition-colors ${
                            isSelected ? "bg-primary/5" : ""
                          }`}
                        >
                          <td className="px-4 py-3.5 text-center">
                            {!isImported ? (
                              <input
                                type="checkbox"
                                checked={isSelected}
                                onChange={() => toggleSelectProject(zyteId)}
                                className="rounded border-border text-primary cursor-pointer size-4"
                                aria-label={`Select ${proj.name}`}
                              />
                            ) : (
                              <span className="text-muted-foreground/40 text-xs">—</span>
                            )}
                          </td>

                          <td className="px-4 py-3.5 font-semibold text-foreground">
                            {isImported ? (
                              <Link
                                href={`/projects/${existingPlatformProject?.id}`}
                                className="hover:underline flex items-center gap-1.5 text-primary"
                              >
                                <span>{proj.name}</span>
                                <ArrowUpRight className="size-3 opacity-70" />
                              </Link>
                            ) : (
                              <span>{proj.name}</span>
                            )}
                          </td>

                          <td className="px-4 py-3.5 font-mono text-xs text-muted-foreground">
                            {proj.id}
                          </td>

                          <td className="px-4 py-3.5">
                            {proj.version ? (
                              <Badge variant="outline" className="font-mono text-xs">
                                {proj.version}
                              </Badge>
                            ) : (
                              <span className="text-xs text-muted-foreground">—</span>
                            )}
                          </td>

                          <td className="px-4 py-3.5 text-xs text-muted-foreground">
                            {proj.organization_name || proj.organization || "—"}
                          </td>

                          <td className="px-4 py-3.5">
                            {isImported ? (
                              <Badge variant="success" className="gap-1 text-xs">
                                <CheckCircle2 className="size-3" />
                                <span>Imported</span>
                              </Badge>
                            ) : (
                              <Badge variant="secondary" className="text-xs text-muted-foreground">
                                Not Imported
                              </Badge>
                            )}
                          </td>

                          <td className="px-4 py-3.5 text-right">
                            <div className="flex items-center justify-end gap-2">
                              {canManage !== false ? (
                                isImported && existingPlatformProject ? (
                                  <>
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      onClick={() =>
                                        handleOpenMigrateModal({
                                          id: zyteId,
                                          name: proj.name,
                                          zyteProjectId: zyteId,
                                          platformProjectId: existingPlatformProject.id,
                                          isImported: true,
                                        })
                                      }
                                      className="gap-1 text-xs cursor-pointer h-8 px-2.5 font-medium"
                                      title="Migrate / refresh project data from Zyte"
                                    >
                                      <RotateCcw className="size-3 text-muted-foreground" />
                                      <span>Migrate</span>
                                    </Button>

                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      onClick={() =>
                                        setProjectToDelete({
                                          platformId: existingPlatformProject.id,
                                          name: existingPlatformProject.name,
                                        })
                                      }
                                      className="text-destructive hover:bg-destructive/10 cursor-pointer h-8 px-2.5 gap-1 text-xs"
                                      title="Delete from Platform"
                                    >
                                      <Trash2 className="size-3.5" />
                                      <span className="hidden md:inline">Delete</span>
                                    </Button>
                                  </>
                                ) : (
                                  <Button
                                    size="sm"
                                    onClick={() =>
                                      handleOpenMigrateModal({
                                        id: zyteId,
                                        name: proj.name,
                                        zyteProjectId: zyteId,
                                        isImported: false,
                                      })
                                    }
                                    className="gap-1.5 text-xs cursor-pointer h-8 px-3 font-medium"
                                    title="Migrate project from Zyte"
                                  >
                                    <Download className="size-3" />
                                    <span>Migrate</span>
                                  </Button>
                                )
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Add / Edit Zyte Account Dialog */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="sm:max-w-lg max-h-[85vh] overflow-y-auto">
          <form onSubmit={handleSaveAccount}>
            <DialogHeader className="space-y-1 pb-1">
              <div className="flex items-center gap-2">
                <Cloud className="size-4 text-primary shrink-0" />
                <DialogTitle className="text-base font-semibold">
                  {editingAccountId ? "Edit Zyte Account" : "Add Zyte Account"}
                </DialogTitle>
              </div>
              <DialogDescription className="text-xs">
                Configure your Zyte Scrapy Cloud credentials for automatic token refresh and spider management.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-5 py-4">
              {/* Test Connection Banner inside Dialog */}
              {testResult && (
                <div
                  className={`p-3.5 rounded-md border text-xs flex items-start gap-3 ${
                    testResult.success
                      ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-300"
                      : "bg-destructive/10 border-destructive/30 text-destructive dark:text-red-400"
                  }`}
                >
                  {testResult.success ? (
                    <CheckCircle2 className="size-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <AlertCircle className="size-4 shrink-0 mt-0.5" />
                  )}
                  <div className="space-y-0.5">
                    <span className="font-semibold block">{testResult.success ? "Connection Successful" : "Connection Failed"}</span>
                    <span className="opacity-90 leading-relaxed block">{testResult.message}</span>
                  </div>
                </div>
              )}

              {/* Account Label */}
              <div className="space-y-2">
                <label className="text-xs font-semibold text-foreground block">
                  Account Name / Label
                </label>
                <Input
                  value={accountName}
                  onChange={(e) => setAccountName(e.target.value)}
                  placeholder="e.g. Primary Organization Account"
                  className="text-xs h-9"
                />
              </div>

              {/* Email & Password */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-xs font-semibold text-foreground block">
                    Zyte Account Email
                  </label>
                  <Input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="user@example.com"
                    className="text-xs h-9"
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-semibold text-foreground block">
                    Password
                  </label>
                  <PasswordInput
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={editingAccountId ? "•••••••• (Unchanged)" : "Zyte password"}
                    className="text-xs h-9"
                  />
                </div>
              </div>

              {/* Scrapy Cloud API Key */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-foreground">
                    Scrapy Cloud API Key
                  </label>
                  <a
                    href="https://app.zyte.com/account/apikey"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-primary hover:underline inline-flex items-center gap-1"
                  >
                    <span>Get Key</span>
                    <ExternalLink className="size-3" />
                  </a>
                </div>
                <PasswordInput
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder={editingAccountId ? "•••••••••••••••••••• (Unchanged)" : "32-character API key"}
                  className="text-xs h-9"
                />
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Used for basic auth execution against Zyte Scrapy Cloud run & storage APIs.
                </p>
              </div>

              {/* Organization ID */}
              <div className="space-y-2">
                <label className="text-xs font-semibold text-foreground block">
                  Organization ID (Optional)
                </label>
                <Input
                  value={organizationId}
                  onChange={(e) => setOrganizationId(e.target.value)}
                  placeholder="Auto-detected during login, or enter e.g. 12345"
                  className="font-mono text-xs h-9"
                />
              </div>
            </div>

            <DialogFooter className="flex items-center justify-between gap-3 pt-3 sm:justify-between">
              {canManage !== false && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleTestInModal}
                  disabled={testingAccount || (!apiKey.trim() && (!email.trim() || !password.trim()))}
                  className="gap-1.5 cursor-pointer"
                >
                  {testingAccount ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
                  <span>Test Connection</span>
                </Button>
              )}

              <div className="flex items-center gap-3">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setModalOpen(false)}
                  disabled={savingAccount}
                  className="cursor-pointer"
                >
                  Cancel
                </Button>
                {canManage !== false && (
                  <Button
                    type="submit"
                    size="sm"
                    disabled={savingAccount || (!apiKey.trim() && !email.trim())}
                    className="gap-1.5 font-medium cursor-pointer"
                  >
                    {savingAccount && <Loader2 className="size-3.5 animate-spin" />}
                    <span>{editingAccountId ? "Save Changes" : "Add Account"}</span>
                  </Button>
                )}
              </div>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Account Confirmation Dialog */}
      <ConfirmDialog
        open={Boolean(accountToDelete)}
        onOpenChange={(open) => !open && setAccountToDelete(null)}
        title={`Delete "${accountToDelete?.name}" Account?`}
        description="WARNING: Deleting this Zyte account will permanently delete all associated projects, imported spiders, schedules, and crawl logs from this platform database."
        confirmText="Delete Account & All Projects"
        variant="destructive"
        loading={deletingAccount}
        onConfirm={handleDeleteAccount}
      />

      {/* Delete Single Project from Platform Dialog */}
      <ConfirmDialog
        open={Boolean(projectToDelete)}
        onOpenChange={(open) => !open && setProjectToDelete(null)}
        title={`Remove "${projectToDelete?.name}" from Platform?`}
        description="This will remove the project and its spiders from this platform database only. It will NOT delete or modify anything on your Zyte Scrapy Cloud account."
        confirmText="Remove from Platform"
        variant="destructive"
        loading={deletingProject}
        onConfirm={handleDeleteProjectFromPlatform}
      />

      {/* Zyte Project Migration Dialog */}
      <ZyteMigrationDialog
        open={migrationOpen}
        onOpenChange={setMigrationOpen}
        targets={migrationTargets}
        onSuccess={handleMigrationSuccess}
      />
    </div>
  )
}
