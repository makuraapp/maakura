"use client"

import { useState, useMemo } from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Globe,
  Search,
  SlidersHorizontal,
  Clock,
  RotateCcw,
  Copy,
  Check,
  ExternalLink,
  ChevronLeft,
  ChevronRight,
  Database,
  ArrowRight,
  Info,
  Maximize2,
} from "lucide-react"
import { toast } from "sonner"
import type { CrawlRequest } from "../types"
import { RequestDetailsSheet } from "./request-details-sheet"

interface RunRequestsProps {
  requests: CrawlRequest[]
  totalCount?: number
  isLive?: boolean
  onRefresh?: () => void
  search: string
  onSearchChange: (search: string) => void
  statusFilter: string
  onStatusFilterChange: (status: string) => void
  methodFilter: string
  onMethodFilterChange: (method: string) => void
  hideToolbar?: boolean
}

function getStatusBadgeClass(status: number | null | undefined) {
  if (!status) return "bg-muted text-muted-foreground border-border"
  if (status >= 200 && status < 300) {
    return "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20"
  }
  if (status >= 300 && status < 400) {
    return "bg-sky-500/10 text-sky-600 dark:text-sky-400 border-sky-500/20"
  }
  if (status >= 400 && status < 500) {
    return "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20"
  }
  return "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20"
}

function getMethodBadgeClass(method: string) {
  const m = method.toUpperCase()
  if (m === "GET") return "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20"
  if (m === "POST") return "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20"
  if (m === "PUT" || m === "PATCH") return "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20"
  if (m === "DELETE") return "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20"
  return "bg-muted text-muted-foreground border-border"
}

