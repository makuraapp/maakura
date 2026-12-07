"use client"

import { useState, useEffect } from "react"
import {
  Shield,
  Plus,
  Trash2,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Wifi,
  List,
  FileText,
} from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { toast } from "sonner"
import {
  createProxyProfileAction,
  updateProxyProfileAction,
  testProxyAction,
} from "../actions/proxy-actions"
import type { ProxyEntry, ProxyProfile, ProxyRotationStrategy } from "../types"

interface ProxyProfileDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  profileToEdit?: ProxyProfile | null
  onSuccess?: () => void
}

export function ProxyProfileDialog({
  open,
  onOpenChange,
  profileToEdit,
  onSuccess,
}: ProxyProfileDialogProps) {
  const isEditing = Boolean(profileToEdit)

  const [name, setName] = useState("")
  const [description, setDescription] = useState("")
  const [poolMode, setPoolMode] = useState<"list" | "bulk">("list")
  const [proxies, setProxies] = useState<ProxyEntry[]>([{ url: "", label: "", enabled: true }])
  const [bulkText, setBulkText] = useState("")
  const [rotationStrategy, setRotationStrategy] = useState<ProxyRotationStrategy>("round_robin")
  const [bypassDomainsText, setBypassDomainsText] = useState("")
  const [rotateOnStatusText, setRotateOnStatusText] = useState("403, 429, 503")
  const [enabled, setEnabled] = useState(true)
  const [isDefault, setIsDefault] = useState(false)

  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [testResults, setTestResults] = useState<
    Record<number, { testing?: boolean; ok?: boolean; latencyMs?: number; error?: string }>
  >({})

  useEffect(() => {
    if (!open) return
    setError(null)
    setTestResults({})
    setPoolMode("list")

    if (profileToEdit) {
      setName(profileToEdit.name)
      setDescription(profileToEdit.description || "")
      const entries =
        profileToEdit.proxies.length > 0
          ? profileToEdit.proxies.map((p) => ({
              url: p.url,
              label: p.label || "",
              enabled: p.enabled !== false,
            }))
          : [{ url: "", label: "", enabled: true }]
      setProxies(entries)
      setBulkText(entries.map((e) => e.url).filter(Boolean).join("\n"))
      setRotationStrategy(profileToEdit.rotationStrategy || "round_robin")
      setBypassDomainsText((profileToEdit.bypassDomains || []).join(", "))
      setRotateOnStatusText((profileToEdit.rotateOnStatus || [403, 429, 503]).join(", "))
      setEnabled(profileToEdit.enabled)
      setIsDefault(profileToEdit.isDefault)
    } else {
      setName("")
      setDescription("")
      setProxies([{ url: "", label: "", enabled: true }])
      setBulkText("")
      setRotationStrategy("round_robin")
      setBypassDomainsText("")
      setRotateOnStatusText("403, 429, 503")
      setEnabled(true)
      setIsDefault(false)
    }
  }, [open, profileToEdit])

  const handleSwitchPoolMode = (nextMode: "list" | "bulk") => {
    if (nextMode === poolMode) return
    if (nextMode === "bulk") {
      setBulkText(proxies.map((p) => p.url.trim()).filter(Boolean).join("\n"))
    } else {
      const lines = bulkText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
      setProxies(
        lines.length > 0
          ? lines.map((url) => ({ url, label: "", enabled: true }))
          : [{ url: "", label: "", enabled: true }]
      )
    }
    setPoolMode(nextMode)
  }

  const addProxyRow = () => {
    setProxies([...proxies, { url: "", label: "", enabled: true }])
  }

  const removeProxyRow = (idx: number) => {
    setProxies(proxies.filter((_, i) => i !== idx))
  }

  const updateProxyRow = (idx: number, field: keyof ProxyEntry, value: string | boolean) => {
    const next = [...proxies]
    next[idx] = { ...next[idx], [field]: value }
    setProxies(next)
  }

  const handleTestProxy = async (idx: number, url: string) => {
    if (!url.trim()) return
    setTestResults((prev) => ({ ...prev, [idx]: { testing: true } }))
    const res = await testProxyAction(url.trim())
    setTestResults((prev) => ({
      ...prev,
      [idx]: {
        testing: false,
        ok: res.success,
        latencyMs: res.latencyMs,
        error: res.error,
      },
    }))
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)

    const finalProxies: ProxyEntry[] =
      poolMode === "bulk"
        ? bulkText
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter(Boolean)
            .map((url) => ({ url, enabled: true }))
        : proxies
            .map((p) => ({
              url: p.url.trim(),
              label: p.label?.trim() || undefined,
              enabled: p.enabled !== false,
            }))
            .filter((p) => p.url.length > 0)

    if (!name.trim()) {
      setError("Profile name is required.")
      return
    }
    if (finalProxies.length === 0) {
      setError("Add at least one proxy URL to this profile.")
      return
    }

    const bypassDomains = bypassDomainsText
      .split(/[,\n]/)
      .map((s) => s.trim())
      .filter(Boolean)

    const rotateOnStatus = rotateOnStatusText
      .split(/[,\s]+/)
      .map((s) => parseInt(s.trim(), 10))
      .filter((n) => !Number.isNaN(n) && n >= 100 && n <= 599)

    setSaving(true)
    try {
      const payload = {
        name: name.trim(),
        description: description.trim() || null,
        proxies: finalProxies,
        rotationStrategy,
        bypassDomains,
        rotateOnStatus,
        enabled,
        isDefault: enabled ? isDefault : false,
      }

      const res = isEditing && profileToEdit
        ? await updateProxyProfileAction(profileToEdit.id, payload)
        : await createProxyProfileAction(payload)

      if (res.success) {
        toast.success(isEditing ? "Proxy profile updated." : "Proxy profile created.")
        onOpenChange(false)
        onSuccess?.()
      } else {
        setError(res.error || "Failed to save proxy profile.")
      }
    } catch (err: any) {
      setError(err?.message || "Failed to save proxy profile.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <form onSubmit={handleSubmit}>
          <DialogHeader className="space-y-1 pb-2">
            <div className="flex items-center gap-2">
              <Shield className="size-4 text-primary shrink-0" />
              <DialogTitle className="text-base font-semibold">
                {isEditing ? "Edit Proxy Profile" : "New Proxy Profile"}
              </DialogTitle>
            </div>
            <DialogDescription className="text-xs">
              Configure a reusable proxy or rotating proxy pool. Spiders automatically route traffic through the selected profile with zero code changes.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-3">
            {error && (
              <div className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                <AlertCircle className="size-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {/* Profile Name & Description */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="proxy-profile-name" className="text-xs font-semibold">
                  Profile Name
                </Label>
                <Input
                  id="proxy-profile-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Residential US Pool"
                  className="text-xs h-9"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="proxy-profile-desc" className="text-xs font-semibold">
                  Description (Optional)
                </Label>
                <Input
                  id="proxy-profile-desc"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="e.g. Rotating residential proxies for e-commerce"
                  className="text-xs h-9"
                />
              </div>
            </div>

            {/* Proxy Pool Editor */}
            <div className="space-y-2 rounded-lg border border-border bg-muted/20 p-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <Label className="text-xs font-semibold">Proxy Pool</Label>
                  <p className="text-[11px] text-muted-foreground">
                    Add one gateway URL or multiple proxies to rotate across requests. Supports http, https, socks4, socks5.
                  </p>
                </div>
                <div className="flex items-center gap-1 rounded-md border border-border bg-background p-0.5">
                  <Button
                    type="button"
                    size="xs"
                    variant={poolMode === "list" ? "secondary" : "ghost"}
                    onClick={() => handleSwitchPoolMode("list")}
                    className="h-6 px-2 text-[11px] gap-1 cursor-pointer"
                  >
                    <List className="size-3" />
                    List
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant={poolMode === "bulk" ? "secondary" : "ghost"}
                    onClick={() => handleSwitchPoolMode("bulk")}
                    className="h-6 px-2 text-[11px] gap-1 cursor-pointer"
                  >
                    <FileText className="size-3" />
                    Bulk Paste
                  </Button>
                </div>
              </div>

              {poolMode === "list" ? (
                <div className="space-y-2 pt-1">
                  {proxies.map((entry, idx) => {
                    const test = testResults[idx]
                    return (
                      <div key={idx} className="space-y-1">
                        <div className="flex items-center gap-1.5">
                          <Input
                            value={entry.url}
                            onChange={(e) => updateProxyRow(idx, "url", e.target.value)}
                            placeholder="http://user:pass@proxy.example.com:8080"
                            className="font-mono text-xs h-8 flex-1"
                          />
                          <Input
                            value={entry.label || ""}
                            onChange={(e) => updateProxyRow(idx, "label", e.target.value)}
                            placeholder="Label (opt)"
                            className="text-xs h-8 w-28 hidden sm:block"
                          />
                          <Button
                            type="button"
                            variant="outline"
                            size="xs"
                            disabled={!entry.url.trim() || test?.testing}
                            onClick={() => handleTestProxy(idx, entry.url)}
                            title="Test proxy connectivity"
                            className="h-8 px-2 text-[11px] gap-1 cursor-pointer shrink-0"
                          >
                            {test?.testing ? (
                              <Loader2 className="size-3 animate-spin" />
                            ) : (
                              <Wifi className="size-3" />
                            )}
                            <span>Test</span>
                          </Button>
                          {proxies.length > 1 && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-xs"
                              onClick={() => removeProxyRow(idx)}
                              className="h-8 w-8 text-muted-foreground hover:text-destructive cursor-pointer shrink-0"
                            >
                              <Trash2 className="size-3.5" />
                            </Button>
                          )}
                        </div>
                        {test && !test.testing && (
                          <div
                            className={`flex items-center gap-1.5 text-[11px] pl-1 ${
                              test.ok ? "text-emerald-600 dark:text-emerald-400" : "text-destructive"
                            }`}
                          >
                            {test.ok ? (
                              <>
                                <CheckCircle2 className="size-3" />
                                <span>Reachable ({test.latencyMs}ms)</span>
                              </>
                            ) : (
                              <>
                                <AlertCircle className="size-3" />
                                <span>{test.error}</span>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    )
                  })}
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={addProxyRow}
                    className="gap-1 text-xs text-muted-foreground cursor-pointer"
                  >
                    <Plus className="size-3" />
                    <span>Add Proxy</span>
                  </Button>
                </div>
              ) : (
                <div className="space-y-1.5 pt-1">
                  <textarea
                    value={bulkText}
                    onChange={(e) => setBulkText(e.target.value)}
                    rows={5}
                    placeholder={"http://user:pass@proxy1.example.com:8080\nhttp://user:pass@proxy2.example.com:8080\nsocks5://proxy3.example.com:1080"}
                    className="w-full rounded-md border border-border bg-background p-2.5 font-mono text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Enter one proxy URL per line.
                  </p>
                </div>
              )}
            </div>

            {/* Rotation & Retry Settings */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Rotation Strategy</Label>
                <Select
                  value={rotationStrategy}
                  onValueChange={(v) => setRotationStrategy(v as ProxyRotationStrategy)}
                >
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="round_robin" className="text-xs">
                      Round Robin (cycle sequentially)
                    </SelectItem>
                    <SelectItem value="random" className="text-xs">
                      Random (random proxy per request)
                    </SelectItem>
                    <SelectItem value="sticky" className="text-xs">
                      Sticky (use first, rotate only on error/ban)
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="rotate-status" className="text-xs font-semibold">
                  Rotate &amp; Retry on HTTP Status
                </Label>
                <Input
                  id="rotate-status"
                  value={rotateOnStatusText}
                  onChange={(e) => setRotateOnStatusText(e.target.value)}
                  placeholder="403, 429, 503"
                  className="font-mono text-xs h-9"
                />
              </div>
            </div>

            {/* Bypass Domains */}
            <div className="space-y-1.5">
              <Label htmlFor="bypass-domains" className="text-xs font-semibold">
                Bypass Domains / NO_PROXY (Optional)
              </Label>
              <Input
                id="bypass-domains"
                value={bypassDomainsText}
                onChange={(e) => setBypassDomainsText(e.target.value)}
                placeholder="localhost, 127.0.0.1, *.internal.local"
                className="font-mono text-xs h-9"
              />
            </div>

            {/* Enabled Toggle */}
            <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/20 p-3">
              <div className="flex items-center gap-3">
                <Switch
                  id="proxy-enabled"
                  checked={enabled}
                  onCheckedChange={setEnabled}
                  size="sm"
                />
                <Label htmlFor="proxy-enabled" className="text-xs font-medium cursor-pointer">
                  Profile Enabled
                </Label>
              </div>
              <span className="text-[11px] text-muted-foreground">
                Assign as default per spider in Spider Settings
              </span>
            </div>
          </div>

          <DialogFooter className="pt-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenChange(false)}
              disabled={saving}
              className="cursor-pointer"
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={saving} className="gap-1.5 cursor-pointer">
              {saving && <Loader2 className="size-3.5 animate-spin" />}
              <span>{isEditing ? "Save Changes" : "Create Profile"}</span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
