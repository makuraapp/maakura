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
  ExternalLink,
  RefreshCw,
  FileSpreadsheet,
  FileCode2,
  FileText,
  Check,
  Info,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { RelativeTime } from "@/components/shared/relative-time"
import { EmptyState } from "@/components/shared/empty-state"
import { tableShell } from "@/lib/ui-classes"
import { cn } from "@/lib/utils"
import { toast } from "sonner"
import {
  getExportsAction,
  createExportAction,
  createShareLinkAction,
} from "../actions/export-actions"
import type { ExportJob, ExportFormat, ExportLink } from "../types"
import { EXPORT_FORMATS } from "../types"

interface RunExportsTabProps {
  runId: string
  runStatus: string
  itemsTotal?: number
}

export function RunExportsTab({ runId, runStatus, itemsTotal = 0 }: RunExportsTabProps) {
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
            <Loader2 className="size-3 animate-spin" />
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

  const formatIcon = (fmt: string) => {
    switch (fmt) {
      case "csv":
        return <FileSpreadsheet className="size-3.5 text-muted-foreground" />
      case "json":
        return <FileCode2 className="size-3.5 text-muted-foreground" />
      case "jsonl":
        return <FileText className="size-3.5 text-muted-foreground" />
      default:
        return <Download className="size-3.5 text-muted-foreground" />
    }
  }

  const exportsList = exportsQuery.data || []

  return (
    <div className="space-y-4">
      {/* Top Banner & Action Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 p-4 rounded-md border border-border bg-card">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Download className="size-4 shrink-0" />
            <h2 className="text-sm font-semibold text-foreground">Dataset Exports</h2>
            <Badge variant="secondary" className="font-mono text-xs">
              {exportsList.length}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            Generate and share public links for exported datasets. Anyone with the link can download the file.
          </p>
        </div>

        {/* Action Buttons to create export in format */}
        <div className="flex flex-wrap items-center gap-2">
          {EXPORT_FORMATS.map((f) => (
            <Button
              key={f.value}
              size="sm"
              variant="outline"
              disabled={createMutation.isPending}
              onClick={() => createMutation.mutate(f.value)}
              className="gap-1.5 text-xs font-mono cursor-pointer"
            >
              {createMutation.isPending && createMutation.variables === f.value ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                formatIcon(f.value)
              )}
              <span>Export {f.label}</span>
            </Button>
          ))}
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => exportsQuery.refetch()}
            disabled={exportsQuery.isFetching}
            className="cursor-pointer text-muted-foreground hover:text-foreground"
            title="Refresh exports"
          >
            <RefreshCw className={cn("size-3.5", exportsQuery.isFetching && "animate-spin")} />
          </Button>
        </div>
      </div>

      {/* Crawl running notice */}
      {isRunning && (
        <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-md bg-blue-500/10 border border-blue-500/20 text-blue-600 dark:text-blue-400 text-xs">
          <Info className="size-4 shrink-0" />
          <span>
            Crawler is actively running. You can export now to snapshot the{" "}
            <strong>{itemsTotal.toLocaleString()} items</strong> scraped so far. You can export again later as more data is gathered.
          </span>
        </div>
      )}

      {/* Exports Table */}
      {exportsQuery.isLoading ? (
        <div className="flex items-center justify-center p-12 border border-border rounded-md bg-card">
          <Loader2 className="size-5 animate-spin text-muted-foreground" />
          <span className="ml-2 text-xs text-muted-foreground">Loading exports...</span>
        </div>
      ) : exportsList.length === 0 ? (
        <EmptyState
          icon={Download}
          title="No exports generated yet"
          description="Export your scraped items into CSV, JSON, or JSONL files. Export links are public and can be shared with anyone."
          action={
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                onClick={() => createMutation.mutate("csv")}
                disabled={createMutation.isPending}
                className="gap-1.5 cursor-pointer"
              >
                <Download className="size-3.5" />
                <span>Export as CSV</span>
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => createMutation.mutate("json")}
                disabled={createMutation.isPending}
                className="gap-1.5 cursor-pointer"
              >
                <FileCode2 className="size-3.5" />
                <span>Export as JSON</span>
              </Button>
            </div>
          }
        />
      ) : (
        <div className={tableShell}>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="border-b border-border bg-muted/40 font-semibold text-muted-foreground uppercase tracking-wider text-[10px]">
                  <th className="py-2.5 px-4">Format</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4">Items</th>
                  <th className="py-2.5 px-4">Size</th>
                  <th className="py-2.5 px-4">Created</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border font-mono">
                {exportsList.map((job) => (
                  <tr key={job.id} className="hover:bg-muted/30 transition-colors">
                    {/* Format */}
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2 font-semibold">
                        {formatIcon(job.format)}
                        <span className="uppercase">{job.format}</span>
                        {job.isAuto && (
                          <span className="text-[10px] text-muted-foreground font-normal font-sans bg-muted px-1.5 py-0.2 rounded">
                            auto
                          </span>
                        )}
                      </div>
                    </td>

                    {/* Status */}
                    <td className="py-3 px-4 font-sans">
                      {statusBadge(job.status)}
                      {job.errorMessage && (
                        <p className="text-[11px] text-red-500 mt-1 max-w-xs truncate" title={job.errorMessage}>
                          {job.errorMessage}
                        </p>
                      )}
                    </td>

                    {/* Items */}
                    <td className="py-3 px-4">
                      {job.itemCount !== null ? (
                        <span className="font-semibold text-foreground">
                          {job.itemCount.toLocaleString()}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>

                    {/* Size */}
                    <td className="py-3 px-4 text-muted-foreground">
                      {formatSize(job.fileSize)}
                    </td>

                    {/* Created */}
                    <td className="py-3 px-4 font-sans text-muted-foreground">
                      <RelativeTime date={job.createdAt} />
                    </td>

                    {/* Actions */}
                    <td className="py-3 px-4 text-right">
                      <div className="flex items-center justify-end gap-1">
                        {job.status === "READY" && (
                          <>
                            <Button
                              variant="ghost"
                              size="icon-xs"
                              onClick={() => handleDownload(job)}
                              className="cursor-pointer"
                              title="Download"
                            >
                              <Download className="size-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon-xs"
                              onClick={() => copyToClipboard(job)}
                              disabled={shareMutation.isPending}
                              className="cursor-pointer"
                              title="Copy shareable link"
                            >
                              {copiedId === job.id ? (
                                <Check className="size-3.5 text-emerald-500" />
                              ) : (
                                <Link2 className="size-3.5" />
                              )}
                            </Button>
                          </>
                        )}
                        {job.status === "FAILED" && (
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            onClick={() => createMutation.mutate(job.format)}
                            disabled={createMutation.isPending}
                            className="cursor-pointer"
                            title="Retry"
                          >
                            <RefreshCw className="size-3.5" />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
