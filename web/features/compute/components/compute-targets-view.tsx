"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Server, Cloud, Plus, Pencil, Trash2, Bug, Lock } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Switch } from "@/components/ui/switch"
import { cn } from "@/lib/utils"
import { cardPanel } from "@/lib/ui-classes"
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
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className={cn(cardPanel, "p-4 flex items-center justify-between")}>
          <div>
            <p className="text-xs text-muted-foreground">Total Cloud Targets</p>
            <p className="text-2xl font-bold mt-0.5">{initialTargets.length}</p>
          </div>
          <div className="size-9 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
            <Server className="size-4" />
          </div>
        </div>

        <div className={cn(cardPanel, "p-4 flex items-center justify-between")}>
          <div>
            <p className="text-xs text-muted-foreground">AWS ECS Fargate</p>
            <p className="text-2xl font-bold mt-0.5">{awsCount}</p>
          </div>
          <div className="size-9 rounded-lg bg-amber-500/10 text-amber-500 flex items-center justify-center">
            <Cloud className="size-4" />
          </div>
        </div>

        <div className={cn(cardPanel, "p-4 flex items-center justify-between")}>
          <div>
            <p className="text-xs text-muted-foreground">Google Cloud Run Jobs</p>
            <p className="text-2xl font-bold mt-0.5">{gcpCount}</p>
          </div>
          <div className="size-9 rounded-lg bg-blue-500/10 text-blue-500 flex items-center justify-center">
            <Cloud className="size-4" />
          </div>
        </div>
      </div>

      {/* Action Bar */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-sm font-semibold">Remote Container Runners</h2>
          <p className="text-xs text-muted-foreground">
            Run spider containers on AWS ECS Fargate or Google Cloud Run Jobs. Local Docker remains available by default.
          </p>
        </div>
        {canManage && (
          <Button size="sm" onClick={handleCreate} className="gap-1.5 cursor-pointer">
            <Plus className="size-3.5" />
            <span>Add Compute Target</span>
          </Button>
        )}
      </div>

      {/* Targets Grid */}
      {initialTargets.length === 0 ? (
        <div className={cn(cardPanel, "p-10 text-center space-y-3")}>
          <div className="mx-auto size-11 rounded-full bg-muted flex items-center justify-center">
            <Server className="size-5 text-muted-foreground" />
          </div>
          <div className="space-y-1">
            <p className="text-sm font-semibold">No remote compute targets configured</p>
            <p className="text-xs text-muted-foreground max-w-md mx-auto">
              Connect an AWS ECS Fargate cluster or Google Cloud Run Job to execute crawlers in cloud containers and stream scraped items back automatically.
            </p>
          </div>
          {canManage && (
            <Button size="sm" onClick={handleCreate} className="gap-1.5 cursor-pointer">
              <Plus className="size-3.5" />
              <span>Add First Compute Target</span>
            </Button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {initialTargets.map((target) => {
            const isAws = target.type === "aws_ecs"
            const cfg = target.config || {}
            return (
              <div
                key={target.id}
                className={cn(
                  cardPanel,
                  "p-4 flex flex-col justify-between gap-3 transition-opacity",
                  !target.enabled && "opacity-65"
                )}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm font-semibold truncate">{target.name}</h3>
                        <Badge
                          variant="secondary"
                          className={cn(
                            "text-[10px] gap-1",
                            isAws
                              ? "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                              : "bg-blue-500/15 text-blue-600 dark:text-blue-400"
                          )}
                        >
                          <Cloud className="size-2.5" />
                          {isAws ? "AWS ECS" : "GCP Cloud Run"}
                        </Badge>
                        {cfg.region && (
                          <Badge variant="outline" className="text-[10px] font-mono">
                            {cfg.region}
                          </Badge>
                        )}
                        {(target.assignedSpidersCount || 0) > 0 && (
                          <Badge variant="outline" className="text-[10px] gap-1">
                            <Bug className="size-2.5" />
                            {target.assignedSpidersCount}{" "}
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

                    {canManage && (
                      <Switch
                        checked={target.enabled}
                        disabled={busyId === target.id}
                        onCheckedChange={(checked) => handleToggle(target, checked)}
                        size="sm"
                      />
                    )}
                  </div>

                  {/* Config summary */}
                  <div className="rounded-md border border-border bg-muted/30 p-2.5 space-y-1 font-mono text-[11px]">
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
                    <div className="flex justify-between gap-2 pt-1 border-t border-border/50">
                      <span className="text-muted-foreground font-sans flex items-center gap-1">
                        <Lock className="size-2.5" /> Credentials
                      </span>
                      <span className="truncate">
                        {target.hasCredentials
                          ? target.credentialsPreview || "Saved"
                          : "Worker default IAM / ADC"}
                      </span>
                    </div>
                  </div>
                </div>

                {canManage && (
                  <div className="flex items-center justify-between pt-2 border-t border-border/60">
                    <span className="text-[11px] text-muted-foreground">
                      Set as default per spider in Spider Settings
                    </span>
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        onClick={() => handleEdit(target)}
                        className="gap-1 text-xs cursor-pointer"
                      >
                        <Pencil className="size-3" />
                        <span>Edit</span>
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        disabled={busyId === target.id}
                        onClick={() => handleDelete(target)}
                        className="gap-1 text-xs text-muted-foreground hover:text-destructive cursor-pointer"
                      >
                        <Trash2 className="size-3" />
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
