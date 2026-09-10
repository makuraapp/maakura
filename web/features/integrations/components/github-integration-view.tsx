"use client"

import { useState, useRef } from "react"
import { useRouter } from "next/navigation"
import {
  FolderGit2,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Loader2,
  ExternalLink,
  ChevronDown,
  ChevronUp,
  BookOpen,
  Plus,
  Edit2,
  Trash2,
  Upload,
  Building2,
} from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { PasswordInput } from "@/components/ui/password-input"
import { Textarea } from "@/components/ui/textarea"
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
import { CopyButton } from "@/components/shared/copy-button"
import { PageHeader } from "@/components/layout/page-header"
import {
  saveGitHubAppAction,
  deleteGitHubAppAction,
  testGitHubAppConnectionAction,
} from "@/features/settings/actions/settings-actions"
import type { GitHubAppSummary } from "@/lib/settings"

interface GitHubIntegrationViewProps {
  initialApps?: GitHubAppSummary[]
  canManage?: boolean
}

export function GitHubIntegrationView({
  initialApps = [],
  canManage = true,
}: GitHubIntegrationViewProps) {
  const router = useRouter()
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [apps, setApps] = useState<GitHubAppSummary[]>(initialApps)

  // Guide Accordion State
  const [guideOpen, setGuideOpen] = useState(initialApps.length === 0)

  // Modal State for Add / Edit App
  const [modalOpen, setModalOpen] = useState(false)
  const [editingAppId, setEditingAppId] = useState<string | null>(null)
  const [appName, setAppName] = useState("")
  const [appId, setAppId] = useState("")
  const [appSlug, setAppSlug] = useState("")
  const [privateKey, setPrivateKey] = useState("")
  const [webhookSecret, setWebhookSecret] = useState("")
  const [savingApp, setSavingApp] = useState(false)

  // Delete App State
  const [appToDelete, setAppToDelete] = useState<GitHubAppSummary | null>(null)
  const [deletingApp, setDeletingApp] = useState(false)

  // Syncing state
  const [syncingAppId, setSyncingAppId] = useState<string | null>(null)

  const originUrl = typeof window !== "undefined" ? window.location.origin : "http://localhost:3000"
  const webhookUrl = `${originUrl}/api/integrations/github/webhook`

  // Open modal for new app
  const handleOpenAddModal = () => {
    setEditingAppId(null)
    setAppName("")
    setAppId("")
    setAppSlug("")
    setPrivateKey("")
    setWebhookSecret("")
    setModalOpen(true)
  }

  // Open modal for editing app
  const handleOpenEditModal = (app: GitHubAppSummary) => {
    setEditingAppId(app.id)
    setAppName(app.name || "")
    setAppId(app.appId || "")
    setAppSlug(app.appSlug || "")
    setPrivateKey("") // leave blank to keep unchanged
    setWebhookSecret("")
    setModalOpen(true)
  }

  // Handle PEM file upload
  const handlePemFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    const reader = new FileReader()
    reader.onload = (event) => {
      const content = event.target?.result as string
      if (content) {
        setPrivateKey(content.trim())
        toast.success(`Uploaded "${file.name}" (.pem key)`)
      }
    }
    reader.onerror = () => {
      toast.error("Failed to read private key file")
    }
    reader.readAsText(file)
  }

  // Save / Update GitHub App
  const handleSaveApp = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!appId.trim()) {
      toast.error("GitHub App ID is required")
      return
    }

    setSavingApp(true)
    try {
      const res = await saveGitHubAppAction({
        id: editingAppId || undefined,
        name: appName.trim() || `GitHub App #${appId.trim()}`,
        appId: appId.trim(),
        appSlug: appSlug.trim() || undefined,
        privateKey: privateKey.trim() || undefined,
        webhookSecret: webhookSecret.trim() || undefined,
      })

      if (res.success) {
        toast.success(editingAppId ? "GitHub App updated!" : "GitHub App added and synced!")
        if (res.apps) setApps(res.apps)
        setModalOpen(false)
        router.refresh()
      } else {
        toast.error(res.error || "Failed to save GitHub App")
      }
    } catch {
      toast.error("Failed to save GitHub App")
    } finally {
      setSavingApp(false)
    }
  }

  // Delete App
  const handleDeleteApp = async () => {
    if (!appToDelete) return
    setDeletingApp(true)
    try {
      const res = await deleteGitHubAppAction(appToDelete.id)
      if (res.success) {
        toast.success("GitHub App deleted successfully")
        if (res.apps) setApps(res.apps)
        setAppToDelete(null)
        router.refresh()
      } else {
        toast.error(res.error || "Failed to delete GitHub App")
      }
    } catch {
      toast.error("Failed to delete GitHub App")
    } finally {
      setDeletingApp(false)
    }
  }

  // Test & Sync repositories for an app
  const handleSyncApp = async (appIdToSync?: string) => {
    setSyncingAppId(appIdToSync || "all")
    try {
      const res = await testGitHubAppConnectionAction(appIdToSync)
      if (res.success) {
        toast.success(`GitHub App connected! Synced ${res.syncedRepositoriesCount} repositories for ${res.appName || "App"}.`)
        router.refresh()
      } else {
        toast.error(res.error || "GitHub App connection test failed")
      }
    } catch {
      toast.error("GitHub App connection test failed")
    } finally {
      setSyncingAppId(null)
    }
  }

  return (
    <div className="space-y-6 w-full">
      {/* Page Header with Add GitHub App Button */}
      <PageHeader
        title="GitHub App Integration"
        description="Connect your GitHub Organizations or Personal Accounts to enable automated repository cloning, crawler discovery, and webhook deployments."
        actions={
          canManage !== false && (
            <Button
              size="sm"
              onClick={handleOpenAddModal}
              className="gap-1.5 font-medium cursor-pointer"
            >
              <Plus className="size-4" />
              <span>Add GitHub App</span>
            </Button>
          )
        }
      />

      {/* Step-by-Step GitHub App Guide Banner */}
      <Card className="border-primary/30 bg-primary/5 w-full rounded-sm">
        <CardHeader
          className="cursor-pointer select-none py-3.5"
          onClick={() => setGuideOpen(!guideOpen)}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <BookOpen className="size-5 text-primary shrink-0" />
                <CardTitle className="text-base">GitHub App Setup Guide</CardTitle>
              </div>
              <CardDescription className="text-xs">
                Step-by-step instructions on creating and connecting your GitHub App for automated crawling deployments.
              </CardDescription>
            </div>
            <Button variant="ghost" size="icon-sm" type="button" className="cursor-pointer">
              {guideOpen ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
            </Button>
          </div>
        </CardHeader>

        {guideOpen && (
          <CardContent className="space-y-5 text-sm pt-0 border-t border-primary/20">
            {/* Step 1 */}
            <div className="space-y-2 pt-4">
              <div className="flex items-start gap-2.5 font-bold text-foreground">
                <span className="flex size-5 items-center justify-center rounded-full bg-primary text-xs text-primary-foreground font-mono shrink-0 mt-0.5">
                  1
                </span>
                <span>Create a New GitHub App on GitHub.com</span>
              </div>
              <p className="text-xs text-muted-foreground ml-7">
                Navigate to your personal or organization Developer Settings:
              </p>
              <div className="ml-7 flex items-center gap-3">
                <a
                  href="https://github.com/settings/apps/new"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 transition-colors"
                >
                  <span>Open GitHub App Creator</span>
                  <ExternalLink className="size-3" />
                </a>
              </div>
            </div>

            {/* Step 2 */}
            <div className="space-y-2.5">
              <div className="flex items-start gap-2.5 font-bold text-foreground">
                <span className="flex size-5 items-center justify-center rounded-full bg-primary text-xs text-primary-foreground font-mono shrink-0 mt-0.5">
                  2
                </span>
                <span>Fill in Basic App Information & Webhook</span>
              </div>
              <div className="ml-7 space-y-2 text-xs">
                <div className="flex items-center justify-between p-2.5 rounded-sm bg-card border border-border">
                  <div>
                    <strong className="text-foreground">GitHub App name:</strong>{" "}
                    <span className="text-muted-foreground font-mono">maakura-crawler</span>
                  </div>
                </div>
                <div className="flex items-center justify-between p-2.5 rounded-sm bg-card border border-border">
                  <div className="truncate mr-2">
                    <strong className="text-foreground">Homepage URL:</strong>{" "}
                    <span className="text-muted-foreground font-mono">{originUrl}</span>
                  </div>
                  <CopyButton value={originUrl} label="Homepage URL copied" />
                </div>
                <div className="flex items-center justify-between p-2.5 rounded-sm bg-card border border-border">
                  <div className="truncate mr-2">
                    <strong className="text-foreground">Webhook URL:</strong>{" "}
                    <span className="text-muted-foreground font-mono">{webhookUrl}</span>
                  </div>
                  <CopyButton value={webhookUrl} label="Webhook URL copied" />
                </div>
                <div className="flex items-center justify-between p-2.5 rounded-sm bg-card border border-border">
                  <div>
                    <strong className="text-foreground">Webhook secret:</strong>{" "}
                    <span className="text-muted-foreground">Enter a secure random string (save the same secret in the app)</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Step 3 */}
            <div className="space-y-2.5">
              <div className="flex items-start gap-2.5 font-bold text-foreground">
                <span className="flex size-5 items-center justify-center rounded-full bg-primary text-xs text-primary-foreground font-mono shrink-0 mt-0.5">
                  3
                </span>
                <span>Set Repository Permissions & Events</span>
              </div>
              <div className="ml-7 space-y-2 text-xs">
                <p className="text-muted-foreground">Under <strong>Repository permissions</strong>, enable:</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div className="p-2 rounded-sm bg-card border border-border">
                    <strong className="text-foreground">Contents:</strong> <Badge variant="outline" className="ml-1 text-xs rounded-sm">Read-only</Badge>
                  </div>
                  <div className="p-2 rounded-sm bg-card border border-border">
                    <strong className="text-foreground">Metadata:</strong> <Badge variant="outline" className="ml-1 text-xs rounded-sm">Read-only (Default)</Badge>
                  </div>
                </div>
                <p className="text-muted-foreground pt-1">Under <strong>Subscribe to events</strong>, check:</p>
                <div className="flex flex-wrap gap-2">
                  <Badge variant="secondary" className="text-xs font-mono rounded-sm">☑ Push</Badge>
                  <Badge variant="secondary" className="text-xs font-mono rounded-sm">☑ Repository</Badge>
                </div>
              </div>
            </div>

            {/* Step 4 */}
            <div className="space-y-2">
              <div className="flex items-start gap-2.5 font-bold text-foreground">
                <span className="flex size-5 items-center justify-center rounded-full bg-primary text-xs text-primary-foreground font-mono shrink-0 mt-0.5">
                  4
                </span>
                <span>Generate Private Key & Install App</span>
              </div>
              <div className="ml-7 space-y-2 text-xs text-muted-foreground">
                <p>
                  1. Scroll down to <strong>Private keys</strong> and click <strong>&quot;Generate a private key&quot;</strong>. This downloads a <code className="font-mono text-foreground">.pem</code> file.
                </p>
                <p>
                  2. Use the <strong>&quot;Upload .pem file&quot;</strong> button in the Add App dialog to upload the key directly.
                </p>
                <p>
                  3. In the left sidebar of your GitHub App settings, click <strong>&quot;Install App&quot;</strong> and choose your crawler repository or organization.
                </p>
              </div>
            </div>
          </CardContent>
        )}
      </Card>

      {/* No Apps Configured: Info State (NO duplicate button in middle) */}
      {apps.length === 0 ? (
        <Card className="border-border/60 bg-muted/20 w-full rounded-sm">
          <CardContent className="pt-6 pb-6">
            <div className="space-y-2">
              <div className="flex items-center gap-2.5">
                <FolderGit2 className="size-5 text-primary shrink-0" />
                <h3 className="text-base font-bold text-foreground tracking-tight">
                  No GitHub Apps Configured
                </h3>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed max-w-2xl">
                Connect your GitHub App using the <strong>&quot;Add GitHub App&quot;</strong> button in the top header. You can connect multiple GitHub Apps across different organizations and repositories.
              </p>
            </div>
          </CardContent>
        </Card>
      ) : (
        /* Configured GitHub Apps Grid */
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-foreground flex items-center gap-2">
              <Building2 className="size-4 text-primary" />
              <span>Connected GitHub Apps ({apps.length})</span>
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {apps.map((app) => (
              <Card key={app.id} className="border-border/70 shadow-xs hover:border-border transition-colors">
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <FolderGit2 className="size-4 text-primary shrink-0" />
                        <CardTitle className="text-sm font-semibold truncate">
                          {app.name}
                        </CardTitle>
                      </div>
                      {app.appSlug && (
                        <CardDescription className="text-xs font-mono text-muted-foreground truncate">
                          {app.appSlug}
                        </CardDescription>
                      )}
                    </div>

                    <div className="shrink-0">
                      {app.configured ? (
                        <Badge variant="success" className="text-xs gap-1 px-2 py-0.5 font-medium">
                          <CheckCircle2 className="size-3" />
                          Configured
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
                        App ID
                      </span>
                      <span className="font-mono text-xs font-semibold text-foreground block">
                        #{app.appId}
                      </span>
                    </div>

                    <div className="space-y-1">
                      <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider block">
                        Private Key (RSA)
                      </span>
                      <span className="text-xs font-medium text-foreground block">
                        {app.hasPrivateKey ? "Saved in Database" : "Not Provided"}
                      </span>
                    </div>
                  </div>

                  {canManage !== false && (
                    <div className="flex items-center justify-end gap-2.5 pt-1">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleSyncApp(app.id)}
                        disabled={syncingAppId === app.id}
                        className="gap-1.5 text-xs h-8 px-3 cursor-pointer"
                      >
                        {syncingAppId === app.id ? (
                          <Loader2 className="size-3 animate-spin" />
                        ) : (
                          <RefreshCw className="size-3" />
                        )}
                        <span>Sync Repos</span>
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleOpenEditModal(app)}
                        className="gap-1.5 text-xs h-8 px-3 cursor-pointer"
                      >
                        <Edit2 className="size-3" />
                        <span>Edit</span>
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setAppToDelete(app)}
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

      {/* Add / Edit GitHub App Dialog */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="sm:max-w-lg max-h-[85vh] overflow-y-auto">
          <form onSubmit={handleSaveApp}>
            <DialogHeader className="space-y-1 pb-1">
              <div className="flex items-center gap-2">
                <FolderGit2 className="size-4 text-primary shrink-0" />
                <DialogTitle className="text-base font-semibold">
                  {editingAppId ? "Edit GitHub App" : "Add GitHub App"}
                </DialogTitle>
              </div>
              <DialogDescription className="text-xs">
                Configure your GitHub App credentials and RSA private key for monorepo cloning and webhook deployments.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-5 py-4">
              {/* App Label */}
              <div className="space-y-2">
                <label className="text-xs font-semibold text-foreground block">
                  App Name / Label
                </label>
                <Input
                  value={appName}
                  onChange={(e) => setAppName(e.target.value)}
                  placeholder="e.g. Primary Monorepo App"
                  className="text-xs h-9"
                />
              </div>

              {/* App ID & Slug */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-xs font-semibold text-foreground block">
                    GitHub App ID <span className="text-destructive">*</span>
                  </label>
                  <Input
                    value={appId}
                    onChange={(e) => setAppId(e.target.value)}
                    placeholder="e.g. 1092834"
                    className="text-xs font-mono h-9"
                    required
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-semibold text-foreground block">
                    GitHub App Slug / Name
                  </label>
                  <Input
                    value={appSlug}
                    onChange={(e) => setAppSlug(e.target.value)}
                    placeholder="e.g. scrapy-crawler-platform"
                    className="text-xs h-9"
                  />
                </div>
              </div>

              {/* Private Key PEM with File Upload */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-foreground">
                    RSA Private Key (.pem) <span className="text-destructive">*</span>
                  </label>

                  {/* Upload .pem File Button */}
                  <div>
                    <input
                      type="file"
                      ref={fileInputRef}
                      onChange={handlePemFileUpload}
                      accept=".pem,.key,.txt"
                      className="hidden"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => fileInputRef.current?.click()}
                      className="h-7 px-2.5 text-xs gap-1.5 cursor-pointer"
                    >
                      <Upload className="size-3" />
                      <span>Upload .pem file</span>
                    </Button>
                  </div>
                </div>

                <Textarea
                  value={privateKey}
                  onChange={(e) => setPrivateKey(e.target.value)}
                  placeholder={
                    editingAppId
                      ? "••••••••••••••••••••• (Paste new PEM or upload .pem file to replace)"
                      : "-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEA0..."
                  }
                  rows={5}
                  className="font-mono text-xs"
                />
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Paste key text or upload the <code className="font-mono text-xs">.pem</code> file downloaded from GitHub App settings.
                </p>
              </div>

              {/* Webhook Secret */}
              <div className="space-y-2">
                <label className="text-xs font-semibold text-foreground block">
                  Webhook Secret (Optional)
                </label>
                <PasswordInput
                  value={webhookSecret}
                  onChange={(e) => setWebhookSecret(e.target.value)}
                  placeholder={editingAppId ? "•••••••• (Unchanged)" : "Enter webhook secret"}
                  className="text-xs h-9"
                />
              </div>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setModalOpen(false)}
                disabled={savingApp}
                className="cursor-pointer"
              >
                Cancel
              </Button>
              {canManage !== false && (
                <Button
                  type="submit"
                  size="sm"
                  disabled={savingApp || !appId.trim()}
                  className="gap-1.5 font-medium cursor-pointer"
                >
                  {savingApp && <Loader2 className="size-3.5 animate-spin" />}
                  <span>{editingAppId ? "Save Changes" : "Add GitHub App"}</span>
                </Button>
              )}
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete App Confirmation Dialog */}
      <ConfirmDialog
        open={Boolean(appToDelete)}
        onOpenChange={(open) => !open && setAppToDelete(null)}
        title={`Delete "${appToDelete?.name}"?`}
        description="Are you sure you want to remove this GitHub App integration? Any associated repository webhooks will need to be reconfigured."
        confirmText="Delete GitHub App"
        variant="destructive"
        loading={deletingApp}
        onConfirm={handleDeleteApp}
      />
    </div>
  )
}
