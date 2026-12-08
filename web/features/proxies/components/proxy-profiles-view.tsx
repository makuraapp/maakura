"use client"

import { useState, useMemo } from "react"
import { useRouter } from "next/navigation"
import {
  Shield,
  Plus,
  Pencil,
  Trash2,
  Bug,
  Globe,
  Shuffle,
  RefreshCw,
  Pin,
  Search,
  X,
  MapPin,
  Wifi,
  Loader2,
  FolderPlus,
  FolderMinus,
  Layers,
  Table2,
  ChevronLeft,
  ChevronRight,
  Lock,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Switch } from "@/components/ui/switch"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { PageHeader } from "@/components/layout/page-header"
import { StatTile } from "@/components/shared/stat-tile"
import { EmptyState } from "@/components/shared/empty-state"
import { TablePagination } from "@/components/shared/table-pagination"
import { cn, maskProxyUrl } from "@/lib/utils"
import { cardPanel, tableShell, sectionHeader, addTriggerButton } from "@/lib/ui-classes"
import { toast } from "sonner"
import {
  addProxiesToProfileAction,
  deleteProxiesAction,
  deleteProxyProfileAction,
  removeProxiesFromProfileAction,
  testProxyAction,
  toggleProxyEnabledAction,
  toggleProxyProfileAction,
} from "../actions/proxy-actions"
import { ProxyProfileDialog } from "./proxy-profile-dialog"
import {
  AddProxiesDialog,
  PROXY_CATEGORIES,
  PROXY_PROTOCOLS,
} from "./add-proxies-dialog"
import type {
  ProxyProfile,
  ProxyProtocol,
  ProxyRecord,
  ProxyRotationStrategy,
} from "../types"

interface ProxyProfilesViewProps {
  initialProxies: ProxyRecord[]
  initialProfiles: ProxyProfile[]
  canManage: boolean
}

const STRATEGY_META: Record<
  ProxyRotationStrategy,
  { label: string; icon: typeof RefreshCw }
> = {
  round_robin: { label: "Round Robin", icon: RefreshCw },
  random: { label: "Random", icon: Shuffle },
  sticky: { label: "Sticky", icon: Pin },
}

const PROTOCOL_BADGE_CLASS: Record<ProxyProtocol, string> = {
  http: "bg-sky-500/15 text-sky-600 dark:text-sky-400 border-sky-500/30",
  https: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30",
  socks5: "bg-violet-500/15 text-violet-600 dark:text-violet-400 border-violet-500/30",
  socks5h: "bg-purple-500/15 text-purple-600 dark:text-purple-400 border-purple-500/30",
  socks4: "bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30",
}

function hasCredentialsInUrl(url: string): boolean {
  try {
    const parsed = new URL(url)
    return Boolean(parsed.username || parsed.password)
  } catch {
    return url.includes("@")
  }
}