function formatBytes(bytes: number | null | undefined) {
  if (bytes === null || bytes === undefined || isNaN(bytes)) return "-"
  if (bytes === 0) return "0 B"
  const k = 1024
  const sizes = ["B", "KB", "MB", "GB"]
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`
}

export function RunRequestsToolbar({
  search,
  onSearchChange,
  statusFilter,
  onStatusFilterChange,
  methodFilter,
  onMethodFilterChange,
  summary,
  onRefresh,
}: {
  search: string
  onSearchChange: (search: string) => void
  statusFilter: string
  onStatusFilterChange: (status: string) => void
  methodFilter: string
  onMethodFilterChange: (method: string) => void
  summary?: { total: number; "2xx": number; "3xx": number; "4xx": number; "5xx": number } | null
  onRefresh?: () => void
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="relative w-48 sm:w-64">
        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
        <Input
          placeholder="Filter by URL, path, or param..."
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          className="h-8 pl-8 text-xs placeholder:text-[11px]"
        />
      </div>

      <Select value={statusFilter} onValueChange={onStatusFilterChange}>
        <SelectTrigger className="h-8 text-xs w-32">
          <SelectValue placeholder="Status" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="ALL">All Statuses</SelectItem>
          <SelectItem value="2xx">2xx Success {summary ? `(${summary["2xx"]})` : ""}</SelectItem>
          <SelectItem value="3xx">3xx Redirect {summary ? `(${summary["3xx"]})` : ""}</SelectItem>
          <SelectItem value="4xx">4xx Client Err {summary ? `(${summary["4xx"]})` : ""}</SelectItem>
          <SelectItem value="5xx">5xx Server Err {summary ? `(${summary["5xx"]})` : ""}</SelectItem>
        </SelectContent>
      </Select>

      <Select value={methodFilter} onValueChange={onMethodFilterChange}>
        <SelectTrigger className="h-8 text-xs w-28">
          <SelectValue placeholder="Method" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="ALL">All Methods</SelectItem>
          <SelectItem value="GET">GET</SelectItem>
          <SelectItem value="POST">POST</SelectItem>
          <SelectItem value="PUT">PUT</SelectItem>
          <SelectItem value="DELETE">DELETE</SelectItem>
        </SelectContent>
      </Select>

      {onRefresh && (
        <Button variant="outline" size="sm" onClick={onRefresh} className="h-8 gap-1.5 text-xs">
          <RotateCcw className="size-3.5" />
          <span>Refresh</span>
        </Button>
      )}
    </div>
  )
}

export function RunRequests({
  requests,
  totalCount,
  isLive,
  onRefresh,
  search,
  onSearchChange,
  statusFilter,
  onStatusFilterChange,
  methodFilter,
  onMethodFilterChange,
  hideToolbar = false,
}: RunRequestsProps) {
  const [selectedRequest, setSelectedRequest] = useState<CrawlRequest | null>(null)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [page, setPage] = useState(1)
  const pageSize = 50

  const filteredRequests = useMemo(() => {
    let result = requests

    if (search.trim()) {
      const q = search.trim().toLowerCase()
      result = result.filter(
        (r) =>
          r.url.toLowerCase().includes(q) ||
          (r.statusText && r.statusText.toLowerCase().includes(q))
      )
    }

    if (methodFilter !== "ALL") {
      result = result.filter((r) => r.method.toUpperCase() === methodFilter.toUpperCase())
    }

    if (statusFilter !== "ALL") {
      if (statusFilter === "2xx") result = result.filter((r) => (r.status || 0) >= 200 && (r.status || 0) < 300)
      else if (statusFilter === "3xx") result = result.filter((r) => (r.status || 0) >= 300 && (r.status || 0) < 400)
      else if (statusFilter === "4xx") result = result.filter((r) => (r.status || 0) >= 400 && (r.status || 0) < 500)
      else if (statusFilter === "5xx") result = result.filter((r) => (r.status || 0) >= 500 && (r.status || 0) < 600)
      else {
        const num = parseInt(statusFilter, 10)
        if (!isNaN(num)) result = result.filter((r) => r.status === num)
      }
    }

    return result
  }, [requests, search, methodFilter, statusFilter])

  const totalPages = Math.max(1, Math.ceil(filteredRequests.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const paginatedRequests = filteredRequests.slice((safePage - 1) * pageSize, safePage * pageSize)

  const handleInspect = (req: CrawlRequest) => {
    setSelectedRequest(req)
    setSheetOpen(true)
  }

  const handleCopyUrl = (e: React.MouseEvent, url: string) => {
    e.stopPropagation()
    navigator.clipboard.writeText(url)
    toast.success("URL copied to clipboard")
  }

  return (
    <div className="space-y-4">
      {!hideToolbar && (
        <RunRequestsToolbar
          search={search}
          onSearchChange={onSearchChange}
          statusFilter={statusFilter}
          onStatusFilterChange={onStatusFilterChange}
          methodFilter={methodFilter}
          onMethodFilterChange={onMethodFilterChange}
          onRefresh={onRefresh}
        />
      )}

      {/* Main Table */}
      <div className="rounded-md border border-border bg-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-muted/50 border-b border-border text-muted-foreground font-medium">
              <tr>
                <th className="px-3.5 py-2.5 w-24">Method</th>
                <th className="px-3.5 py-2.5 w-24">Status</th>
                <th className="px-3.5 py-2.5">URL & Endpoint</th>
                <th className="px-3.5 py-2.5 w-24 text-center">Duration</th>
                <th className="px-3.5 py-2.5 w-24 text-center">Size</th>
                <th className="px-3.5 py-2.5 w-32 text-right">Time</th>
                <th className="px-3.5 py-2.5 w-20 text-center">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {paginatedRequests.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center">
                    <Globe className="size-8 mx-auto text-muted-foreground/40 mb-2" />
                    <p className="text-xs font-medium text-foreground">No requests found</p>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      {requests.length === 0
                        ? isLive
                          ? "Waiting for crawler HTTP requests..."
                          : "No HTTP requests recorded for this crawl run."
                        : "No requests matched the current search or filters."}
                    </p>
                  </td>
                </tr>
              ) : (
                paginatedRequests.map((req) => {
                  let path = req.url
                  try {
                    const u = new URL(req.url)
                    path = u.pathname + (u.search || "")
                  } catch {}

                  const paramsCount = req.requestParams ? Object.keys(req.requestParams).length : 0

                  return (
                    <tr
                      key={req.id}
                      onClick={() => handleInspect(req)}
                      className="hover:bg-muted/40 cursor-pointer transition-colors group"
                    >
                      {/* Method */}
                      <td className="px-3.5 py-2.5 align-middle">
                        <Badge
                          variant="outline"
                          className={`font-mono text-[10px] font-semibold px-1.5 py-0.2 ${getMethodBadgeClass(
                            req.method
                          )}`}
                        >
                          {req.method}
                        </Badge>
                      </td>

                      {/* Status */}
                      <td className="px-3.5 py-2.5 align-middle">
                        <Badge
                          variant="outline"
                          className={`font-mono text-[10px] font-semibold px-1.5 py-0.2 ${getStatusBadgeClass(
                            req.status
                          )}`}
                        >
                          {req.status ?? "ERR"}
                        </Badge>
                      </td>

                      {/* URL & Path */}
                      <td className="px-3.5 py-2.5 align-middle max-w-md">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-xs font-medium text-foreground truncate select-all" title={req.url}>
                            {path}
                          </span>
                          {paramsCount > 0 && (
                            <span className="text-[10px] px-1.5 py-0.2 rounded bg-muted text-muted-foreground font-mono shrink-0">
                              {paramsCount} param{paramsCount === 1 ? "" : "s"}
                            </span>
                          )}
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            onClick={(e) => handleCopyUrl(e, req.url)}
                            title="Copy full URL"
                            className="size-5 opacity-0 group-hover:opacity-100 transition-opacity text-muted-foreground hover:text-foreground shrink-0"
                          >
                            <Copy className="size-3" />
                          </Button>
                        </div>
                      </td>

                      {/* Duration */}
                      <td className="px-3.5 py-2.5 align-middle text-center font-mono text-[11px] text-muted-foreground">
                        {req.durationMs !== null && req.durationMs !== undefined ? `${req.durationMs} ms` : "-"}
                      </td>

                      {/* Size */}
                      <td className="px-3.5 py-2.5 align-middle text-center font-mono text-[11px] text-muted-foreground">
                        {formatBytes(req.responseSize)}
                      </td>

                      {/* Time */}
                      <td className="px-3.5 py-2.5 align-middle text-right font-mono text-[11px] text-muted-foreground">
                        {req.createdAt ? new Date(req.createdAt).toLocaleTimeString() : "-"}
                      </td>

                      {/* Action */}
                      <td className="px-3.5 py-2.5 align-middle text-center">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={(e) => {
                            e.stopPropagation()
                            handleInspect(req)
                          }}
                          className="h-6 px-2 text-[11px] gap-1 text-muted-foreground hover:text-foreground"
                        >
                          <span>Inspect</span>
                          <Maximize2 className="size-3" />
                        </Button>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        {filteredRequests.length > pageSize && (
          <div className="px-4 py-2.5 border-t border-border flex items-center justify-between text-xs text-muted-foreground bg-muted/20">
            <span>
              Showing {(safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, filteredRequests.length)} of{" "}
              {filteredRequests.length} requests
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                variant="outline"
                size="icon-sm"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={safePage <= 1}
                className="size-7"
              >
                <ChevronLeft className="size-3.5" />
              </Button>
              <span className="font-mono text-xs px-2">
                {safePage} / {totalPages}
              </span>
              <Button
                variant="outline"
                size="icon-sm"
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={safePage >= totalPages}
                className="size-7"
              >
                <ChevronRight className="size-3.5" />
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Inspector Slide-Over */}
      <RequestDetailsSheet
        request={selectedRequest}
        open={sheetOpen}
        onOpenChange={setSheetOpen}
      />
    </div>
  )
}
