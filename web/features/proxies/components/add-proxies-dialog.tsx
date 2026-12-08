"use client"

import { useState, useEffect } from "react"
import {
  Globe,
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
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { toast } from "sonner"
import {
  addProxiesAction,
  updateProxyAction,
  testProxyAction,
} from "../actions/proxy-actions"
import type {
  ProxyCategory,
  ProxyEntry,
  ProxyProfile,
  ProxyProtocol,
  ProxyRecord,
} from "../types"

export const PROXY_PROTOCOLS: { value: ProxyProtocol; label: string }[] = [
  { value: "http", label: "HTTP" },
  { value: "https", label: "HTTPS" },
  { value: "socks5", label: "SOCKS5" },
  { value: "socks5h", label: "SOCKS5H" },
  { value: "socks4", label: "SOCKS4" },
]

export const PROXY_CATEGORIES: { value: ProxyCategory; label: string }[] = [
  { value: "datacenter", label: "Datacenter" },
  { value: "residential", label: "Residential" },
  { value: "mobile", label: "Mobile" },
  { value: "isp", label: "ISP" },
  { value: "other", label: "Other" },
]

export const COMMON_COUNTRIES: { code: string; name: string }[] = [
  { code: "US", name: "United States" },
  { code: "AU", name: "Australia" },
  { code: "GB", name: "United Kingdom" },
  { code: "CA", name: "Canada" },
  { code: "DE", name: "Germany" },
  { code: "FR", name: "France" },
  { code: "NL", name: "Netherlands" },
  { code: "SG", name: "Singapore" },
  { code: "JP", name: "Japan" },
  { code: "IN", name: "India" },
  { code: "BR", name: "Brazil" },
  { code: "IT", name: "Italy" },
  { code: "ES", name: "Spain" },
  { code: "SE", name: "Sweden" },
  { code: "CH", name: "Switzerland" },
  { code: "PL", name: "Poland" },
  { code: "KR", name: "South Korea" },
  { code: "HK", name: "Hong Kong" },
  { code: "NZ", name: "New Zealand" },
  { code: "NP", name: "Nepal" },
  { code: "ZA", name: "South Africa" },
]

interface RowDraft {
  url: string
  protocol: ProxyProtocol
  country: string
  proxyType: ProxyCategory | ""
  label: string
  enabled: boolean
}

function emptyRow(
  protocol: ProxyProtocol = "http",
  country = "",
  proxyType: ProxyCategory | "" = ""
): RowDraft {
  return { url: "", protocol, country, proxyType, label: "", enabled: true }
}

function detectScheme(raw: string): ProxyProtocol | null {
  const m = raw.trim().match(/^(https?|socks4|socks5h?):\/\//i)
  if (!m) return null
  return m[1].toLowerCase() as ProxyProtocol
}

interface AddProxiesDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  profiles: ProxyProfile[]
  defaultProfileId?: string
  proxyToEdit?: ProxyRecord | null
  onSuccess?: () => void
}

export function AddProxiesDialog({
  open,
  onOpenChange,
  profiles,
  defaultProfileId,
  proxyToEdit,
  onSuccess,
}: AddProxiesDialogProps) {
  const isEditing = Boolean(proxyToEdit)
  const systemDefaultId =
    profiles.find((p) => p.isDefault)?.id ||
    profiles[0]?.id ||
    ""

  const [mode, setMode] = useState<"list" | "bulk">("list")
  const [selectedProfileIds, setSelectedProfileIds] = useState<string[]>([])
  const [rows, setRows] = useState<RowDraft[]>([emptyRow()])

  // Bulk defaults
  const [bulkProtocol, setBulkProtocol] = useState<ProxyProtocol>("http")
  const [bulkCountry, setBulkCountry] = useState("")
  const [bulkType, setBulkType] = useState<ProxyCategory | "">("")
  const [bulkText, setBulkText] = useState("")

  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [testResults, setTestResults] = useState<
    Record<number, { testing?: boolean; ok?: boolean; latencyMs?: number; error?: string }>
  >({})

  useEffect(() => {
    if (!open) return
    setError(null)
    setTestResults({})
    setMode("list")

    if (proxyToEdit) {
      setSelectedProfileIds(
        proxyToEdit.profileIds.length > 0
          ? proxyToEdit.profileIds
          : systemDefaultId
            ? [systemDefaultId]
            : []
      )
      setRows([
        {
          url: proxyToEdit.url,
          protocol: proxyToEdit.protocol || "http",
          country: proxyToEdit.country || "",
          proxyType: proxyToEdit.proxyType || "",
          label: proxyToEdit.label || "",
          enabled: proxyToEdit.enabled !== false,
        },
      ])
    } else {
      const initialIds = new Set<string>()
      if (systemDefaultId) initialIds.add(systemDefaultId)
      if (defaultProfileId) initialIds.add(defaultProfileId)
      setSelectedProfileIds(Array.from(initialIds))
      setRows([emptyRow()])
      setBulkProtocol("http")
      setBulkCountry("")
      setBulkType("")
      setBulkText("")
    }
  }, [open, proxyToEdit, defaultProfileId, systemDefaultId])

  const toggleProfileSelection = (id: string) => {
    setSelectedProfileIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    )
  }

  const updateRow = (idx: number, patch: Partial<RowDraft>) => {
    setRows((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row
        const next = { ...row, ...patch }
        if (patch.url !== undefined) {
          const scheme = detectScheme(patch.url)
          if (scheme) next.protocol = scheme
        }
        return next
      })
    )
  }

  const handleTestRow = async (idx: number) => {
    const row = rows[idx]
    const raw = row?.url.trim()
    if (!raw) return
    const testUrl = /^[a-z0-9+.-]+:\/\//i.test(raw) ? raw : `${row.protocol}://${raw}`
    setTestResults((prev) => ({ ...prev, [idx]: { testing: true } }))
    const res = await testProxyAction(testUrl)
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

  const bulkLines = bulkText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith("#"))

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setSaving(true)

    try {
      if (isEditing && proxyToEdit) {
        const row = rows[0]
        if (!row?.url.trim()) {
          setError("Proxy endpoint is required.")
          setSaving(false)
          return
        }
        let finalUrl = row.url.trim()
        if (/^[a-z0-9+.-]+:\/\//i.test(finalUrl)) {
          finalUrl = finalUrl.replace(/^[a-z0-9+.-]+:\/\//i, `${row.protocol}://`)
        }
        const res = await updateProxyAction({
          proxyId: proxyToEdit.id,
          profileIds: selectedProfileIds,
          entry: {
            id: proxyToEdit.id,
            url: finalUrl,
            protocol: row.protocol,
            country: row.country.trim().toUpperCase() || undefined,
            proxyType: row.proxyType || undefined,
            label: row.label.trim() || undefined,
            enabled: row.enabled,
          },
        })
        if (!res.success) {
          setError(res.error || "Failed to update proxy.")
          setSaving(false)
          return
        }
        toast.success("Proxy updated")
        onSuccess?.()
        onOpenChange(false)
        return
      }

      let entries: ProxyEntry[] = []
      if (mode === "bulk") {
        if (bulkLines.length === 0) {
          setError("Paste at least one proxy endpoint.")
          setSaving(false)
          return
        }
        entries = bulkLines.map((line) => {
          const detected = detectScheme(line)
          return {
            url: line,
            protocol: detected || bulkProtocol,
            country: bulkCountry.trim().toUpperCase() || undefined,
            proxyType: bulkType || undefined,
            enabled: true,
          }
        })
      } else {
        const validRows = rows.filter((r) => r.url.trim().length > 0)
        if (validRows.length === 0) {
          setError("Enter at least one proxy endpoint.")
          setSaving(false)
          return
        }
        entries = validRows.map((r) => ({
          url: r.url.trim(),
          protocol: r.protocol,
          country: r.country.trim().toUpperCase() || undefined,
          proxyType: r.proxyType || undefined,
          label: r.label.trim() || undefined,
          enabled: r.enabled,
        }))
      }

      const res = await addProxiesAction({
        profileIds: selectedProfileIds,
        proxies: entries,
      })

      if (!res.success) {
        setError(res.error || "Failed to add proxies.")
        setSaving(false)
        return
      }

      toast.success(
        `Added ${res.addedCount ?? entries.length} ${(res.addedCount ?? entries.length) === 1 ? "proxy" : "proxies"}`
      )
      onSuccess?.()
      onOpenChange(false)
    } catch (err: any) {
      setError(err?.message || "Unexpected error saving proxies.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[700px] max-h-[88vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Globe className="size-4 text-primary" />
            <span>{isEditing ? "Edit Proxy" : "Add Proxies"}</span>
          </DialogTitle>
          <DialogDescription>
            {isEditing
              ? "Update proxy details and profile memberships."
              : "Add proxy endpoints to your library."}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              <AlertCircle className="size-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Top Row: Multi-profile selector + List/Bulk mode toggle */}
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div className="space-y-1.5 flex-1">
              <Label className="text-xs">Profiles</Label>
              <div className="flex flex-wrap items-center gap-1.5">
                {profiles.map((p) => {
                  const checked = selectedProfileIds.includes(p.id)
                  const lockedDefault = !isEditing && p.isDefault
                  return (
                    <button
                      key={p.id}
                      type="button"
                      disabled={lockedDefault}
                      onClick={() => toggleProfileSelection(p.id)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs transition-colors ${
                        lockedDefault ? "cursor-default" : "cursor-pointer"
                      } ${
                        checked
                          ? "border-primary bg-primary/10 text-primary font-medium"
                          : "border-border bg-background text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <span
                        className={`size-3 rounded-xs border flex items-center justify-center text-[9px] ${
                          checked ? "border-primary bg-primary text-primary-foreground" : "border-muted-foreground/40"
                        }`}
                      >
                        {checked ? "✓" : ""}
                      </span>
                      <span>{p.name}</span>
                      {p.isDefault && p.name.toLowerCase() !== "default" && (
                        <span className="text-[10px] opacity-75">(Default)</span>
                      )}
                    </button>
                  )
                })}
              </div>
            </div>

            {!isEditing && (
              <Tabs
                value={mode}
                onValueChange={(v) => setMode((v as "list" | "bulk") || "list")}
                className="self-start sm:self-end shrink-0"
              >
                <TabsList className="bg-muted/50 p-1 border border-border rounded-md h-9">
                  <TabsTrigger value="list" className="gap-1.5">
                    <List className="size-3.5" />
                    <span>List</span>
                  </TabsTrigger>
                  <TabsTrigger value="bulk" className="gap-1.5">
                    <FileText className="size-3.5" />
                    <span>Bulk Paste</span>
                  </TabsTrigger>
                </TabsList>
              </Tabs>
            )}
          </div>

          {/* Mode: BULK PASTE */}
          {!isEditing && mode === "bulk" ? (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <Label className="text-xs">Default Protocol</Label>
                  <Select
                    value={bulkProtocol}
                    onValueChange={(v) => v && setBulkProtocol(v as ProxyProtocol)}
                  >
                    <SelectTrigger className="h-9 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PROXY_PROTOCOLS.map((p) => (
                        <SelectItem key={p.value} value={p.value} className="text-xs">
                          {p.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs">Country (optional)</Label>
                  <Input
                    list="proxy-country-options"
                    value={bulkCountry}
                    onChange={(e) => setBulkCountry(e.target.value.toUpperCase())}
                    placeholder="e.g. US, AU, GB"
                    className="h-9 text-xs font-mono uppercase"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs">Proxy Type (optional)</Label>
                  <Select
                    value={bulkType || "none"}
                    onValueChange={(v) => setBulkType(v === "none" ? "" : (v as ProxyCategory))}
                  >
                    <SelectTrigger className="h-9 text-xs">
                      <SelectValue placeholder="Any" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none" className="text-xs">
                        Unspecified
                      </SelectItem>
                      {PROXY_CATEGORIES.map((c) => (
                        <SelectItem key={c.value} value={c.value} className="text-xs">
                          {c.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label className="text-xs">Proxy List (one per line)</Label>
                  <span className="text-[11px] text-muted-foreground font-mono">
                    {bulkLines.length} {bulkLines.length === 1 ? "proxy" : "proxies"} detected
                  </span>
                </div>
                <textarea
                  rows={7}
                  value={bulkText}
                  onChange={(e) => setBulkText(e.target.value)}
                  placeholder={
                    "http://user:pass@proxy1.example.com:8080\nsocks5://192.168.1.50:1080\n203.0.113.10:3128\n203.0.113.11:8000:username:password"
                  }
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs font-mono placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                />
                <p className="text-[11px] text-muted-foreground">
                  Supports <span className="font-mono">protocol://user:pass@host:port</span>,{" "}
                  <span className="font-mono">host:port</span>,{" "}
                  <span className="font-mono">user:pass@host:port</span>, and{" "}
                  <span className="font-mono">host:port:user:pass</span>. Lines without a scheme use the selected default protocol.
                </p>
              </div>
            </div>
          ) : (
            /* Mode: STRUCTURED LIST (or single Edit) */
            <div className="space-y-2.5">
              {rows.map((row, idx) => {
                const tr = testResults[idx]
                return (
                  <div
                    key={idx}
                    className="rounded-xl border border-border/70 bg-muted/20 p-3 space-y-2.5"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                      <div className="sm:col-span-3 space-y-1">
                        <Label className="text-[11px] text-muted-foreground">Protocol</Label>
                        <Select
                          value={row.protocol}
                          onValueChange={(v) => v && updateRow(idx, { protocol: v as ProxyProtocol })}
                        >
                          <SelectTrigger className="h-8 text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {PROXY_PROTOCOLS.map((p) => (
                              <SelectItem key={p.value} value={p.value} className="text-xs">
                                {p.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="sm:col-span-9 space-y-1">
                        <Label className="text-[11px] text-muted-foreground">Endpoint / URL</Label>
                        <div className="flex items-center gap-1.5">
                          <Input
                            value={row.url}
                            onChange={(e) => updateRow(idx, { url: e.target.value })}
                            placeholder="user:pass@host:port or http://host:port"
                            className="h-8 text-xs font-mono flex-1"
                            required={idx === 0}
                          />
                          <Button
                            type="button"
                            variant="outline"
                            size="icon-xs"
                            title="Test TCP connectivity"
                            disabled={!row.url.trim() || tr?.testing}
                            onClick={() => handleTestRow(idx)}
                            className="h-8 w-8 shrink-0 cursor-pointer"
                          >
                            {tr?.testing ? (
                              <Loader2 className="size-3.5 animate-spin" />
                            ) : (
                              <Wifi className="size-3.5" />
                            )}
                          </Button>
                          {!isEditing && rows.length > 1 && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-xs"
                              onClick={() => setRows((prev) => prev.filter((_, i) => i !== idx))}
                              className="h-8 w-8 shrink-0 text-muted-foreground hover:text-destructive cursor-pointer"
                            >
                              <Trash2 className="size-3.5" />
                            </Button>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                      <div className="sm:col-span-3 space-y-1">
                        <Label className="text-[11px] text-muted-foreground">Country</Label>
                        <Input
                          list="proxy-country-options"
                          value={row.country}
                          onChange={(e) => updateRow(idx, { country: e.target.value.toUpperCase() })}
                          placeholder="US, AU, DE..."
                          className="h-8 text-xs font-mono uppercase"
                        />
                      </div>

                      <div className="sm:col-span-4 space-y-1">
                        <Label className="text-[11px] text-muted-foreground">Proxy Type</Label>
                        <Select
                          value={row.proxyType || "none"}
                          onValueChange={(v) =>
                            updateRow(idx, { proxyType: v === "none" ? "" : (v as ProxyCategory) })
                          }
                        >
                          <SelectTrigger className="h-8 text-xs">
                            <SelectValue placeholder="Unspecified" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="none" className="text-xs">
                              Unspecified
                            </SelectItem>
                            {PROXY_CATEGORIES.map((c) => (
                              <SelectItem key={c.value} value={c.value} className="text-xs">
                                {c.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="sm:col-span-4 space-y-1">
                        <Label className="text-[11px] text-muted-foreground">Label</Label>
                        <Input
                          value={row.label}
                          onChange={(e) => updateRow(idx, { label: e.target.value })}
                          placeholder="Optional note"
                          className="h-8 text-xs"
                        />
                      </div>

                      <div className="sm:col-span-1 flex items-center justify-end pb-1">
                        <Switch
                          checked={row.enabled}
                          onCheckedChange={(checked) => updateRow(idx, { enabled: checked })}
                          size="sm"
                        />
                      </div>
                    </div>

                    {tr && !tr.testing && (
                      <div
                        className={`flex items-center gap-1.5 text-[11px] ${
                          tr.ok
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-destructive"
                        }`}
                      >
                        {tr.ok ? (
                          <>
                            <CheckCircle2 className="size-3.5" />
                            <span>Reachable ({tr.latencyMs} ms)</span>
                          </>
                        ) : (
                          <>
                            <AlertCircle className="size-3.5" />
                            <span>{tr.error || "Connection failed"}</span>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}

              {!isEditing && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const last = rows[rows.length - 1]
                    setRows((prev) => [
                      ...prev,
                      emptyRow(last?.protocol || "http", last?.country || "", last?.proxyType || ""),
                    ])
                  }}
                  className="gap-1.5 text-xs cursor-pointer"
                >
                  <Plus className="size-3.5" />
                  <span>Add Another Proxy Row</span>
                </Button>
              )}
            </div>
          )}

          <datalist id="proxy-country-options">
            {COMMON_COUNTRIES.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </datalist>

          <DialogFooter className="pt-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenChange(false)}
              disabled={saving}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={saving} className="gap-1.5 cursor-pointer">
              {saving && <Loader2 className="size-3.5 animate-spin" />}
              <span>
                {isEditing
                  ? "Save Changes"
                  : mode === "bulk"
                    ? `Add ${bulkLines.length || ""} ${bulkLines.length === 1 ? "Proxy" : "Proxies"}`
                    : "Add Proxies"}
              </span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
