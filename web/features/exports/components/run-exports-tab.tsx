"use client"

import { useState } from "react"
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import {
  Download,
  Link2,
  Loader2,
  CheckCircle2,
  XCircle,
  Clock,
  RefreshCw,
  FileSpreadsheet,
  FileCode2,
  FileText,
  Check,
  Info,
  Database,
  HardDrive,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { RelativeTime } from "@/components/shared/relative-time"
import { EmptyState } from "@/components/shared/empty-state"
import { toast } from "sonner"
import {
  getExportsAction,
  createExportAction,
  createShareLinkAction,
} from "../actions/export-actions"
import type { ExportJob, ExportFormat, ExportLink } from "../types"
import { EXPORT_FORMATS } from "../types"

export function formatExportIcon(fmt: string, className = "size-3.5 text-muted-foreground") {
  switch (fmt) {
    case "csv":
      return <FileSpreadsheet className={className} />
    case "json":
      return <FileCode2 className={className} />
    case "jsonl":
      return <FileText className={className} />
    default:
      return <Download className={className} />
  }
}

export interface RunExportsToolbarProps {
  runId: string
  onRefresh?: () => void
}

export function RunExportsToolbar({ runId, onRefresh }: RunExportsToolbarProps) {
  const queryClient = useQueryClient()
  const createMutation = useMutation({
    mutationFn: async (format: ExportFormat) => {
      const res = await createExportAction(runId, format)
      if (!res.success) throw new Error(res.error)
      return res.data as ExportJob
    },
    onSuccess: (job) => {
      toast.success(`Export (${job.format.toUpperCase()}) created`)
      queryClient.invalidateQueries({ queryKey: ["exports", runId] })
    },
    onError: (err: Error) => {
      toast.error(err.message || "Failed to create export")
    },
  })

  return (
    <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
      {EXPORT_FORMATS.map((f) => (
        <Button
          key={f.value}
          size="xs"
          variant="outline"
          disabled={createMutation.isPending}
          onClick={() => createMutation.mutate(f.value)}
          className="h-7 px-2.5 text-xs text-muted-foreground hover:text-foreground gap-1.5 cursor-pointer font-medium"
        >
          {createMutation.isPending && createMutation.variables === f.value ? (
            <Loader2 className="size-3 animate-spin" />
          ) : (
            formatExportIcon(f.value)
          )}
          <span>Export {f.label}</span>
        </Button>
      ))}

      {onRefresh && (
        <Button
          variant="outline"
          size="xs"
          onClick={onRefresh}
          className="h-7 px-2.5 text-xs text-muted-foreground hover:text-foreground gap-1.5 cursor-pointer font-medium"
          title="Refresh exports"
        >
          <RefreshCw className="size-3" />
          <span>Refresh</span>
        </Button>
      )}
    </div>
  )
}

interface RunExportsTabProps {
  runId: string
  runStatus: string
  itemsTotal?: number
  onRefresh?: () => void
  hideToolbar?: boolean
}

export function RunExportsTab({ runId, runStatus, itemsTotal = 0, onRefresh, hideToolbar = false }: RunExportsTabProps) {
  const queryClient = useQueryClient()
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const isRunning = ["QUEUED", "STARTING", "RUNNING"].includes(runStatus)

  const exportsQuery = useQuery({
    queryKey: ["exports", runId],
    queryFn: async () => {
      const res = await getExportsAction(runId)
      return res.success ? (res.data || []) : []
    },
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
      return res.data as ExportJob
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

  const getPublicUrl = (token: string) => {
    const base = typeof window !== "undefined" ? window.location.origin : ""
    return `${base}/share/${token}`
  }

  const copyToClipboard = async (job: ExportJob) => {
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
      setCopiedId(job.id)
      setTimeout(() => setCopiedId(null), 2000)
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

  const statusBadge = (status: string) => {
    switch (status) {
      case "READY":
        return (
          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
            <CheckCircle2 className="size-3" />
            Ready
          </span>
        )
      case "PROCESSING":
      case "QUEUED":
        return (
          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20">
            <Clock className="size-3" />
            {status === "PROCESSING" ? "Processing" : "Queued"}
          </span>
        )
      case "FAILED":
        return (
          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium bg-red-500/10 text-red-600 dark:text-red-400 border border-red-500/20">
            <XCircle className="size-3" />
            Failed
          </span>
        )
      case "EXPIRED":
        return (
          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium bg-muted text-muted-foreground border border-border">
            <Clock className="size-3" />
            Expired
          </span>
        )
      default:
        return <Badge variant="outline">{status}</Badge>
    }
  }

  const exportsList = exportsQuery.data || []

  return (
    <div className="h-full flex-1 min-h-0 flex flex-col space-y-3 overflow-hidden">
      {/* Internal Toolbar only if not hoisted */}
      {!hideToolbar && (
        <div className="flex items-center justify-end shrink-0">
          <RunExportsToolbar runId={runId} onRefresh={onRefresh || (() => exportsQuery.refetch())} />
        </div>
      )}

      {/* Crawl running notice */}
      {isRunning && (
        <div className="flex items-center gap-2.5 px-3.5 py-2 rounded-md bg-blue-500/10 border border-blue-500/20 text-blue-600 dark:text-blue-400 text-xs shrink-0">
          <Info className="size-4 shrink-0" />
          <span>
            Crawler is actively running. You can export now to snapshot the{" "}
            <strong>{itemsTotal.toLocaleString()} items</strong> scraped so far.
          </span>
        </div>
      )}

      {/* Exports Content: Card-based layout with internal scroll */}
      {exportsQuery.isLoading ? (
        <div className="flex-1 min-h-0 flex items-center justify-center p-12 border border-border rounded-md bg-card">
          <Loader2 className="size-5 animate-spin text-muted-foreground" />
          <span className="ml-2 text-xs text-muted-foreground">Loading exports...</span>
        </div>
      ) : exportsList.length === 0 ? (
        <div className="flex-1 min-h-0 flex items-center justify-center border border-border rounded-md bg-card p-6">
          <EmptyState
            icon={Download}
            title="No exports generated yet"
            description="Export your scraped items into CSV, JSON, or JSONL files. Export links are public and can be shared with anyone."
            action={
              <div className="flex items-center gap-2">
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => createMutation.mutate("csv")}
                  disabled={createMutation.isPending}
                  className="h-7 px-2.5 text-xs text-muted-foreground hover:text-foreground gap-1.5 cursor-pointer font-medium"
                >
                  <FileSpreadsheet className="size-3" />
                  <span>Export as CSV</span>
                </Button>
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => createMutation.mutate("json")}
                  disabled={createMutation.isPending}
                  className="h-7 px-2.5 text-xs text-muted-foreground hover:text-foreground gap-1.5 cursor-pointer font-medium"
                >
                  <FileCode2 className="size-3" />
                  <span>Export as JSON</span>
                </Button>
              </div>
            }
          />
        </div>
      ) : (
        <div className="flex-1 min-h-0 overflow-y-auto pr-1">
          <div className="space-y-2.5 w-full">
            {exportsList.map((job) => (
              <div
                key={job.id}
                className="w-full border border-border bg-card rounded-md p-3.5 sm:p-4 flex flex-col gap-3 shadow-2xs hover:border-border/80 transition-all"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  {/* Left: Icon, Format, Auto badge & Status */}
                  <div className="flex items-center gap-2.5 min-w-0">
                    {formatExportIcon(job.format, "size-4 text-muted-foreground shrink-0")}
                    <div className="flex items-center gap-2 flex-wrap min-w-0">
                      <span className="font-bold text-sm uppercase font-mono text-foreground tracking-tight">
                        {job.format}
                      </span>
                      {job.isAuto && (
                        <span className="text-[10px] text-muted-foreground font-sans bg-muted px-1.5 py-0.5 rounded border border-border/40 font-medium">
                          auto
                        </span>
                      )}
                      <div>
                        {statusBadge(job.status)}
                      </div>
                    </div>
                  </div>

                  {/* Right side: Info (items, size, time) + Action Buttons */}
                  <div className="flex items-center gap-3 sm:gap-4.5 flex-wrap sm:flex-nowrap justify-between sm:justify-end">
                    {/* Scraped items, File size & Timestamp */}
                    <div className="flex items-center gap-3 sm:gap-4 text-xs flex-wrap">
                      <div className="flex items-center gap-1.5 text-muted-foreground">
                        <Database className="size-3.5 text-muted-foreground/70 shrink-0" />
                        <span className="font-mono font-semibold text-foreground text-xs">
                          {job.itemCount !== null ? job.itemCount.toLocaleString() : "—"}
                        </span>
                        <span className="text-[11px] text-muted-foreground font-sans">items</span>
                      </div>

                      <div className="h-3 w-px bg-border/80 hidden sm:block shrink-0" />

                      <div className="flex items-center gap-1.5 text-muted-foreground">
                        <HardDrive className="size-3.5 text-muted-foreground/70 shrink-0" />
                        <span className="font-mono font-semibold text-foreground text-xs">
                          {formatSize(job.fileSize)}
                        </span>
                      </div>

                      <div className="h-3 w-px bg-border/80 hidden sm:block shrink-0" />

                      <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                        <Clock className="size-3.5 text-muted-foreground/70 shrink-0" />
                        <RelativeTime date={job.createdAt} />
                      </div>
                    </div>

                    {/* Action Buttons (Icon-only) */}
                    <div className="flex items-center gap-1.5 shrink-0">
                      {job.status === "READY" && (
                        <>
                          <Button
                            variant="outline"
                            size="xs"
                            onClick={() => copyToClipboard(job)}
                            disabled={shareMutation.isPending}
                            className="size-7 p-0 text-muted-foreground hover:text-foreground cursor-pointer flex items-center justify-center"
                            title="Copy shareable download link"
                            aria-label="Share"
                          >
                            {copiedId === job.id ? (
                              <Check className="size-3.5 text-emerald-500" />
                            ) : (
                              <Link2 className="size-3.5" />
                            )}
                          </Button>

                          <Button
                            variant="outline"
                            size="xs"
                            onClick={() => handleDownload(job)}
                            className="size-7 p-0 text-foreground cursor-pointer flex items-center justify-center"
                            title="Download file directly"
                            aria-label="Download"
                          >
                            <Download className="size-3.5" />
                          </Button>
                        </>
                      )}

                      {job.status === "FAILED" && (
                        <Button
                          variant="outline"
                          size="xs"
                          onClick={() => createMutation.mutate(job.format)}
                          disabled={createMutation.isPending}
                          className="size-7 p-0 text-muted-foreground hover:text-foreground cursor-pointer flex items-center justify-center"
                          title="Retry export generation"
                          aria-label="Retry"
                        >
                          <RefreshCw className="size-3.5" />
                        </Button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Failed Error Message banner if applicable */}
                {job.errorMessage && (
                  <p className="text-[11px] text-rose-500 font-sans bg-rose-500/10 px-3 py-1.5 rounded border border-rose-500/20 truncate" title={job.errorMessage}>
                    {job.errorMessage}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
