"use client"

import { useState } from "react"
import {
  HardDrive,
  Cloud,
  Database,
  Plus,
  MoreVertical,
  Star,
  Trash2,
  Edit2,
  CheckCircle2,
  Loader2,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { EmptyState } from "@/components/shared/empty-state"
import { headerBanner, cardPanel, sectionHeader, addTriggerButton, getStorageProviderIconClass } from "@/lib/ui-classes"
import { cn } from "@/lib/utils"
import { toast } from "sonner"
import { StorageDialog } from "./storage-dialog"
import { ConfirmDialog } from "@/components/shared/confirm-dialog"
import { setDefaultStorageAction, deleteStorageAction, testStorageConnectionAction } from "../actions/storage-actions"
import type { Storage, StorageType } from "../types"

interface StorageListProps {
  projectId: string
  storages: Storage[]
  onRefresh?: () => void
}

export function StorageList({ projectId, storages, onRefresh }: StorageListProps) {
  const [isCreateOpen, setIsCreateOpen] = useState(false)
  const [editingStorage, setEditingStorage] = useState<Storage | null>(null)
  const [storageToDelete, setStorageToDelete] = useState<Storage | null>(null)
  const [loadingId, setLoadingId] = useState<string | null>(null)

  const handleConfirmDelete = async () => {
    if (!storageToDelete) return
    const storage = storageToDelete

    setLoadingId(storage.id)
    try {
      const res = await deleteStorageAction(storage.id, projectId)
      if (res.success) {
        toast.success("Storage destination deleted")
        onRefresh?.()
      } else {
        toast.error(res.error || "Failed to delete storage")
      }
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setLoadingId(null)
      setStorageToDelete(null)
    }
  }

  const handleSetDefault = async (storage: Storage) => {
    setLoadingId(storage.id)
    try {
      const res = await setDefaultStorageAction(storage.id, projectId)
      if (res.success) {
        toast.success(`"${storage.name}" is now the default storage destination`)
        onRefresh?.()
      } else {
        toast.error(res.error || "Failed to set default storage")
      }
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setLoadingId(null)
    }
  }

  const handleTest = async (storage: Storage) => {
    setLoadingId(storage.id)
    try {
      const res = await testStorageConnectionAction({
        type: storage.type,
        config: storage.config,
      })
      if (res.success) {
        toast.success(res.message || "Connection verified successfully")
      } else {
        toast.error(res.error || "Connection test failed")
      }
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setLoadingId(null)
    }
  }

  const getProviderIcon = (type: StorageType) => {
    const iconClass = getStorageProviderIconClass(type)
    switch (type) {
      case "s3":
        return <Cloud className={`size-5 ${iconClass}`} />
      case "filesystem":
        return <HardDrive className={`size-5 ${iconClass}`} />
      case "postgres":
      default:
        return <Database className={`size-5 ${iconClass}`} />
    }
  }

  return (
    <div className="space-y-6">
      {/* Top Banner & Add Button */}
      <div className={headerBanner}>
        <div className="space-y-1">
          <h2 className={sectionHeader}>
            Crawl Output Storage Backends
          </h2>
          <p className="text-xs text-muted-foreground">
            Configure S3 buckets, local filesystem directories, or PostgreSQL databases for storing scraped items.
          </p>
        </div>

        <Button
          onClick={() => setIsCreateOpen(true)}
          size="sm"
          className={addTriggerButton}
        >
          <Plus className="size-4" />
          <span>Add Storage</span>
        </Button>
      </div>

      {/* Storage Cards Grid */}
      {storages.length === 0 ? (
        <EmptyState
          icon={HardDrive}
          title="No custom storage configured"
          description="By default, crawl items are stored directly in PostgreSQL. You can add S3-compatible buckets or local directory storage for streaming large crawls."
          action={
            <Button size="sm" onClick={() => setIsCreateOpen(true)} className={addTriggerButton}>
              <Plus className="size-4" />
              <span>Add Storage Destination</span>
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {storages.map((storage) => {
            const format = storage.config?.format || "JSONL"
            const isS3 = storage.type === "s3"
            const isFS = storage.type === "filesystem"

            return (
              <div
                key={storage.id}
                className={cn(
                  cardPanel,
                  "relative flex flex-col justify-between p-4 transition-all",
                  storage.isDefault ? "border-primary/50 bg-primary/5" : "hover:border-border/80"
                )}
              >
                <div>
                  {/* Card Header */}
                  <div className="flex items-start justify-between gap-2 mb-3">
                    <div className="flex items-center gap-2.5">
                      <div className="p-2 rounded-sm bg-muted/60">
                        {getProviderIcon(storage.type)}
                      </div>
                      <div>
                        <div className="flex items-center gap-1.5">
                          <span className="text-sm font-semibold text-foreground">
                            {storage.name}
                          </span>
                          {storage.isDefault && (
                            <Badge
                              variant="default"
                              className="text-xs px-1.5 py-0 h-4 font-mono uppercase"
                            >
                              Default
                            </Badge>
                          )}
                        </div>
                        <span className="text-xs text-muted-foreground font-mono uppercase">
                          {storage.type}
                        </span>
                      </div>
                    </div>

                    <DropdownMenu>
                      <DropdownMenuTrigger
                        render={
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            className="text-muted-foreground hover:text-foreground cursor-pointer"
                          >
                            <MoreVertical className="size-3.5" />
                          </Button>
                        }
                      />
                      <DropdownMenuContent align="end" className="w-44">
                        {!storage.isDefault && (
                          <DropdownMenuItem
                            onClick={() => handleSetDefault(storage)}
                            className="cursor-pointer gap-2 text-xs"
                          >
                            <Star className="size-3.5" />
                            <span>Set as Default</span>
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuItem
                          onClick={() => handleTest(storage)}
                          className="cursor-pointer gap-2 text-xs"
                        >
                          <CheckCircle2 className="size-3.5" />
                          <span>Test Connection</span>
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() => setEditingStorage(storage)}
                          className="cursor-pointer gap-2 text-xs"
                        >
                          <Edit2 className="size-3.5" />
                          <span>Edit Configuration</span>
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          onClick={() => setStorageToDelete(storage)}
                          className="cursor-pointer gap-2 text-xs text-rose-500 focus:text-rose-500"
                        >
                          <Trash2 className="size-3.5" />
                          <span>Delete</span>
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>

                  {/* Configuration Details */}
                  <div className="space-y-1.5 text-xs text-muted-foreground py-2 border-t border-border/60">
                    <div className="flex items-center justify-between">
                      <span>Format:</span>
                      <Badge variant="outline" className="font-mono text-xs">
                        {format}
                      </Badge>
                    </div>

                    {isS3 && (
                      <>
                        <div className="flex items-center justify-between">
                          <span>Bucket:</span>
                          <span className="font-mono text-foreground font-medium truncate max-w-[160px]">
                            {storage.config?.bucket || "—"}
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span>Region:</span>
                          <span className="font-mono text-foreground">
                            {storage.config?.region || "us-east-1"}
                          </span>
                        </div>
                        {storage.config?.endpoint && (
                          <div className="flex items-center justify-between">
                            <span>Endpoint:</span>
                            <span className="font-mono text-foreground truncate max-w-[160px]">
                              {storage.config.endpoint}
                            </span>
                          </div>
                        )}
                      </>
                    )}

                    {isFS && (
                      <div className="flex items-center justify-between">
                        <span>Directory:</span>
                        <span className="font-mono text-foreground truncate max-w-[160px]">
                          {storage.config?.basePath || "./data/crawls"}
                        </span>
                      </div>
                    )}

                    {storage.type === "postgres" && (
                      <div className="flex items-center justify-between">
                        <span>Target:</span>
                        <span className="font-mono text-foreground">crawl_items table</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Card Footer */}
                <div className="pt-3 mt-3 border-t border-border/60 flex items-center justify-between text-xs text-muted-foreground">
                  <span>{storage.runsCount || 0} runs executed</span>
                  <Button
                    variant="ghost"
                    size="xs"
                    onClick={() => handleTest(storage)}
                    disabled={loadingId === storage.id}
                    className="text-xs h-6 text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    {loadingId === storage.id ? (
                      <Loader2 className="size-3 animate-spin mr-1" />
                    ) : null}
                    Test
                  </Button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Dialogs */}
      <StorageDialog
        open={isCreateOpen}
        onOpenChange={setIsCreateOpen}
        projectId={projectId}
        onSuccess={onRefresh}
      />

      {editingStorage && (
        <StorageDialog
          open={Boolean(editingStorage)}
          onOpenChange={(open) => !open && setEditingStorage(null)}
          projectId={projectId}
          storageToEdit={editingStorage}
          onSuccess={onRefresh}
        />
      )}

      {/* Delete Confirmation Dialog */}
      <ConfirmDialog
        open={Boolean(storageToDelete)}
        onOpenChange={(open: boolean) => !open && setStorageToDelete(null)}
        title="Delete Storage Destination"
        description={`Are you sure you want to permanently delete storage destination "${storageToDelete?.name}"? Runs referencing this destination will fall back to local disk storage.`}
        confirmText="Delete Destination"
        variant="destructive"
        loading={loadingId === storageToDelete?.id}
        onConfirm={handleConfirmDelete}
      />
    </div>
  )
}
