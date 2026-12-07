"use client"

import { useState } from "react"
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
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Switch } from "@/components/ui/switch"
import { StatTile } from "@/components/shared/stat-tile"
import { EmptyState } from "@/components/shared/empty-state"
import { cn, maskProxyUrl } from "@/lib/utils"
import { cardPanel, sectionHeader, addTriggerButton } from "@/lib/ui-classes"
import { toast } from "sonner"
import {
  deleteProxyProfileAction,
  toggleProxyProfileAction,
} from "../actions/proxy-actions"
import { ProxyProfileDialog } from "./proxy-profile-dialog"
import type { ProxyProfile, ProxyRotationStrategy } from "../types"

interface ProxyProfilesViewProps {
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

export function ProxyProfilesView({
  initialProfiles,
  canManage,
}: ProxyProfilesViewProps) {
  const router = useRouter()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingProfile, setEditingProfile] = useState<ProxyProfile | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  const enabledProfiles = initialProfiles.filter((p) => p.enabled).length
  const totalProxies = initialProfiles.reduce(
    (sum, p) => sum + (p.activeProxies ?? p.proxies.filter((e) => e.enabled !== false).length),
    0
  )
  const totalAssignedSpiders = initialProfiles.reduce(
    (sum, p) => sum + (p.assignedSpidersCount || 0),
    0
  )

  const handleCreate = () => {
    setEditingProfile(null)
    setDialogOpen(true)
  }

  const handleEdit = (profile: ProxyProfile) => {
    setEditingProfile(profile)
    setDialogOpen(true)
  }

