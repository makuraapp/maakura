"use client"

import { useState, useCallback } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import {
  Download,
  Loader2,
  CheckCircle2,
  XCircle,
  Clock,
  Link2,
  Copy,
  RefreshCw,
  ExternalLink,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { toast } from "sonner"
import { createExportAction, getExportsAction, getShareLinksAction } from "../actions/export-actions"
import type { ExportJob, ExportFormat, ExportLink } from "../types"
import { EXPORT_FORMATS } from "../types"

interface DownloadDialogProps {
  runId: string
  runStatus: string
  itemsTotal?: number
  onViewAllExports?: () => void
  className?: string
}

export function DownloadDialog({
  runId,
  runStatus,
  itemsTotal = 0,
  onViewAllExports,
  className,
}: DownloadDialogProps) {
  const [open, setOpen] = useState(false)
  const queryClient = useQueryClient()
  const [selectedFormat, setSelectedFormat] = useState<ExportFormat>("csv")
  const [copied, setCopied] = useState(false)

  const isRunning = ["QUEUED", "STARTING", "RUNNING"].includes(runStatus)

  const exportsQuery = useQuery({
    queryKey: ["exports", runId],
    queryFn: async () => {
      const res = await getExportsAction(runId)
      return res.success ? (res.data || []) : []
    },
    enabled: open,
    refetchInterval: (query) => {
      const data = query.state.data as ExportJob[] | undefined
      if (!data) return false
      const hasProcessing = data.some((e) => e.status === "QUEUED" || e.status === "PROCESSING")
      return hasProcessing ? 2000 : false
    },
  })

  const createMutation = useMutation({
    mutationFn: async (format: ExportFormat) => {
      const res = await createExportAction(runId, format)
      if (!res.success) throw new Error(res.error)
      return res as { success: true; data: ExportJob; shareLink: ExportLink }
    },
    onSuccess: (job) => {
      toast.success(`Export (${job.format.toUpperCase()}) created`)
      queryClient.invalidateQueries({ queryKey: ["exports", runId] })
    },
    onError: (err: Error) => {
      toast.error(err.message || "Failed to create export")
    },
  })

  const shareMutation = useMutation({
    mutationFn: async (exportJobId: string) => {
      const res = await createShareLinkAction(exportJobId)
      if (!res.success) throw new Error(res.error)
      return res.data as ExportLink
    },
  })

  const handleGenerate = () => {
    createMutation.mutate(selectedFormat)
  }

  const getPublicUrl = (token: string) => {
    const base = typeof window !== "undefined" ? window.location.origin : ""
    return `${base}/share/${token}`
  }

  const handleCopyPublicLink = async (job: ExportJob) => {
    let token = job.shareToken
    if (!token) {
      try {
        const link = await shareMutation.mutateAsync(job.id)
        token = link?.token
      } catch (err: any) {
        toast.error("Failed to generate share link: " + err.message)
        return
      }
    }

    if (token) {
      const url = getPublicUrl(token)
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
      toast.success("Public download link copied to clipboard")
    }
  }

  const handleDownload = (job: ExportJob) => {
    const a = document.createElement("a")
    if (job.shareToken) {
      a.href = `/share/${job.shareToken}`
    } else {
      a.href = `/api/runs/${runId}/exports/${job.id}/download`
    }
    a.download = ""
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
  }

  const formatSize = (bytes: number | null) => {
    if (!bytes) return "—"
    if (bytes < 1024) return `${bytes} B`
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  }

  const exports = (exportsQuery.data || []) as ExportJob[]
  // Find only the latest export of the currently selected format
  const latestExport = exports.find((e) => e.format === selectedFormat)
  const isSelectedGenerating =
    createMutation.isPending && createMutation.variables === selectedFormat

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button
            size="sm"
            className={cn("gap-1.5 cursor-pointer", className)}
          />
        }
      >
        <Download className="size-3.5" />
        <span>Download Dataset</span>
      </DialogTrigger>

      <DialogContent>
        <DialogHeader>
          <div className="flex items-center gap-2">
            <Download className="size-4 shrink-0" />
            <DialogTitle>Export Crawl Data</DialogTitle>
          </div>
          <DialogDescription>
            Download or share a public link to the crawled dataset.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* Active run info notice */}
          {isRunning && (
            <div className="flex items-center gap-2 p-2.5 rounded-md bg-blue-500/10 border border-blue-500/20 text-blue-600 dark:text-blue-400 text-xs">
              <Loader2 className="size-3.5 shrink-0 animate-spin" />
              <span>
                Crawl in progress: Exports will snapshot the{" "}
                <strong>{itemsTotal.toLocaleString()} items</strong> scraped so far.
              </span>
            </div>
          )}

          {/* Format Selector */}
          <div className="space-y-2">
            <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
              Format
            </label>
            <div className="flex gap-2">
              {EXPORT_FORMATS.map((f) => (
                <button
                  key={f.value}
                  onClick={() => setSelectedFormat(f.value)}
                  className={cn(
                    "flex-1 px-3 py-2 rounded-md border text-sm font-medium transition-colors cursor-pointer",
                    selectedFormat === f.value
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card text-muted-foreground hover:text-foreground hover:border-border/80"
                  )}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {/* Latest Export for Format Card */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                Latest {selectedFormat.toUpperCase()} Export
              </label>
              {onViewAllExports && exports.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false)
                    onViewAllExports()
                  }}
                  className="text-xs text-primary hover:underline cursor-pointer font-medium"
                >
                  View all ({exports.length}) in Exports tab &rarr;
                </button>
              )}
            </div>

            {latestExport ? (
              <div className="p-3.5 rounded-md border border-border bg-muted/25 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold font-mono uppercase bg-muted text-foreground px-2 py-0.5 rounded">
                      {latestExport.format}
                    </span>
                    {latestExport.status === "READY" && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">
                        <CheckCircle2 className="size-3" />
                        Ready
                      </span>
                    )}
                    {(latestExport.status === "QUEUED" || latestExport.status === "PROCESSING") && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-blue-600 dark:text-blue-400 font-medium">
                        <Loader2 className="size-3 animate-spin" />
                        Processing
                      </span>
                    )}
                    {latestExport.status === "FAILED" && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-red-600 dark:text-red-400 font-medium">
                        <XCircle className="size-3" />
                        Failed
                      </span>
                    )}
                  </div>
                  <span className="text-xs text-muted-foreground">
                    {formatSize(latestExport.fileSize)}
                  </span>
                </div>

                <div className="flex items-center justify-between text-xs text-muted-foreground font-mono">
                  <span>
                    {latestExport.itemCount !== null
                      ? `${latestExport.itemCount.toLocaleString()} items`
                      : "—"}
                  </span>
                  <span>
                    Exported {new Date(latestExport.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                  </span>
                </div>

                {latestExport.errorMessage && (
                  <p className="text-xs text-red-500 bg-red-500/10 p-2 rounded border border-red-500/20">
                    {latestExport.errorMessage}
                  </p>
                )}

                {/* Actions for this latest export */}
                <div className="flex items-center gap-2 pt-1">
                  {latestExport.status === "READY" && (
                    <>
                      <Button
                        size="sm"
                        onClick={() => handleDownload(latestExport)}
                        className="flex-1 gap-1.5 cursor-pointer"
                      >
                        <Download className="size-3.5" />
                        <span>Download</span>
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleCopyPublicLink(latestExport)}
                        disabled={shareMutation.isPending}
                        className="flex-1 gap-1.5 cursor-pointer"
                      >
                        {copied ? (
                          <>
                            <CheckCircle2 className="size-3.5 text-emerald-500" />
                            <span className="text-emerald-600 dark:text-emerald-400">Link Copied</span>
                          </>
                        ) : (
                          <>
                            <Link2 className="size-3.5" />
                            <span>Copy Public Link</span>
                          </>
                        )}
                      </Button>
                    </>
                  )}
                  {latestExport.status === "FAILED" && (
                    <Button
                      size="sm"
                      onClick={handleGenerate}
                      disabled={createMutation.isPending}
                      className="w-full gap-1.5 cursor-pointer"
                    >
                      <RefreshCw className="size-3.5" />
                      <span>Retry Export</span>
                    </Button>
                  )}
                </div>
              </div>
            ) : (
              <div className="p-4 rounded-md border border-dashed border-border bg-muted/10 text-center space-y-1">
                <p className="text-xs text-muted-foreground">
                  No {selectedFormat.toUpperCase()} export generated yet for this run.
                </p>
              </div>
            )}
          </div>

          {/* Generate / Re-generate snapshot button */}
          <Button
            onClick={handleGenerate}
            disabled={createMutation.isPending || (latestExport && (latestExport.status === "QUEUED" || latestExport.status === "PROCESSING"))}
            variant={latestExport?.status === "READY" ? "outline" : "default"}
            className="w-full gap-1.5 cursor-pointer"
          >
            {createMutation.isPending ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Download className="size-3.5" />
            )}
            <span>
              {createMutation.isPending
                ? "Generating..."
                : latestExport?.status === "READY"
                ? `Generate New ${selectedFormat.toUpperCase()} Export`
                : `Generate ${selectedFormat.toUpperCase()} Export`}
            </span>
          </Button>
        </div>

        <DialogFooter showCloseButton />
      </DialogContent>
    </Dialog>
  )
}
