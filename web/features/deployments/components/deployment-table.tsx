"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import {
  Layers,
  GitCommit,
  GitBranch,
  Trash2,
  Hash,
  Play,
  Loader2,
  FileText,
  CheckCircle2,
  XCircle,
  AlertTriangle,
} from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { CopyButton } from "@/components/shared/copy-button"
import { EmptyState } from "@/components/shared/empty-state"
import { RelativeTime } from "@/components/shared/relative-time"
import { cn, truncateId } from "@/lib/utils"
import { getStatusPillStyle } from "@/lib/status-styles"
import { tableShell } from "@/lib/ui-classes"
import { deleteDeploymentAction } from "../actions/deployment-actions"
import { RetryDeploymentButton } from "./retry-deployment-button"
import { DeploymentBuildLogs } from "./deployment-build-logs"
import type { Deployment } from "../types"

import { ConfirmDialog } from "@/components/shared/confirm-dialog"

interface DeploymentTableProps {
  deployments: Deployment[]
  projectId: string
  onRunSpider?: (deploymentId: string) => void
}

export function DeploymentTable({ deployments, projectId, onRunSpider }: DeploymentTableProps) {
  const router = useRouter()
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [deploymentToDelete, setDeploymentToDelete] = useState<Deployment | null>(null)
  const [selectedLogsDeployment, setSelectedLogsDeployment] = useState<Deployment | null>(null)

  const [imageStatuses, setImageStatuses] = useState<
    Record<string, { exists: boolean; location: "local" | "registry" | "none"; error?: string }>
  >({})
  const [loadingImages, setLoadingImages] = useState(false)

  useEffect(() => {
    if (!deployments || deployments.length === 0) return
    let isMounted = true
    setLoadingImages(true)

    fetch(`/api/projects/${projectId}/deployments/check-images`)
      .then((r) => r.json())
      .then((data) => {
        if (isMounted && data.success && data.data) {
          setImageStatuses(data.data)
        }
      })
      .catch((e) => console.error("Error checking deployment images:", e))
      .finally(() => {
        if (isMounted) setLoadingImages(false)
      })

    return () => {
      isMounted = false
    }
  }, [projectId, deployments.length])

  const handleConfirmDelete = async () => {
    if (!deploymentToDelete) return
    const { id } = deploymentToDelete

    setDeletingId(id)
    try {
      const res = await deleteDeploymentAction(id, projectId)
      if (res.success) {
        toast.success("Deployment deleted")
        router.refresh()
      } else {
        toast.error(res.error || "Failed to delete deployment")
      }
    } catch {
      toast.error("Failed to delete deployment")
    } finally {
      setDeletingId(null)
      setDeploymentToDelete(null)
    }
  }

  // Auto-refresh while any deployment is still building, so statuses and build
  // errors update in-place without a manual page refresh.
  const hasBuilding = deployments.some((d) =>
    ["QUEUED", "CLONING", "BUILDING", "STORING", "VALIDATING"].includes(d.status)
  )

  useEffect(() => {
    if (!hasBuilding) return
    const timer = setInterval(() => {
      router.refresh()
    }, 2500)
    return () => clearInterval(timer)
  }, [hasBuilding, router])

  if (!deployments || deployments.length === 0) {
    return (
      <EmptyState
        icon={Layers}
        title="No deployments registered"
        description="Deployments reference immutable Docker images built automatically on git push or triggered from GitHub."
      />
    )
  }

  return (
    <>
      <div className={`${tableShell} w-full`}>
        <div className="overflow-x-auto w-full">
          <table className="w-full text-sm text-left">
            <thead className="bg-muted/40 text-muted-foreground font-semibold border-b border-border">
              <tr>
                <th className="px-5 py-3.5">Version</th>
                <th className="px-5 py-3.5">Docker Image</th>
                <th className="px-5 py-3.5">Commit / Branch</th>
                <th className="px-5 py-3.5">Status</th>
                <th className="px-5 py-3.5">Registered</th>
                <th className="px-5 py-3.5 text-center">Runs</th>
                <th className="px-5 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {deployments.map((d) => {
                const isBuilding = d.status === "BUILDING" || d.status === "QUEUED" || d.status === "VALIDATING"
                const isFailed = d.status === "FAILED" || d.status === "VALIDATION_FAILED"
                const isReady = d.status === "READY"
                const style = getStatusPillStyle(d.status || "READY")
                const imgCheck = imageStatuses[d.id]

                return (
                  <tr key={d.id} className="hover:bg-muted/20 transition-colors">
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono font-bold text-foreground text-xs">
                          {d.version || "—"}
                        </span>
                        {d.isLatest && (
                          <Badge variant="info">
                            Latest
                          </Badge>
                        )}
                      </div>
                    </td>
                    <td className="px-5 py-3.5 font-mono font-medium text-foreground">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Link
                          href={`/projects/${projectId}/deployments/${d.id}`}
                          className="truncate max-w-sm font-semibold hover:underline hover:text-primary"
                        >
                          {d.image}
                        </Link>
                        <CopyButton value={d.image} label="Image reference copied" />
                        {imgCheck ? (
                          imgCheck.exists === true ? (
                            <Badge
                              variant={imgCheck.location === "local" ? "success" : "info"}
                              className="text-[10px] h-4 px-1.5 font-sans font-medium shrink-0 gap-1"
                              title={
                                imgCheck.location === "local"
                                  ? "Image verified present in local Docker engine"
                                  : "Image verified present in remote container registry"
                              }
                            >
                              <CheckCircle2 className="size-2.5 text-current shrink-0" />
                              <span>{imgCheck.location === "local" ? "Local" : "In Registry"}</span>
                            </Badge>
                          ) : imgCheck.exists === false ? (
                            <Badge
                              variant="destructive"
                              className="text-[10px] h-4 px-1.5 font-sans font-medium shrink-0 gap-1"
                              title={imgCheck.error || "Image not found in local Docker or connected registry"}
                            >
                              <AlertTriangle className="size-2.5 text-current shrink-0" />
                              <span>Image Missing</span>
                            </Badge>
                          ) : (
                            <Badge
                              variant="outline"
                              className="text-[10px] h-4 px-1.5 font-sans font-medium shrink-0 gap-1 text-muted-foreground"
                              title={imgCheck.error || "Image availability unverified (Docker engine check unavailable)"}
                            >
                              <span>Unverified</span>
                            </Badge>
                          )
                        ) : loadingImages ? (
                          <span className="text-[10px] font-sans text-muted-foreground flex items-center gap-1">
                            <Loader2 className="size-2.5 animate-spin text-muted-foreground" />
                            <span>checking image...</span>
                          </span>
                        ) : null}
                      </div>
                      {d.imageDigest && (
                        <div className="flex items-center gap-1.5 text-xs text-muted-foreground mt-0.5">
                          <Hash className="size-3 text-muted-foreground" />
                          <span className="font-mono">{truncateId(d.imageDigest, 22)}</span>
                          <CopyButton value={d.imageDigest} size="icon-xs" label="Image digest copied" />
                        </div>
                      )}
                    </td>

                    <td className="px-5 py-3.5 font-mono text-muted-foreground">
                      <div className="flex flex-col gap-0.5">
                        {d.gitCommit ? (
                          <div className="flex items-center gap-1 text-foreground font-medium">
                            <GitCommit className="size-3.5 text-muted-foreground" />
                            <span>{truncateId(d.gitCommit, 8)}</span>
                            <CopyButton value={d.gitCommit} size="icon-xs" label="Commit SHA copied" />
                          </div>
                        ) : (
                          <span>—</span>
                        )}
                        {d.gitBranch && (
                          <div className="flex items-center gap-1 text-xs text-muted-foreground">
                            <GitBranch className="size-3" />
                            <span>{d.gitBranch}</span>
                          </div>
                        )}
                      </div>
                    </td>

                    <td className="px-5 py-3.5">
                      <Badge
                        variant="outline"
                        onClick={() => d.buildLogs && setSelectedLogsDeployment(d)}
                        className={cn(
                          "text-xs capitalize font-medium gap-1.5 select-none rounded-sm px-2 py-0.5",
                          style.bgClass,
                          style.textClass,
                          style.borderClass,
                          d.buildLogs ? "cursor-pointer hover:opacity-80" : ""
                        )}
                      >
                        {isBuilding ? (
                          <Loader2 className="size-3 animate-spin text-current" />
                        ) : isReady ? (
                          <CheckCircle2 className="size-3 text-current" />
                        ) : isFailed ? (
                          <XCircle className="size-3 text-current" />
                        ) : (
                          <span className={cn("size-1.5 rounded-full shrink-0", style.dotClass)} />
                        )}
                        <span>{d.status || "Ready"}</span>
                        {d.buildLogs && <FileText className="size-3 ml-0.5 opacity-70 text-current" />}
                      </Badge>
                    </td>

                    <td className="px-5 py-3.5 text-muted-foreground">
                      <RelativeTime date={d.createdAt} />
                    </td>

                    <td className="px-5 py-3.5 text-center font-mono font-bold text-foreground">
                      {d.runsCount ?? 0}
                    </td>

                    <td className="px-5 py-3.5 text-right">
                      <div className="flex items-center justify-end gap-2">
                        {onRunSpider && isReady && (
                          <Button
                            size="xs"
                            variant="outline"
                            onClick={() => onRunSpider(d.id)}
                            className="gap-1 font-sans cursor-pointer"
                          >
                            <Play className="size-3 text-primary" />
                            <span>Run</span>
                          </Button>
                        )}

                        {isFailed && (
                          <RetryDeploymentButton deploymentId={d.id} projectId={projectId} />
                        )}

                        <Button
                          size="icon-xs"
                          variant="ghost"
                          onClick={() => setDeploymentToDelete(d)}
                          disabled={deletingId === d.id}
                          className="text-muted-foreground hover:text-destructive cursor-pointer"
                          title="Delete deployment"
                        >
                          {deletingId === d.id ? (
                            <Loader2 className="size-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="size-3.5" />
                          )}
                        </Button>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Delete Confirmation Dialog */}
      <ConfirmDialog
        open={Boolean(deploymentToDelete)}
        onOpenChange={(open) => !open && setDeploymentToDelete(null)}
        title="Delete Deployment"
        description={`Are you sure you want to permanently delete deployment "${deploymentToDelete?.image}"? Any active references will be invalidated.`}
        confirmText="Delete Deployment"
        variant="destructive"
        loading={deletingId === deploymentToDelete?.id}
        onConfirm={handleConfirmDelete}
      />

      {/* Build Logs Modal */}
      <Dialog
        open={!!selectedLogsDeployment}
        onOpenChange={(open) => !open && setSelectedLogsDeployment(null)}
      >
        <DialogContent className="sm:max-w-2xl rounded-sm p-5">
          <DialogHeader className="space-y-1 pb-1">
            <div className="flex items-center gap-2">
              <FileText className="size-4 text-primary shrink-0" />
              <DialogTitle className="text-base font-semibold">Deployment Build Logs</DialogTitle>
            </div>
            <DialogDescription className="font-mono text-xs truncate">
              {selectedLogsDeployment?.image}
            </DialogDescription>
          </DialogHeader>

          {selectedLogsDeployment && (
            <DeploymentBuildLogs
              deploymentId={selectedLogsDeployment.id}
              projectId={projectId}
              initialLogs={selectedLogsDeployment.buildLogs}
              initialStatus={selectedLogsDeployment.status}
              maxHeight="max-h-96"
              hideViewLink
              onStatusComplete={() => {
                router.refresh()
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