  const handleToggle = async (profile: ProxyProfile, enabled: boolean) => {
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

  const handleDelete = async (profile: ProxyProfile) => {
    if (!confirm(`Delete proxy profile "${profile.name}"? Any schedules using it will fall back to no proxy.`)) {
      return
    }
    setBusyId(profile.id)
    const res = await deleteProxyProfileAction(profile.id)
    setBusyId(null)
    if (res.success) {
      toast.success(`Deleted "${profile.name}"`)
      router.refresh()
    } else {
      toast.error(res.error || "Failed to delete profile")
    }
  }

  return (
    <div className="space-y-6">
      {/* Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 md:gap-5">
        <StatTile
          label="Proxy Profiles"
          value={initialProfiles.length}
          icon={Shield}
          iconClassName="text-primary"
          description={
            initialProfiles.length > 0
              ? `${enabledProfiles} of ${initialProfiles.length} enabled`
              : "No profiles configured"
          }
        />
        <StatTile
          label="Active Pool Endpoints"
          value={totalProxies}
          icon={Globe}
          iconClassName="text-emerald-500"
          description="Ready across all profiles"
          valueClassName={totalProxies > 0 ? "text-emerald-600 dark:text-emerald-400" : undefined}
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

      {/* Action Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className={sectionHeader}>Saved Profiles</h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Assign a default proxy profile per spider in Spider Settings, or pick one per run and schedule.
          </p>
        </div>
        {canManage && (
          <Button size="sm" onClick={handleCreate} className={addTriggerButton}>
            <Plus className="size-3.5" />
            <span>New Proxy Profile</span>
          </Button>
        )}
      </div>

      {/* Profiles List */}
      {initialProfiles.length === 0 ? (
        <EmptyState
          icon={Shield}
          title="No proxy profiles yet"
          description="Create a proxy profile with one or more proxy URLs. You can attach profiles to spider runs and schedules without changing your Scrapy code."
          className="rounded-2xl border-border/70 bg-card shadow-xs"
          action={
            canManage ? (
              <Button size="sm" onClick={handleCreate} className={addTriggerButton}>
                <Plus className="size-3.5" />
                <span>Create First Profile</span>
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 md:gap-5">
          {initialProfiles.map((profile) => {
            const strat = STRATEGY_META[profile.rotationStrategy] || STRATEGY_META.round_robin
            const StratIcon = strat.icon
            const activeCount = profile.activeProxies ?? profile.proxies.length
            const previewProxies = profile.proxies.slice(0, 3)
            const remaining = Math.max(0, profile.proxies.length - previewProxies.length)

            return (
              <div
                key={profile.id}
                className={cn(
                  cardPanel,
                  "p-5 flex flex-col justify-between gap-4 transition-all duration-200 hover:shadow-sm hover:border-border",
                  !profile.enabled && "opacity-65"
                )}
              >
                <div className="space-y-3">
                  {/* Top row */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <Shield className="size-5 stroke-[1.75] text-primary shrink-0 mt-0.5" />
                      <div className="min-w-0 space-y-1.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-sm font-semibold tracking-tight truncate">
                            {profile.name}
                          </h3>
                          <Badge variant="outline" className="text-[11px] gap-1 font-mono">
                            <StratIcon className="size-3" />
                            {strat.label}
                          </Badge>
                          <Badge variant="outline" className="text-[11px] font-mono">
                            {activeCount} {activeCount === 1 ? "proxy" : "proxies"}
                          </Badge>
                          {(profile.assignedSpidersCount || 0) > 0 && (
                            <Badge
                              variant="secondary"
                              className="text-[11px] gap-1 bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30"
                            >
                              <Bug className="size-3" />
                              Default for {profile.assignedSpidersCount}{" "}
                              {profile.assignedSpidersCount === 1 ? "spider" : "spiders"}
                            </Badge>
                          )}
                        </div>
                        {profile.description && (
                          <p className="text-xs text-muted-foreground line-clamp-2">
                            {profile.description}
                          </p>
                        )}
                      </div>
                    </div>

                    {canManage && (
                      <Switch
                        checked={profile.enabled}
                        disabled={busyId === profile.id}
                        onCheckedChange={(checked) => handleToggle(profile, checked)}
                        size="sm"
                        className="shrink-0"
                      />
                    )}
                  </div>

                  {/* Masked Proxy Preview */}
                  <div className="rounded-xl border border-border/70 bg-muted/30 p-3 space-y-1.5 font-mono text-xs">
                    {previewProxies.map((entry, idx) => (
                      <div key={idx} className="flex items-center justify-between gap-2">
                        <span className="truncate text-foreground/90">
                          {maskProxyUrl(entry.url)}
                        </span>
                        {entry.label && (
                          <span className="text-[11px] text-muted-foreground shrink-0 font-sans">
                            {entry.label}
                          </span>
                        )}
                      </div>
                    ))}
                    {remaining > 0 && (
                      <div className="text-[11px] text-muted-foreground pt-0.5 font-sans">
                        +{remaining} more {remaining === 1 ? "proxy" : "proxies"} in pool
                      </div>
                    )}
                  </div>

                  {/* Extra rules */}
                  {(profile.rotateOnStatus.length > 0 || profile.bypassDomains.length > 0) && (
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                      {profile.rotateOnStatus.length > 0 && (
                        <span>
                          Rotate on:{" "}
                          <span className="font-mono text-foreground">
                            {profile.rotateOnStatus.join(", ")}
                          </span>
                        </span>
                      )}
                      {profile.bypassDomains.length > 0 && (
                        <span>
                          Bypass:{" "}
                          <span className="font-mono text-foreground">
                            {profile.bypassDomains.join(", ")}
                          </span>
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Footer Actions */}
                {canManage && (
                  <div className="flex items-center justify-between pt-3 border-t border-border/60">
                    <span className="text-xs text-muted-foreground">
                      Set as default per spider in Spider Settings
                    </span>

                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        onClick={() => handleEdit(profile)}
                        className="gap-1.5 text-xs cursor-pointer"
                      >
                        <Pencil className="size-3.5" />
                        <span>Edit</span>
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        disabled={busyId === profile.id}
                        onClick={() => handleDelete(profile)}
                        className="gap-1.5 text-xs text-muted-foreground hover:text-destructive cursor-pointer"
                      >
                        <Trash2 className="size-3.5" />
                        <span>Delete</span>
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      <ProxyProfileDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        profileToEdit={editingProfile}
        onSuccess={() => router.refresh()}
      />
    </div>
  )
}
