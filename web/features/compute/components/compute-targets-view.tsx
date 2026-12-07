"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Server, Cloud, Container, Plus, Pencil, Trash2, Bug, Lock } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Switch } from "@/components/ui/switch"
import { StatTile } from "@/components/shared/stat-tile"
import { EmptyState } from "@/components/shared/empty-state"
import { cn } from "@/lib/utils"
import { cardPanel, sectionHeader, addTriggerButton } from "@/lib/ui-classes"
import { toast } from "sonner"
import {
  deleteComputeTargetAction,
  toggleComputeTargetAction,
} from "../actions/compute-actions"
import { ComputeTargetDialog } from "./compute-target-dialog"
import type { ComputeTarget } from "../types"

interface ComputeTargetsViewProps {
  initialTargets: ComputeTarget[]
  canManage: boolean
}

export function ComputeTargetsView({
  initialTargets,
  canManage,
}: ComputeTargetsViewProps) {
  const router = useRouter()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingTarget, setEditingTarget] = useState<ComputeTarget | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  const enabledTargets = initialTargets.filter((t) => t.enabled).length
  const awsCount = initialTargets.filter((t) => t.type === "aws_ecs").length
  const gcpCount = initialTargets.filter((t) => t.type === "gcp_cloud_run").length

  const handleCreate = () => {
    setEditingTarget(null)
    setDialogOpen(true)
  }

  const handleEdit = (target: ComputeTarget) => {
    setEditingTarget(target)
    setDialogOpen(true)
  }

  const handleToggle = async (target: ComputeTarget, enabled: boolean) => {
    setBusyId(target.id)
    const res = await toggleComputeTargetAction(target.id, enabled)
    setBusyId(null)
    if (res.success) {
      toast.success(enabled ? `Enabled "${target.name}"` : `Disabled "${target.name}"`)
      router.refresh()
    } else {
      toast.error(res.error || "Failed to update compute target")
    }
  }

  const handleDelete = async (target: ComputeTarget) => {
    if (!confirm(`Delete compute target "${target.name}"? Spiders using it will fall back to Local Docker.`)) {
      return
    }
    setBusyId(target.id)
    const res = await deleteComputeTargetAction(target.id)
    setBusyId(null)
    if (res.success) {
      toast.success(`Deleted "${target.name}"`)
      router.refresh()
    } else {
      toast.error(res.error || "Failed to delete compute target")
    }
  }

  return (
    <div className="space-y-6">
      {/* Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 md:gap-5">
        <StatTile
          label="Total Cloud Targets"
          value={initialTargets.length}
          icon={Server}
          iconClassName="text-primary"
          description={
            initialTargets.length > 0
              ? `${enabledTargets} of ${initialTargets.length} enabled`
              : "No targets configured"
          }
        />
        <StatTile
          label="AWS ECS Fargate"
          value={awsCount}
          icon={Container}
          iconClassName="text-amber-500"
          description="Elastic Container Service runners"
        />
        <StatTile
          label="Google Cloud Run Jobs"
          value={gcpCount}
          icon={Cloud}
          iconClassName="text-blue-500"
          description="Serverless container job runners"
        />
      </div>

      {/* Action Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className={sectionHeader}>Remote Container Runners</h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Run spider containers on AWS ECS Fargate or Google Cloud Run Jobs. Local Docker remains available by default.
          </p>
        </div>
        {canManage && (
          <Button size="sm" onClick={handleCreate} className={addTriggerButton}>
            <Plus className="size-3.5" />
            <span>Add Compute Target</span>
          </Button>
        )}
      </div>

      {/* Targets Grid */}
      {initialTargets.length === 0 ? (
        <EmptyState
          icon={Server}
          title="No remote compute targets configured"
          description="Connect an AWS ECS Fargate cluster or Google Cloud Run Job to execute crawlers in cloud containers and stream scraped items back automatically."
          className="rounded-2xl border-border/70 bg-card shadow-xs"
          action={
            canManage ? (
              <Button size="sm" onClick={handleCreate} className={addTriggerButton}>
                <Plus className="size-3.5" />
                <span>Add First Compute Target</span>
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 md:gap-5">
          {initialTargets.map((target) => {
            const isAws = target.type === "aws_ecs"
            const TargetIcon = isAws ? Container : Cloud
            const cfg = target.config || {}
            return (
              <div
                key={target.id}
                className={cn(
                  cardPanel,
                  "p-5 flex flex-col justify-between gap-4 transition-all duration-200 hover:shadow-sm hover:border-border",
                  !target.enabled && "opacity-65"
                )}
              >
                <div className="space-y-3">
                  {/* Top row */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <TargetIcon
                        className={cn(
                          "size-5 stroke-[1.75] shrink-0 mt-0.5",
                          isAws ? "text-amber-500" : "text-blue-500"
                        )}
                      />
                      <div className="min-w-0 space-y-1.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-sm font-semibold tracking-tight truncate">
                            {target.name}
                          </h3>
                          <Badge
                            variant="secondary"
                            className={cn(
                              "text-[11px] gap-1",
                              isAws
                                ? "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                                : "bg-blue-500/15 text-blue-600 dark:text-blue-400"
                            )}
                          >
                            <TargetIcon className="size-3" />
                            {isAws ? "AWS ECS" : "GCP Cloud Run"}
                          </Badge>
                          {cfg.region && (
                            <Badge variant="outline" className="text-[11px] font-mono">
                              {cfg.region}
                            </Badge>
                          )}
                          {(target.assignedSpidersCount || 0) > 0 && (
                            <Badge
                              variant="secondary"
                              className="text-[11px] gap-1 bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30"
                            >
                              <Bug className="size-3" />
                              Default for {target.assignedSpidersCount}{" "}
                              {target.assignedSpidersCount === 1 ? "spider" : "spiders"}
                            </Badge>
                          )}
                        </div>
                        {target.description && (
                          <p className="text-xs text-muted-foreground line-clamp-2">
                            {target.description}
                          </p>
                        )}
                      </div>
                    </div>

                    {canManage && (
                      <Switch
                        checked={target.enabled}
                        disabled={busyId === target.id}
                        onCheckedChange={(checked) => handleToggle(target, checked)}
                        size="sm"
                        className="shrink-0"
                      />
                    )}
                  </div>

                  {/* Config summary */}
                  <div className="rounded-xl border border-border/70 bg-muted/30 p-3 space-y-1.5 font-mono text-xs">
                    {isAws ? (
                      <>
                        <div className="flex justify-between gap-2">
                          <span className="text-muted-foreground font-sans">Cluster</span>
                          <span className="truncate">{cfg.cluster || "—"}</span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-muted-foreground font-sans">Task Definition</span>
                          <span className="truncate">{cfg.taskDefinition || "—"}</span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-muted-foreground font-sans">Launch Type</span>
                          <span>{cfg.launchType || "FARGATE"}</span>
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="flex justify-between gap-2">
                          <span className="text-muted-foreground font-sans">GCP Project</span>
                          <span className="truncate">{cfg.projectId || "—"}</span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-muted-foreground font-sans">Cloud Run Job</span>
                          <span className="truncate">{cfg.jobName || "—"}</span>
                        </div>
                      </>
                    )}
                    <div className="flex justify-between gap-2 pt-1.5 border-t border-border/50">
                      <span className="text-muted-foreground font-sans flex items-center gap-1">
                        <Lock className="size-3" /> Credentials
                      </span>
                      <span className="truncate">
                        {target.hasCredentials
                          ? target.credentialsPreview || "Saved"
                          : "Worker default IAM / ADC"}
                      </span>
                    </div>
                  </div>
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
                        onClick={() => handleEdit(target)}
                        className="gap-1.5 text-xs cursor-pointer"
                      >
                        <Pencil className="size-3.5" />
                        <span>Edit</span>
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        disabled={busyId === target.id}
                        onClick={() => handleDelete(target)}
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

      <ComputeTargetDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        targetToEdit={editingTarget}
        onSuccess={() => router.refresh()}
      />
    </div>
  )
}