export function ProxyProfilesView({
  initialProxies,
  initialProfiles,
  canManage,
}: ProxyProfilesViewProps) {
  const router = useRouter()

  const [activeTab, setActiveTab] = useState<"proxies" | "profiles">("proxies")

  // Dialogs
  const [addDialogOpen, setAddDialogOpen] = useState(false)
  const [addTargetProfileId, setAddTargetProfileId] = useState<string | undefined>(undefined)
  const [editingProxy, setEditingProxy] = useState<ProxyRecord | null>(null)

  const [profileDialogOpen, setProfileDialogOpen] = useState(false)
  const [editingProfile, setEditingProfile] = useState<ProxyProfile | null>(null)

  const [busyId, setBusyId] = useState<string | null>(null)
  const [testResults, setTestResults] = useState<
    Record<string, { testing?: boolean; ok?: boolean; latencyMs?: number; error?: string }>
  >({})

  // Table Filters (Proxies tab)
  const [search, setSearch] = useState("")
  const [profileFilter, setProfileFilter] = useState("all")
  const [protocolFilter, setProtocolFilter] = useState("all")
  const [countryFilter, setCountryFilter] = useState("all")
  const [typeFilter, setTypeFilter] = useState("all")
  const [statusFilter, setStatusFilter] = useState<"all" | "enabled" | "disabled">("all")

  // Filters (Profiles tab)
  const [profileSearch, setProfileSearch] = useState("")
  const [profileStrategyFilter, setProfileStrategyFilter] = useState("all")
  const [profileStatusFilter, setProfileStatusFilter] = useState<"all" | "enabled" | "disabled">("all")

  // Selection & Pagination
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [assignProfileId, setAssignProfileId] = useState("")
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(25)

  // Summary metrics
  const totalProxies = initialProxies.length
  const activeProxies = initialProxies.filter((p) => p.enabled !== false).length
  const enabledProfiles = initialProfiles.filter((p) => p.enabled).length
  const totalAssignedSpiders = initialProfiles.reduce(
    (sum, p) => sum + (p.assignedSpidersCount || 0),
    0
  )
  const uniqueCountries = useMemo(() => {
    const set = new Set<string>()
    for (const p of initialProxies) {
      if (p.country) set.add(p.country.toUpperCase())
    }
    return Array.from(set).sort()
  }, [initialProxies])

  const activeProfileObj =
    profileFilter !== "all" ? initialProfiles.find((p) => p.id === profileFilter) : null

  // Filtered table rows (each proxy appears ONCE even if it belongs to multiple profiles)
  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase()
    return initialProxies.filter((row) => {
      if (profileFilter !== "all" && !row.profileIds.includes(profileFilter)) return false
      if (protocolFilter !== "all" && row.protocol !== protocolFilter) return false
      if (countryFilter !== "all") {
        if (countryFilter === "__none__") {
          if (row.country) return false
        } else if ((row.country || "").toUpperCase() !== countryFilter) {
          return false
        }
      }
      if (typeFilter !== "all") {
        if (typeFilter === "__none__") {
          if (row.proxyType) return false
        } else if (row.proxyType !== typeFilter) {
          return false
        }
      }
      if (statusFilter === "enabled" && !row.enabled) return false
      if (statusFilter === "disabled" && row.enabled) return false
      if (q) {
        const hay = [
          maskProxyUrl(row.url),
          row.label || "",
          row.country || "",
          row.protocol,
          row.proxyType || "",
          row.profiles.map((p) => p.name).join(" "),
        ]
          .join(" ")
          .toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [initialProxies, search, profileFilter, protocolFilter, countryFilter, typeFilter, statusFilter])

  const hasActiveFilters =
    Boolean(search.trim()) ||
    profileFilter !== "all" ||
    protocolFilter !== "all" ||
    countryFilter !== "all" ||
    typeFilter !== "all" ||
    statusFilter !== "all"

  const clearFilters = () => {
    setSearch("")
    setProfileFilter("all")
    setProtocolFilter("all")
    setCountryFilter("all")
    setTypeFilter("all")
    setStatusFilter("all")
    setPage(1)
  }

  const filteredProfiles = useMemo(() => {
    const q = profileSearch.trim().toLowerCase()
    return initialProfiles.filter((profile) => {
      if (profileStrategyFilter !== "all" && profile.rotationStrategy !== profileStrategyFilter) {
        return false
      }
      if (profileStatusFilter === "enabled" && !profile.enabled) return false
      if (profileStatusFilter === "disabled" && profile.enabled) return false
      if (q) {
        const hay = [
          profile.name,
          profile.description || "",
          profile.rotationStrategy,
          profile.proxies.map((p) => p.country || "").join(" "),
        ]
          .join(" ")
          .toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [initialProfiles, profileSearch, profileStrategyFilter, profileStatusFilter])

  const hasProfileFilters =
    Boolean(profileSearch.trim()) ||
    profileStrategyFilter !== "all" ||
    profileStatusFilter !== "all"

  const clearProfileFilters = () => {
    setProfileSearch("")
    setProfileStrategyFilter("all")
    setProfileStatusFilter("all")
  }

  // Pagination
  const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const pagedRows = filteredRows.slice((safePage - 1) * pageSize, safePage * pageSize)

  const allVisibleSelected =
    pagedRows.length > 0 && pagedRows.every((r) => selectedIds.has(r.id))

  const toggleSelectAllVisible = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (allVisibleSelected) {
        for (const r of pagedRows) next.delete(r.id)
      } else {
        for (const r of pagedRows) next.add(r.id)
      }
      return next
    })
  }

  const toggleSelectRow = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const selectedIdList = useMemo(() => Array.from(selectedIds), [selectedIds])

  // Handlers
  const openAddProxies = (targetProfileId?: string) => {
    setEditingProxy(null)
    setAddTargetProfileId(targetProfileId)
    setAddDialogOpen(true)
  }

  const openEditProxy = (row: ProxyRecord) => {
    setEditingProxy(row)
    setAddTargetProfileId(undefined)
    setAddDialogOpen(true)
  }

  const openCreateProfile = () => {
    setEditingProfile(null)
    setProfileDialogOpen(true)
  }

  const openEditProfile = (profile: ProxyProfile) => {
    setEditingProfile(profile)
    setProfileDialogOpen(true)
  }

  const handleToggleProxy = async (row: ProxyRecord, enabled: boolean) => {
    setBusyId(row.id)
    const res = await toggleProxyEnabledAction(row.id, enabled)
    setBusyId(null)
    if (res.success) {
      router.refresh()
    } else {
      toast.error(res.error || "Failed to toggle proxy")
    }
  }

  const handleTestProxy = async (row: ProxyRecord) => {
    setTestResults((prev) => ({ ...prev, [row.id]: { testing: true } }))
    const res = await testProxyAction(row.url)
    setTestResults((prev) => ({
      ...prev,
      [row.id]: {
        testing: false,
        ok: res.success,
        latencyMs: res.latencyMs,
        error: res.error,
      },
    }))
    if (res.success) {
      toast.success(`Proxy reachable (${res.latencyMs} ms)`)
    } else {
      toast.error(res.error || "Proxy connection failed")
    }
  }

  const handleDeleteProxy = async (row: ProxyRecord) => {
    if (!confirm(`Delete proxy ${maskProxyUrl(row.url)} from the library and all profiles?`)) return
    setBusyId(row.id)
    const res = await deleteProxiesAction([row.id])
    setBusyId(null)
    if (res.success) {
      setSelectedIds((prev) => {
        const next = new Set(prev)
        next.delete(row.id)
        return next
      })
      toast.success("Proxy deleted")
      router.refresh()
    } else {
      toast.error(res.error || "Failed to delete proxy")
    }
  }

  const handleBulkAddToProfile = async () => {
    if (selectedIdList.length === 0 || !assignProfileId) return
    setBusyId("bulk-add")
    const res = await addProxiesToProfileAction(selectedIdList, assignProfileId)
    setBusyId(null)
    if (res.success) {
      const targetName = initialProfiles.find((p) => p.id === assignProfileId)?.name || "profile"
      setSelectedIds(new Set())
      setAssignProfileId("")
      toast.success(`Added ${res.addedCount ?? selectedIdList.length} proxies to "${targetName}"`)
      router.refresh()
    } else {
      toast.error(res.error || "Failed to add proxies to profile")
    }
  }

  const handleBulkRemoveFromFilteredProfile = async () => {
    if (selectedIdList.length === 0 || !activeProfileObj) return
    setBusyId("bulk-remove")
    const res = await removeProxiesFromProfileAction(selectedIdList, activeProfileObj.id)
    setBusyId(null)
    if (res.success) {
      setSelectedIds(new Set())
      toast.success(
        `Removed ${res.removedCount ?? selectedIdList.length} proxies from "${activeProfileObj.name}"`
      )
      router.refresh()
    } else {
      toast.error(res.error || "Failed to remove proxies from profile")
    }
  }

  const handleBulkDelete = async () => {
    if (selectedIdList.length === 0) return
    if (
      !confirm(
        `Delete ${selectedIdList.length} selected ${selectedIdList.length === 1 ? "proxy" : "proxies"} from the library and all profiles?`
      )
    ) {
      return
    }
    setBusyId("bulk-delete")
    const res = await deleteProxiesAction(selectedIdList)
    setBusyId(null)
    if (res.success) {
      setSelectedIds(new Set())
      toast.success(`Deleted ${res.deletedCount ?? selectedIdList.length} proxies`)
      router.refresh()
    } else {
      toast.error(res.error || "Failed to delete selected proxies")
    }
  }

  const handleToggleProfile = async (profile: ProxyProfile, enabled: boolean) => {
    setBusyId(profile.id)
    const res = await toggleProxyProfileAction(profile.id, enabled)
    setBusyId(null)
    if (res.success) {
      toast.success(enabled ? `Enabled "${profile.name}"` : `Disabled "${profile.name}"`)
      router.refresh()
    } else {
      toast.error(res.error || "Failed to update profile")
    }
  }

  const handleDeleteProfile = async (profile: ProxyProfile) => {
    if (profile.isDefault) {
      toast.error('The "Default" profile cannot be deleted.')
      return
    }
    if (
      !confirm(
        `Delete profile "${profile.name}"? Proxies in this profile will remain in your library and Default profile.`
      )
    ) {
      return
    }
    setBusyId(profile.id)
    const res = await deleteProxyProfileAction(profile.id)
    setBusyId(null)
    if (res.success) {
      if (profileFilter === profile.id) setProfileFilter("all")
      toast.success(`Deleted profile "${profile.name}"`)
      router.refresh()
    } else {
      toast.error(res.error || "Failed to delete profile")
    }
  }

  return (
    <div className="space-y-6 w-full">
      <PageHeader
        title="Proxies"
        description="Manage your proxy library and reusable profiles for spider runs and schedules."
        actions={
          canManage ? (
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={openCreateProfile}
                className={addTriggerButton}
              >
                <Shield className="size-3.5" />
                <span>New Profile</span>
              </Button>
              <Button
                size="sm"
                onClick={() => openAddProxies(profileFilter !== "all" ? profileFilter : undefined)}
                className={addTriggerButton}
              >
                <Plus className="size-3.5" />
                <span>Add Proxies</span>
              </Button>
            </div>
          ) : undefined
        }
      />

      {/* Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 md:gap-5">
        <StatTile
          label="Total Proxies"
          value={totalProxies}
          icon={Globe}
          iconClassName="text-primary"
          description={`${activeProxies} active in library`}
        />
        <StatTile
          label="Proxy Profiles"
          value={initialProfiles.length}
          icon={Shield}
          iconClassName="text-emerald-500"
          description={`${enabledProfiles} of ${initialProfiles.length} enabled`}
          valueClassName={enabledProfiles > 0 ? "text-emerald-600 dark:text-emerald-400" : undefined}
        />
        <StatTile
          label="Countries"
          value={uniqueCountries.length}
          icon={MapPin}
          iconClassName="text-blue-500"
          description={
            uniqueCountries.length > 0
              ? uniqueCountries.slice(0, 5).join(", ") + (uniqueCountries.length > 5 ? "…" : "")
              : "No countries tagged yet"
          }
        />
        <StatTile
          label="Spiders Using Defaults"
          value={totalAssignedSpiders}
          icon={Bug}
          iconClassName="text-amber-500"
          description={
            totalAssignedSpiders > 0
              ? `Assigned across ${totalAssignedSpiders} spider${totalAssignedSpiders === 1 ? "" : "s"}`
              : "No default spider assignments"
          }
        />
      </div>

      {/* Top View Switcher */}
      <div className="flex items-center justify-between gap-3">
        <Tabs
          value={activeTab}
          onValueChange={(v) => setActiveTab((v as "proxies" | "profiles") || "proxies")}
        >
          <TabsList className="bg-muted/50 p-1 border border-border rounded-md h-9">
            <TabsTrigger value="proxies" className="gap-1.5">
              <Table2 className="size-3.5" />
              <span>Proxies</span>
              <span className="text-[11px] px-1.5 py-0.2 rounded-full font-mono bg-muted text-muted-foreground group-data-active/tab:bg-primary/20 group-data-active/tab:text-primary group-data-[state=active]/tab:bg-primary/20 group-data-[state=active]/tab:text-primary ml-0.5 transition-colors">
                {totalProxies}
              </span>
            </TabsTrigger>
            <TabsTrigger value="profiles" className="gap-1.5">
              <Layers className="size-3.5" />
              <span>Profiles</span>
              <span className="text-[11px] px-1.5 py-0.2 rounded-full font-mono bg-muted text-muted-foreground group-data-active/tab:bg-primary/20 group-data-active/tab:text-primary group-data-[state=active]/tab:bg-primary/20 group-data-[state=active]/tab:text-primary ml-0.5 transition-colors">
                {initialProfiles.length}
              </span>
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {/* ================================================================= */}
      {/* TAB 1: PROXIES TABLE WITH FILTERS                                 */}
      {/* ================================================================= */}
      {activeTab === "proxies" ? (
        <div className="space-y-4">
          {/* Filter Toolbar */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
            <div className="relative flex-1 max-w-sm">
              <Search className="absolute left-3 top-2.5 size-3.5 text-muted-foreground pointer-events-none" />
              <Input
                type="search"
                placeholder="Search host, label, country, profile..."
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value)
                  setPage(1)
                }}
                className="pl-9 pr-8 h-9 text-xs bg-background"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  className="absolute right-2 top-2.5 text-muted-foreground hover:text-foreground p-0.5 rounded cursor-pointer"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {/* Profile filter */}
              <Select
                value={profileFilter}
                onValueChange={(v) => {
                  setProfileFilter(v || "all")
                  setPage(1)
                }}
              >
                <SelectTrigger className="h-9 w-[150px] text-xs">
                  <SelectValue placeholder="All Profiles">
                    {profileFilter === "all"
                      ? "All Profiles"
                      : initialProfiles.find((p) => p.id === profileFilter)?.name || "Profile"}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all" className="text-xs">All Profiles</SelectItem>
                  {initialProfiles.map((p) => (
                    <SelectItem key={p.id} value={p.id} className="text-xs">
                      {p.name} ({p.proxies.length})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {/* Protocol filter */}
              <Select
                value={protocolFilter}
                onValueChange={(v) => {
                  setProtocolFilter(v || "all")
                  setPage(1)
                }}
              >
                <SelectTrigger className="h-9 w-[130px] text-xs">
                  <SelectValue placeholder="All Protocols">
                    {protocolFilter === "all" ? "All Protocols" : protocolFilter.toUpperCase()}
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

              {/* Country filter */}
              <Select
                value={countryFilter}
                onValueChange={(v) => {
                  setCountryFilter(v || "all")
                  setPage(1)
                }}
              >
                <SelectTrigger className="h-9 w-[130px] text-xs">
                  <SelectValue placeholder="All Countries">
                    {countryFilter === "all"
                      ? "All Countries"
                      : countryFilter === "__none__"
                        ? "No Country"
                        : countryFilter}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all" className="text-xs">All Countries</SelectItem>
                  {uniqueCountries.map((c) => (
                    <SelectItem key={c} value={c} className="text-xs font-mono">
                      {c}
                    </SelectItem>
                  ))}
                  <SelectItem value="__none__" className="text-xs">Unspecified</SelectItem>
                </SelectContent>
              </Select>

              {/* Type filter */}
              <Select
                value={typeFilter}
                onValueChange={(v) => {
                  setTypeFilter(v || "all")
                  setPage(1)
                }}
              >
                <SelectTrigger className="h-9 w-[130px] text-xs">
                  <SelectValue placeholder="All Types">
                    {typeFilter === "all"
                      ? "All Types"
                      : typeFilter === "__none__"
                        ? "Unspecified"
                        : PROXY_CATEGORIES.find((c) => c.value === typeFilter)?.label || typeFilter}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all" className="text-xs">All Types</SelectItem>
                  {PROXY_CATEGORIES.map((c) => (
                    <SelectItem key={c.value} value={c.value} className="text-xs">
                      {c.label}
                    </SelectItem>
                  ))}
                  <SelectItem value="__none__" className="text-xs">Unspecified</SelectItem>
                </SelectContent>
              </Select>

              {/* Status filter */}
              <Select
                value={statusFilter}
                onValueChange={(v) => {
                  setStatusFilter((v as "all" | "enabled" | "disabled") || "all")
                  setPage(1)
                }}
              >
                <SelectTrigger className="h-9 w-[120px] text-xs">
                  <SelectValue placeholder="All Status">
                    {statusFilter === "all"
                      ? "All Status"
                      : statusFilter === "enabled"
                        ? "Enabled"
                        : "Disabled"}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all" className="text-xs">All Status</SelectItem>
                  <SelectItem value="enabled" className="text-xs">Enabled</SelectItem>
                  <SelectItem value="disabled" className="text-xs">Disabled</SelectItem>
                </SelectContent>
              </Select>

              {hasActiveFilters && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={clearFilters}
                  className="h-9 px-2.5 text-xs text-muted-foreground hover:text-foreground gap-1 cursor-pointer"
                >
                  <X className="size-3.5" />
                  <span>Reset</span>
                </Button>
              )}
            </div>
          </div>

          {/* Bulk Selection Action Bar (Playlist-style Add to / Remove from Profile) */}
          {canManage && selectedIdList.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/30 bg-primary/5 px-4 py-2.5">
              <span className="text-xs font-medium">
                {selectedIdList.length} {selectedIdList.length === 1 ? "proxy" : "proxies"} selected
              </span>
              <div className="flex items-center gap-2 flex-wrap">
                <Select value={assignProfileId} onValueChange={(v) => v && setAssignProfileId(v)}>
                  <SelectTrigger className="h-8 w-[180px] text-xs bg-background">
                    <SelectValue placeholder="Add to profile...">
                      {assignProfileId
                        ? initialProfiles.find((p) => p.id === assignProfileId)?.name
                        : "Add to profile..."}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {initialProfiles.map((p) => (
                      <SelectItem key={p.id} value={p.id} className="text-xs">
                        {p.name}
                        {p.isDefault ? " (Default)" : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  type="button"
                  size="xs"
                  variant="secondary"
                  disabled={!assignProfileId || busyId === "bulk-add"}
                  onClick={handleBulkAddToProfile}
                  className="h-8 gap-1.5 text-xs cursor-pointer"
                >
                  {busyId === "bulk-add" ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <FolderPlus className="size-3.5" />
                  )}
                  <span>Add to Profile</span>
                </Button>

                {activeProfileObj && !activeProfileObj.isDefault && (
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    disabled={busyId === "bulk-remove"}
                    onClick={handleBulkRemoveFromFilteredProfile}
                    className="h-8 gap-1.5 text-xs cursor-pointer"
                  >
                    {busyId === "bulk-remove" ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <FolderMinus className="size-3.5" />
                    )}
                    <span>Remove from {activeProfileObj.name}</span>
                  </Button>
                )}

                <Button
                  type="button"
                  size="xs"
                  variant="destructive"
                  disabled={busyId === "bulk-delete"}
                  onClick={handleBulkDelete}
                  className="h-8 gap-1.5 text-xs cursor-pointer"
                >
                  {busyId === "bulk-delete" ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="size-3.5" />
                  )}
                  <span>Delete</span>
                </Button>
              </div>
            </div>
          )}

          {/* Proxies Table */}
          {initialProxies.length === 0 ? (
            <EmptyState
              icon={Globe}
              title="No proxies added yet"
              description="Add proxies individually or paste a bulk list with protocol, country, and type. Every proxy is automatically included in the Default profile and can be added to multiple profiles."
              className="rounded-2xl border-border/70 bg-card shadow-xs"
              action={
                canManage ? (
                  <Button size="sm" onClick={() => openAddProxies()} className={addTriggerButton}>
                    <Plus className="size-3.5" />
                    <span>Add First Proxies</span>
                  </Button>
                ) : undefined
              }
            />
          ) : filteredRows.length === 0 ? (
            <EmptyState
              icon={Search}
              title="No proxies match your filters"
              description="Try clearing one or more filters to view all saved proxy endpoints."
              className="rounded-2xl border-border/70 bg-card shadow-xs"
              action={
                <Button size="sm" variant="outline" onClick={clearFilters} className="cursor-pointer">
                  Clear Filters
                </Button>
              }
            />
          ) : (
            <div className={`${tableShell} w-full`}>
              <div className="overflow-x-auto w-full">
                <table className="w-full text-xs text-left">
                  <thead className="bg-muted/40 text-muted-foreground font-semibold border-b border-border">
                    <tr>
                      {canManage && (
                        <th className="px-3 py-3 w-10">
                          <input
                            type="checkbox"
                            checked={allVisibleSelected}
                            onChange={toggleSelectAllVisible}
                            aria-label="Select all visible proxies"
                            className="rounded border-border cursor-pointer"
                          />
                        </th>
                      )}
                      <th className="px-4 py-3">Endpoint</th>
                      <th className="px-4 py-3">Protocol</th>
                      <th className="px-4 py-3">Country</th>
                      <th className="px-4 py-3">Type</th>
                      <th className="px-4 py-3">Profiles</th>
                      <th className="px-4 py-3">Status</th>
                      {canManage && <th className="px-4 py-3 text-right">Actions</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {pagedRows.map((row) => {
                      const selected = selectedIds.has(row.id)
                      const tr = testResults[row.id]
                      const isRowEnabled = row.enabled !== false
                      const isAuthed = hasCredentialsInUrl(row.url)

                      return (
                        <tr
                          key={row.id}
                          className={cn(
                            "hover:bg-muted/20 transition-colors",
                            !isRowEnabled && "opacity-60",
                            selected && "bg-primary/5"
                          )}
                        >
                          {canManage && (
                            <td className="px-3 py-3">
                              <input
                                type="checkbox"
                                checked={selected}
                                onChange={() => toggleSelectRow(row.id)}
                                aria-label={`Select ${maskProxyUrl(row.url)}`}
                                className="rounded border-border cursor-pointer"
                              />
                            </td>
                          )}
                          <td className="px-4 py-3">
                            <div className="flex flex-col gap-0.5 min-w-[200px]">
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono text-foreground font-medium truncate max-w-[320px]">
                                  {maskProxyUrl(row.url)}
                                </span>
                                {isAuthed && (
                                  <span title="Authenticated proxy">
                                    <Lock className="size-3 text-muted-foreground shrink-0" />
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-2">
                                {row.label && (
                                  <span className="text-[11px] text-muted-foreground">
                                    {row.label}
                                  </span>
                                )}
                                {tr && !tr.testing && (
                                  <span
                                    className={cn(
                                      "text-[10px] font-mono",
                                      tr.ok
                                        ? "text-emerald-600 dark:text-emerald-400"
                                        : "text-destructive"
                                    )}
                                  >
                                    {tr.ok ? `${tr.latencyMs}ms` : "Unreachable"}
                                  </span>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <Badge
                              variant="secondary"
                              className={cn(
                                "text-[10px] font-mono uppercase border",
                                PROTOCOL_BADGE_CLASS[row.protocol] || PROTOCOL_BADGE_CLASS.http
                              )}
                            >
                              {row.protocol}
                            </Badge>
                          </td>
                          <td className="px-4 py-3">
                            {row.country ? (
                              <Badge variant="outline" className="text-[10px] font-mono gap-1">
                                <MapPin className="size-2.5 text-muted-foreground" />
                                {row.country}
                              </Badge>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            {row.proxyType ? (
                              <span className="capitalize text-foreground/90">{row.proxyType}</span>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-1 flex-wrap max-w-[220px]">
                              {row.profiles.map((prof) => (
                                <button
                                  key={prof.id}
                                  type="button"
                                  onClick={() => {
                                    setProfileFilter(prof.id)
                                    setPage(1)
                                  }}
                                  className="inline-flex items-center cursor-pointer"
                                  title={`Filter by profile "${prof.name}"`}
                                >
                                  <Badge
                                    variant={prof.isDefault ? "secondary" : "outline"}
                                    className="text-[10px] gap-1 hover:border-primary/50 transition-colors"
                                  >
                                    <Shield className="size-2.5" />
                                    {prof.name}
                                  </Badge>
                                </button>
                              ))}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            {canManage ? (
                              <Switch
                                checked={isRowEnabled}
                                disabled={busyId === row.id}
                                onCheckedChange={(checked) => handleToggleProxy(row, checked)}
                                size="sm"
                              />
                            ) : (
                              <Badge variant={isRowEnabled ? "secondary" : "outline"} className="text-[10px]">
                                {isRowEnabled ? "Enabled" : "Disabled"}
                              </Badge>
                            )}
                          </td>
                          {canManage && (
                            <td className="px-4 py-3 text-right">
                              <div className="inline-flex items-center justify-end gap-1">
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon-xs"
                                  title="Test connectivity"
                                  disabled={tr?.testing}
                                  onClick={() => handleTestProxy(row)}
                                  className="cursor-pointer"
                                >
                                  {tr?.testing ? (
                                    <Loader2 className="size-3.5 animate-spin" />
                                  ) : (
                                    <Wifi className="size-3.5" />
                                  )}
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon-xs"
                                  title="Edit proxy & profiles"
                                  onClick={() => openEditProxy(row)}
                                  className="cursor-pointer"
                                >
                                  <Pencil className="size-3.5" />
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon-xs"
                                  title="Delete proxy"
                                  disabled={busyId === row.id}
                                  onClick={() => handleDeleteProxy(row)}
                                  className="text-muted-foreground hover:text-destructive cursor-pointer"
                                >
                                  <Trash2 className="size-3.5" />
                                </Button>
                              </div>
                            </td>
                          )}
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {filteredRows.length > 0 && (
            <TablePagination
              page={safePage}
              totalItems={filteredRows.length}
              pageSize={pageSize}
              pageSizeOptions={[10, 25, 50]}
              itemLabel={filteredRows.length === 1 ? "proxy" : "proxies"}
              onPageChange={setPage}
              onPageSizeChange={(size) => {
                setPageSize(size)
                setPage(1)
              }}
            />
          )}
        </div>
      ) : (
        /* ================================================================= */
        /* TAB 2: PROFILES TABLE (PLAYLISTS / COLLECTIONS OF PROXIES)        */
        /* ================================================================= */
        <div className="space-y-4">
          {/* Profiles Filter Toolbar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="relative flex-1 max-w-sm">
              <Search className="absolute left-3 top-2.5 size-3.5 text-muted-foreground pointer-events-none" />
              <Input
                type="search"
                placeholder="Search profiles by name, description, country..."
                value={profileSearch}
                onChange={(e) => setProfileSearch(e.target.value)}
                className="pl-9 pr-8 h-9 text-xs bg-background"
              />
              {profileSearch && (
                <button
                  type="button"
                  onClick={() => setProfileSearch("")}
                  className="absolute right-2 top-2.5 text-muted-foreground hover:text-foreground p-0.5 rounded cursor-pointer"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <Select
                value={profileStrategyFilter}
                onValueChange={(v) => setProfileStrategyFilter(v || "all")}
              >
                <SelectTrigger className="h-9 w-[150px] text-xs">
                  <SelectValue placeholder="All Strategies">
                    {profileStrategyFilter === "all"
                      ? "All Strategies"
                      : STRATEGY_META[profileStrategyFilter as ProxyRotationStrategy]?.label ||
                        profileStrategyFilter}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all" className="text-xs">All Strategies</SelectItem>
                  <SelectItem value="round_robin" className="text-xs">Round Robin</SelectItem>
                  <SelectItem value="random" className="text-xs">Random</SelectItem>
                  <SelectItem value="sticky" className="text-xs">Sticky</SelectItem>
                </SelectContent>
              </Select>

              <Select
                value={profileStatusFilter}
                onValueChange={(v) =>
                  setProfileStatusFilter((v as "all" | "enabled" | "disabled") || "all")
                }
              >
                <SelectTrigger className="h-9 w-[120px] text-xs">
                  <SelectValue placeholder="All Status">
                    {profileStatusFilter === "all"
                      ? "All Status"
                      : profileStatusFilter === "enabled"
                        ? "Enabled"
                        : "Disabled"}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all" className="text-xs">All Status</SelectItem>
                  <SelectItem value="enabled" className="text-xs">Enabled</SelectItem>
                  <SelectItem value="disabled" className="text-xs">Disabled</SelectItem>
                </SelectContent>
              </Select>

              {hasProfileFilters && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={clearProfileFilters}
                  className="h-9 px-2.5 text-xs text-muted-foreground hover:text-foreground gap-1 cursor-pointer"
                >
                  <X className="size-3.5" />
                  <span>Reset</span>
                </Button>
              )}
            </div>
          </div>

          {filteredProfiles.length === 0 ? (
            <EmptyState
              icon={Shield}
              title="No profiles match your filters"
              description="Try clearing your search or filters to view all proxy profiles."
              className="rounded-2xl border-border/70 bg-card shadow-xs"
              action={
                <Button size="sm" variant="outline" onClick={clearProfileFilters} className="cursor-pointer">
                  Clear Filters
                </Button>
              }
            />
          ) : (
            <div className={`${tableShell} w-full`}>
              <div className="overflow-x-auto w-full">
                <table className="w-full text-xs text-left">
                  <thead className="bg-muted/40 text-muted-foreground font-semibold border-b border-border">
                    <tr>
                      <th className="px-4 py-3">Profile</th>
                      <th className="px-4 py-3">Proxies</th>
                      <th className="px-4 py-3">Protocols</th>
                      <th className="px-4 py-3">Countries</th>
                      <th className="px-4 py-3">Rotation</th>
                      <th className="px-4 py-3">Spiders</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {filteredProfiles.map((profile) => {
                      const strat = STRATEGY_META[profile.rotationStrategy] || STRATEGY_META.round_robin
                      const StratIcon = strat.icon
                      const totalCount = profile.totalProxies ?? profile.proxies.length
                      const activeCount = profile.activeProxies ?? profile.proxies.length
                      const profileCountries = Array.from(
                        new Set(profile.proxies.map((p) => p.country).filter(Boolean) as string[])
                      )
                      const profileProtocols = Array.from(
                        new Set(profile.proxies.map((p) => (p.protocol || "http") as ProxyProtocol))
                      )

                      return (
                        <tr
                          key={profile.id}
                          className={cn(
                            "hover:bg-muted/20 transition-colors",
                            !profile.enabled && "opacity-60"
                          )}
                        >
                          <td className="px-4 py-3">
                            <div className="flex items-start gap-2.5 min-w-[180px]">
                              <Shield className="size-4 stroke-[1.75] text-primary shrink-0 mt-0.5" />
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setProfileFilter(profile.id)
                                      setActiveTab("proxies")
                                      setPage(1)
                                    }}
                                    className="font-semibold text-foreground hover:text-primary hover:underline transition-colors cursor-pointer"
                                  >
                                    {profile.name}
                                  </button>
                                  {profile.isDefault && (
                                    <Badge
                                      variant="secondary"
                                      className="text-[10px] px-1.5 py-0 h-4 bg-primary/15 text-primary border-primary/30"
                                    >
                                      Default
                                    </Badge>
                                  )}
                                </div>
                                {profile.description && (
                                  <p className="text-[11px] text-muted-foreground line-clamp-1 max-w-[260px] mt-0.5">
                                    {profile.description}
                                  </p>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <button
                              type="button"
                              onClick={() => {
                                setProfileFilter(profile.id)
                                setActiveTab("proxies")
                                setPage(1)
                              }}
                              className="cursor-pointer"
                              title={`View proxies in "${profile.name}"`}
                            >
                              <Badge
                                variant="outline"
                                className="text-[10px] font-mono gap-1 hover:border-primary/50 transition-colors"
                              >
                                <Globe className="size-2.5 text-muted-foreground" />
                                {activeCount}/{totalCount}
                              </Badge>
                            </button>
                          </td>
                          <td className="px-4 py-3">
                            {profileProtocols.length > 0 ? (
                              <div className="flex items-center gap-1 flex-wrap">
                                {profileProtocols.map((proto) => (
                                  <Badge
                                    key={proto}
                                    variant="secondary"
                                    className={cn(
                                      "text-[10px] font-mono uppercase border",
                                      PROTOCOL_BADGE_CLASS[proto] || PROTOCOL_BADGE_CLASS.http
                                    )}
                                  >
                                    {proto}
                                  </Badge>
                                ))}
                              </div>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            {profileCountries.length > 0 ? (
                              <div className="flex items-center gap-1 flex-wrap max-w-[160px]">
                                {profileCountries.slice(0, 3).map((c) => (
                                  <Badge key={c} variant="outline" className="text-[10px] font-mono gap-0.5">
                                    <MapPin className="size-2.5 text-muted-foreground" />
                                    {c}
                                  </Badge>
                                ))}
                                {profileCountries.length > 3 && (
                                  <span className="text-[10px] text-muted-foreground font-mono">
                                    +{profileCountries.length - 3}
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-col gap-0.5">
                              <Badge variant="outline" className="text-[10px] gap-1 font-mono w-fit">
                                <StratIcon className="size-2.5" />
                                {strat.label}
                              </Badge>
                              {profile.rotateOnStatus.length > 0 && (
                                <span className="text-[10px] text-muted-foreground font-mono">
                                  On {profile.rotateOnStatus.join(", ")}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            {(profile.assignedSpidersCount || 0) > 0 ? (
                              <Badge
                                variant="secondary"
                                className="text-[10px] gap-1 bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30"
                              >
                                <Bug className="size-2.5" />
                                {profile.assignedSpidersCount}
                              </Badge>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            {canManage ? (
                              <Switch
                                checked={profile.enabled}
                                disabled={busyId === profile.id}
                                onCheckedChange={(checked) => handleToggleProfile(profile, checked)}
                                size="sm"
                              />
                            ) : (
                              <Badge variant={profile.enabled ? "secondary" : "outline"} className="text-[10px]">
                                {profile.enabled ? "Enabled" : "Disabled"}
                              </Badge>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex items-center justify-end gap-1">
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-xs"
                                title="View proxies in profile"
                                onClick={() => {
                                  setProfileFilter(profile.id)
                                  setActiveTab("proxies")
                                  setPage(1)
                                }}
                                className="cursor-pointer"
                              >
                                <Table2 className="size-3.5" />
                              </Button>
                              {canManage && (
                                <>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon-xs"
                                    title="Add proxies to profile"
                                    onClick={() => openAddProxies(profile.id)}
                                    className="cursor-pointer"
                                  >
                                    <Plus className="size-3.5" />
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon-xs"
                                    title="Edit profile & manage proxies"
                                    onClick={() => openEditProfile(profile)}
                                    className="cursor-pointer"
                                  >
                                    <Pencil className="size-3.5" />
                                  </Button>
                                  {!profile.isDefault && (
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="icon-xs"
                                      title="Delete profile"
                                      disabled={busyId === profile.id}
                                      onClick={() => handleDeleteProfile(profile)}
                                      className="text-muted-foreground hover:text-destructive cursor-pointer"
                                    >
                                      <Trash2 className="size-3.5" />
                                    </Button>
                                  )}
                                </>
                              )}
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
        </div>
      )}

      {/* Dialogs */}
      <AddProxiesDialog
        open={addDialogOpen}
        onOpenChange={setAddDialogOpen}
        profiles={initialProfiles}
        defaultProfileId={addTargetProfileId}
        proxyToEdit={editingProxy}
        onSuccess={() => router.refresh()}
      />

      <ProxyProfileDialog
        open={profileDialogOpen}
        onOpenChange={setProfileDialogOpen}
        allProxies={initialProxies}
        profileToEdit={editingProfile}
        onSuccess={() => router.refresh()}
      />
    </div>
  )
}
