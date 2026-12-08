"use client"

import { useState, useEffect, useMemo } from "react"
import {
  Shield,
  Loader2,
  AlertCircle,
  Search,
  MapPin,
  X,
  Check,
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
import { Badge } from "@/components/ui/badge"
import { Switch } from "@/components/ui/switch"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { cn, maskProxyUrl } from "@/lib/utils"
import { toast } from "sonner"
import {
  createProxyProfileAction,
  updateProxyProfileAction,
} from "../actions/proxy-actions"
import { PROXY_PROTOCOLS } from "./add-proxies-dialog"
import type { ProxyProfile, ProxyRecord, ProxyRotationStrategy } from "../types"

interface ProxyProfileDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  allProxies: ProxyRecord[]
  profileToEdit?: ProxyProfile | null
  onSuccess?: () => void
}

export function ProxyProfileDialog({
  open,
  onOpenChange,
  allProxies,
  profileToEdit,
  onSuccess,
}: ProxyProfileDialogProps) {
  const isEditing = Boolean(profileToEdit)

  const [name, setName] = useState("")
  const [description, setDescription] = useState("")
  const [selectedProxyIds, setSelectedProxyIds] = useState<Set<string>>(new Set())
  const [rotationStrategy, setRotationStrategy] = useState<ProxyRotationStrategy>("round_robin")
  const [bypassDomainsText, setBypassDomainsText] = useState("")
  const [rotateOnStatusText, setRotateOnStatusText] = useState("403, 429, 503")
  const [enabled, setEnabled] = useState(true)
  const [isDefault, setIsDefault] = useState(false)

  // Picker filters
  const [proxySearch, setProxySearch] = useState("")
  const [proxyProtocolFilter, setProxyProtocolFilter] = useState("all")
  const [proxyCountryFilter, setProxyCountryFilter] = useState("all")

  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setError(null)
    setProxySearch("")
    setProxyProtocolFilter("all")
    setProxyCountryFilter("all")

    if (profileToEdit) {
      setName(profileToEdit.name)
      setDescription(profileToEdit.description || "")
      const existingIds =
        profileToEdit.proxyIds ||
        profileToEdit.proxies.map((p) => p.id).filter((id): id is string => Boolean(id))
      setSelectedProxyIds(new Set(existingIds))
      setRotationStrategy(profileToEdit.rotationStrategy || "round_robin")
      setBypassDomainsText((profileToEdit.bypassDomains || []).join(", "))
      setRotateOnStatusText((profileToEdit.rotateOnStatus || [403, 429, 503]).join(", "))
      setEnabled(profileToEdit.enabled)
      setIsDefault(profileToEdit.isDefault)
    } else {
      setName("")
      setDescription("")
      setSelectedProxyIds(new Set())
      setRotationStrategy("round_robin")
      setBypassDomainsText("")
      setRotateOnStatusText("403, 429, 503")
      setEnabled(true)
      setIsDefault(false)
    }
  }, [open, profileToEdit])

  const availableCountries = useMemo(() => {
    const set = new Set<string>()
    for (const p of allProxies) {
      if (p.country) set.add(p.country.toUpperCase())
    }
    return Array.from(set).sort()
  }, [allProxies])

  const filteredProxies = useMemo(() => {
    const q = proxySearch.trim().toLowerCase()
    return allProxies.filter((p) => {
      if (proxyProtocolFilter !== "all" && p.protocol !== proxyProtocolFilter) return false
      if (proxyCountryFilter !== "all" && (p.country || "").toUpperCase() !== proxyCountryFilter) {
        return false
      }
      if (q) {
        const hay = [maskProxyUrl(p.url), p.label || "", p.country || "", p.protocol, p.proxyType || ""]
          .join(" ")
          .toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [allProxies, proxySearch, proxyProtocolFilter, proxyCountryFilter])

  const toggleProxy = (id: string) => {
    setSelectedProxyIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const selectAllFiltered = () => {
    setSelectedProxyIds((prev) => {
      const next = new Set(prev)
      for (const p of filteredProxies) next.add(p.id)
      return next
    })
  }

  const clearSelection = () => {
    setSelectedProxyIds(new Set())
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)

    if (!name.trim()) {
      setError("Profile name is required.")
      return
    }

    const bypassDomains = bypassDomainsText
      .split(/[\n,]/)
      .map((s) => s.trim())
      .filter(Boolean)

    const rotateOnStatus = rotateOnStatusText
      .split(/[\n,]/)
      .map((s) => parseInt(s.trim(), 10))
      .filter((n) => !Number.isNaN(n) && n >= 100 && n <= 599)

    setSaving(true)
    try {
      const payload = {
        name: name.trim(),
        description: description.trim() || null,
        proxies: [],
        proxyIds: Array.from(selectedProxyIds),
        rotationStrategy,
        bypassDomains,
        rotateOnStatus: rotateOnStatus.length > 0 ? rotateOnStatus : [403, 429, 503],
        enabled,
        isDefault,
      }

      const res =
        isEditing && profileToEdit
          ? await updateProxyProfileAction(profileToEdit.id, payload)
          : await createProxyProfileAction(payload)

      if (!res.success) {
        setError(res.error || "Failed to save proxy profile.")
        return
      }

      toast.success(isEditing ? "Proxy profile updated" : "Proxy profile created")
      onSuccess?.()
      onOpenChange(false)
    } catch (err: any) {
      setError(err?.message || "Unexpected error saving proxy profile.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[680px] max-h-[88vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Shield className="size-4 text-primary" />
            <span>{isEditing ? "Edit Proxy Profile" : "New Proxy Profile"}</span>
          </DialogTitle>
          <DialogDescription>
            Group proxies into a reusable rotation profile.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              <AlertCircle className="size-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Profile Name & Rotation Strategy */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="profile-name" className="text-xs">
                Profile Name
              </Label>
              <Input
                id="profile-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. AU Residential Pool"
                className="h-9 text-xs"
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">Rotation Strategy</Label>
              <Select
                value={rotationStrategy}
                onValueChange={(v) => v && setRotationStrategy(v as ProxyRotationStrategy)}
              >
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="round_robin" className="text-xs">
                    Round Robin (rotate sequentially)
                  </SelectItem>
                  <SelectItem value="random" className="text-xs">
                    Random (pick randomly per request)
                  </SelectItem>
                  <SelectItem value="sticky" className="text-xs">
                    Sticky (pin one proxy per run)
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Description */}
          <div className="space-y-1.5">
            <Label htmlFor="profile-desc" className="text-xs">
              Description (optional)
            </Label>
            <Input
              id="profile-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What spiders or targets use this proxy group?"
              className="h-9 text-xs"
            />
          </div>

          {/* Proxy Library Picker (Playlist-style multi-select) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <Label className="text-xs">
                Included Proxies{" "}
                <Badge variant="secondary" className="ml-1 text-[10px] font-mono">
                  {selectedProxyIds.size} selected
                </Badge>
              </Label>
              <div className="flex items-center gap-1.5">
                {filteredProxies.length > 0 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={selectAllFiltered}
                    className="text-[11px] h-6 px-2 cursor-pointer"
                  >
                    Select Visible ({filteredProxies.length})
                  </Button>
                )}
                {selectedProxyIds.size > 0 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={clearSelection}
                    className="text-[11px] h-6 px-2 text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    Clear
                  </Button>
                )}
              </div>
            </div>

            {allProxies.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                No proxies in your library yet. You can save this profile now and add proxies to it afterwards.
              </div>
            ) : (
              <div className="rounded-xl border border-border overflow-hidden">
                {/* Mini filter bar inside picker */}
                <div className="flex flex-wrap items-center gap-2 p-2 bg-muted/30 border-b border-border">
                  <div className="relative flex-1 min-w-[160px]">
                    <Search className="absolute left-2.5 top-2 size-3.5 text-muted-foreground pointer-events-none" />
                    <Input
                      value={proxySearch}
                      onChange={(e) => setProxySearch(e.target.value)}
                      placeholder="Filter library proxies..."
                      className="h-7 pl-8 pr-7 text-xs bg-background"
                    />
                    {proxySearch && (
                      <button
                        type="button"
                        onClick={() => setProxySearch("")}
                        className="absolute right-2 top-1.5 text-muted-foreground hover:text-foreground cursor-pointer"
                      >
                        <X className="size-3.5" />
                      </button>
                    )}
                  </div>

                  <Select
                    value={proxyProtocolFilter}
                    onValueChange={(v) => setProxyProtocolFilter(v || "all")}
                  >
                    <SelectTrigger className="h-7 w-[110px] text-xs bg-background">
                      <SelectValue placeholder="Protocol">
                        {proxyProtocolFilter === "all"
                          ? "All Proto"
                          : proxyProtocolFilter.toUpperCase()}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all" className="text-xs">All Protocols</SelectItem>
                      {PROXY_PROTOCOLS.map((p) => (
                        <SelectItem key={p.value} value={p.value} className="text-xs">
                          {p.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  {availableCountries.length > 0 && (
                    <Select
                      value={proxyCountryFilter}
                      onValueChange={(v) => setProxyCountryFilter(v || "all")}
                    >
                      <SelectTrigger className="h-7 w-[110px] text-xs bg-background">
                        <SelectValue placeholder="Country">
                          {proxyCountryFilter === "all" ? "All Countries" : proxyCountryFilter}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all" className="text-xs">All Countries</SelectItem>
                        {availableCountries.map((c) => (
                          <SelectItem key={c} value={c} className="text-xs font-mono">
                            {c}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </div>

                {/* Scrollable checklist */}
                <div className="max-h-[210px] overflow-y-auto divide-y divide-border/50 bg-background">
                  {filteredProxies.length === 0 ? (
                    <div className="p-4 text-center text-xs text-muted-foreground">
                      No proxies match this filter.
                    </div>
                  ) : (
                    filteredProxies.map((proxy) => {
                      const checked = selectedProxyIds.has(proxy.id)
                      return (
                        <button
                          key={proxy.id}
                          type="button"
                          onClick={() => toggleProxy(proxy.id)}
                          className={cn(
                            "w-full flex items-center justify-between gap-3 px-3 py-2 text-left text-xs transition-colors cursor-pointer",
                            checked ? "bg-primary/5 hover:bg-primary/10" : "hover:bg-muted/30"
                          )}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className={cn(
                                "size-4 rounded-sm border flex items-center justify-center shrink-0 transition-colors",
                                checked
                                  ? "border-primary bg-primary text-primary-foreground"
                                  : "border-muted-foreground/40 bg-background"
                              )}
                            >
                              {checked && <Check className="size-3" />}
                            </span>
                            <div className="min-w-0">
                              <div className="font-mono text-foreground truncate">
                                {maskProxyUrl(proxy.url)}
                              </div>
                              {proxy.label && (
                                <div className="text-[11px] text-muted-foreground truncate">
                                  {proxy.label}
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <Badge variant="outline" className="text-[10px] font-mono uppercase">
                              {proxy.protocol}
                            </Badge>
                            {proxy.country && (
                              <Badge variant="outline" className="text-[10px] font-mono gap-0.5">
                                <MapPin className="size-2.5" />
                                {proxy.country}
                              </Badge>
                            )}
                            {proxy.proxyType && (
                              <span className="text-[10px] text-muted-foreground capitalize hidden sm:inline">
                                {proxy.proxyType}
                              </span>
                            )}
                          </div>
                        </button>
                      )
                    })
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Rotation & Bypass Rules */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="rotate-status" className="text-xs">
                Rotate On HTTP Status Codes
              </Label>
              <Input
                id="rotate-status"
                value={rotateOnStatusText}
                onChange={(e) => setRotateOnStatusText(e.target.value)}
                placeholder="403, 429, 503"
                className="h-9 text-xs font-mono"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="bypass-domains" className="text-xs">
                Bypass Domains (comma-separated)
              </Label>
              <Input
                id="bypass-domains"
                value={bypassDomainsText}
                onChange={(e) => setBypassDomainsText(e.target.value)}
                placeholder="localhost, *.internal.local"
                className="h-9 text-xs font-mono"
              />
            </div>
          </div>

          {/* Enabled toggle */}
          <div className="flex items-center justify-between rounded-xl border border-border/70 bg-muted/20 px-3.5 py-2.5">
            <div>
              <p className="text-xs font-medium">Profile Enabled</p>
              <p className="text-[11px] text-muted-foreground">
                Disabled profiles cannot be selected for new runs.
              </p>
            </div>
            <Switch checked={enabled} onCheckedChange={setEnabled} size="sm" />
          </div>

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
              <span>{isEditing ? "Save Profile" : "Create Profile"}</span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
