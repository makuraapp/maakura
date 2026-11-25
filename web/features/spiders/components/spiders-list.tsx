"use client"

import { useState, useMemo } from "react"
import { useRouter } from "next/navigation"
import {
  Search,
  X,
  ChevronLeft,
  ChevronRight,
  Bug,
  ArrowUpDown,
  Filter,
  Calendar,
  Check,
  CircleStop,
  Loader2,
  Clock,
} from "lucide-react"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Badge } from "@/components/ui/badge"
import { EmptyState } from "@/components/shared/empty-state"
import { RelativeTime } from "@/components/shared/relative-time"
import { tableShell } from "@/lib/ui-classes"
import { cn } from "@/lib/utils"
import type { Spider } from "../types"

interface SpidersListProps {
  spiders: Spider[]
  projectId: string
  defaultPageSize?: number
  emptyAction?: React.ReactNode
  onRunSpider?: (spider: Spider) => void
}

export function SpidersList({
  spiders,
  projectId,
  defaultPageSize = 10,
  emptyAction,
  onRunSpider,
}: SpidersListProps) {
  const router = useRouter()
  const [search, setSearch] = useState("")
  const [statusFilter, setStatusFilter] = useState("ALL")
  const [sortBy, setSortBy] = useState<"name" | "items" | "runs" | "newest" | "oldest">("name")
  const [pageSize, setPageSize] = useState(defaultPageSize)
  const [page, setPage] = useState(1)

  const pageSizeOptions = useMemo(() => {
    return [10, 20, 50]
  }, [])

  // Filter spiders
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()

    return spiders.filter((spider) => {
      const matchesSearch =
        !q ||
        spider.name.toLowerCase().includes(q) ||
        spider.spiderName.toLowerCase().includes(q) ||
        (spider.path && spider.path.toLowerCase().includes(q)) ||
        (spider.schedule?.cron && spider.schedule.cron.toLowerCase().includes(q))

      if (!matchesSearch) return false

      if (statusFilter === "ALL") return true

      const isZyte = spider.path?.startsWith("zyte://") || spider.latestDeployment?.image?.includes("zyte")
      const isReady = spider.enabled && (isZyte || spider.latestDeployment?.status === "READY")

      if (statusFilter === "enabled") return spider.enabled
      if (statusFilter === "disabled") return !spider.enabled
      if (statusFilter === "ready") return isReady
      if (statusFilter === "building") return spider.enabled && !isReady

      return true
    })
  }, [spiders, search, statusFilter])

  // Sort spiders
  const sorted = useMemo(() => {
    const list = [...filtered]
    switch (sortBy) {
      case "name":
        return list.sort((a, b) => a.name.localeCompare(b.name))
      case "items":
        return list.sort((a, b) => (b.itemsCount || 0) - (a.itemsCount || 0))
      case "runs":
        return list.sort((a, b) => (b.runsCount || 0) - (a.runsCount || 0))
      case "newest":
        return list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      case "oldest":
        return list.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
      default:
        return list
    }
  }, [filtered, sortBy])

  // Pagination
  const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const start = (safePage - 1) * pageSize
  const pagedSpiders = sorted.slice(start, start + pageSize)

  const handleSearchChange = (val: string) => {
    setSearch(val)
    setPage(1)
  }

  const handleStatusChange = (val: string) => {
    setStatusFilter(val)
    setPage(1)
  }

  const handleSortChange = (val: any) => {
    setSortBy(val)
    setPage(1)
  }

  const handlePageSizeChange = (val: string) => {
    setPageSize(Number(val))
    setPage(1)
  }

  const handleClearFilters = () => {
    setSearch("")
    setStatusFilter("ALL")
    setSortBy("name")
    setPage(1)
  }

  const isZyte = (spider: Spider) =>
    spider.path?.startsWith("zyte://") || spider.latestDeployment?.image?.includes("zyte")
  const isReady = (spider: Spider) =>
    spider.enabled && (isZyte(spider) || spider.latestDeployment?.status === "READY")

  // If no spiders registered in this project at all
  if (spiders.length === 0) {
    return (
      <EmptyState
        icon={Bug}
        title="No spiders registered yet"
        description="Spiders are the actual scrapers that extract data inside this project."
        action={emptyAction}
      />
    )
  }

  const hasActiveFilters = Boolean(search.trim() || statusFilter !== "ALL" || sortBy !== "name")

  return (
    <div className="space-y-4">
      {/* Search & Filter Toolbar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
        {/* Search Input on the Left */}
        <div className="relative flex-1 max-w-sm sm:max-w-md">
          <Search className="absolute left-3 top-2.5 size-3.5 text-muted-foreground pointer-events-none" />
          <Input
            type="search"
            placeholder="Search spiders by name, path, cron..."
            value={search}
            onChange={(e) => handleSearchChange(e.target.value)}
            className="pl-9 pr-8 h-9 text-xs bg-background border-border placeholder:text-muted-foreground font-mono"
          />
          {search && (
            <button
              type="button"
              onClick={() => handleSearchChange("")}
              className="absolute right-2 top-2.5 text-muted-foreground hover:text-foreground p-0.5 rounded cursor-pointer"
              title="Clear search"
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>

        {/* Dropdown Filters & Actions on the Right */}
        <div className="flex items-center gap-2 shrink-0 flex-wrap sm:flex-nowrap">
          {/* Status Filter */}
          <Select value={statusFilter} onValueChange={handleStatusChange}>
            <SelectTrigger className="h-9 text-xs w-[150px] shrink-0">
              <Filter className="size-3.5 text-muted-foreground shrink-0" />
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL" className="text-xs">All Status</SelectItem>
              <SelectItem value="ready" className="text-xs">Ready</SelectItem>
              <SelectItem value="building" className="text-xs">Building</SelectItem>
              <SelectItem value="enabled" className="text-xs">Enabled</SelectItem>
              <SelectItem value="disabled" className="text-xs">Disabled</SelectItem>
            </SelectContent>
          </Select>

          {/* Sort Select */}
          <Select value={sortBy} onValueChange={handleSortChange}>
            <SelectTrigger className="h-9 text-xs w-[160px] shrink-0">
              <ArrowUpDown className="size-3.5 text-muted-foreground shrink-0" />
              <SelectValue placeholder="Sort by" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="name" className="text-xs">Name (A-Z)</SelectItem>
              <SelectItem value="items" className="text-xs">Most Items</SelectItem>
              <SelectItem value="runs" className="text-xs">Most Runs</SelectItem>
              <SelectItem value="newest" className="text-xs">Newest First</SelectItem>
              <SelectItem value="oldest" className="text-xs">Oldest First</SelectItem>
            </SelectContent>
          </Select>

          {hasActiveFilters && (
            <Button
              variant="ghost"
              size="xs"
              onClick={handleClearFilters}
              className="h-9 px-2 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
            >
              Reset
            </Button>
          )}
        </div>
      </div>

      {/* Spiders Grid or Empty Search State */}
      {sorted.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-center rounded-md border border-dashed border-border p-8 bg-muted/5">
          <Search className="size-8 text-muted-foreground/40 mb-2.5" />
          <h4 className="text-sm font-semibold text-foreground">No matching spiders found</h4>
          <p className="text-xs text-muted-foreground mt-1 max-w-sm">
            No spiders match your search criteria. Try adjusting your query or status filter.
          </p>
          <Button
            variant="outline"
            size="xs"
            onClick={handleClearFilters}
            className="mt-4 cursor-pointer text-xs"
          >
            Clear Filters
          </Button>
        </div>
      ) : (
        <div className={`${tableShell} w-full overflow-x-auto`}>
          <table className="w-full text-xs text-left">
            <thead className="bg-muted/40 text-muted-foreground font-semibold border-b border-border">
              <tr>
                <th className="px-4 py-3">Spider</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Schedule</th>
                <th className="px-4 py-3">Version</th>
                <th className="px-4 py-3">Added By</th>
                <th className="px-4 py-3">Last Run</th>
                <th className="px-4 py-3">Items</th>
                <th className="px-4 py-3">Runs</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {pagedSpiders.map((spider) => {
                const commitShort = spider.latestDeployment?.gitCommit
                  ? spider.latestDeployment.gitCommit.slice(0, 7)
                  : null

                return (
                  <tr
                    key={spider.id}
                    className="hover:bg-muted/20 transition-colors group cursor-pointer"
                    onClick={() => router.push(`/projects/${projectId}/spiders/${spider.id}`)}
                  >
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5">
                        <Bug className="size-3.5 text-primary shrink-0" />
                        <span className="font-semibold text-foreground group-hover:text-primary transition-colors">
                          {spider.name}
                        </span>
                      </div>
                      <p className="font-mono text-muted-foreground">{spider.spiderName}</p>
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        variant={isReady(spider) ? "success" : !spider.enabled ? "muted" : "warning"}
                        className="capitalize select-none"
                      >
                        {spider.enabled ? (isReady(spider) ? "Ready" : "Building") : "Disabled"}
                      </Badge>
                    </td>
                    <td className="px-4 py-3">
                      {spider.schedule && spider.schedule.enabled ? (
                        <div className="flex flex-col gap-0.5">
                          <span className="font-mono text-foreground font-medium">
                            {spider.schedule.cron}
                          </span>
                          <span className="text-muted-foreground font-mono truncate max-w-[100px]">
                            {spider.schedule.timezone}
                          </span>
                        </div>
                      ) : (
                        <span className="text-muted-foreground italic flex items-center gap-1">
                          <Calendar className="size-3" />
                          None
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-muted-foreground">
                      {isZyte(spider)
                        ? "Zyte Cloud"
                        : commitShort
                        ? `v-${commitShort}`
                        : spider.latestDeployment
                        ? "v-latest"
                        : "No build"}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      <span>{spider.createdByName || "Aakash Dhakal"}</span>
                    </td>
                    <td className="px-4 py-3">
                      {spider.lastRun ? (
                        <div className="flex flex-col gap-0.5">
                          <div className="flex items-center gap-1.5">
                            {spider.lastRun.status === "SUCCEEDED" ? (
                              <Check className="size-3.5 text-emerald-600 dark:text-emerald-400 stroke-[2.5] shrink-0" />
                            ) : spider.lastRun.status === "FAILED" ? (
                              <X className="size-3.5 text-rose-600 dark:text-rose-400 stroke-[2.5] shrink-0" />
                            ) : spider.lastRun.status === "CANCELLED" ? (
                              <CircleStop className="size-3.5 text-muted-foreground stroke-[2] shrink-0" />
                            ) : spider.lastRun.status === "RUNNING" ? (
                              <Loader2 className="size-3.5 animate-spin text-amber-500 shrink-0" />
                            ) : (
                              <Clock className="size-3.5 text-muted-foreground shrink-0" />
                            )}
                            <span className="text-foreground">
                              <RelativeTime date={spider.lastRun.startedAt} />
                            </span>
                          </div>
                          <span className="text-[11px] text-muted-foreground capitalize font-mono pl-5">
                            {spider.lastRun.status.toLowerCase()}
                          </span>
                        </div>
                      ) : (
                        <span className="text-muted-foreground italic">Never executed</span>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono font-bold text-foreground">
                      {spider.itemsCount ?? 0}
                    </td>
                    <td className="px-4 py-3 font-mono text-muted-foreground">
                      {spider.runsCount ?? 0}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Pagination Controls */}
      {sorted.length > 0 && (
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span>
              Showing {start + 1}-{Math.min(start + pageSize, sorted.length)} of {sorted.length} spiders
            </span>
            <div className="flex items-center gap-1.5 ml-2">
              <span className="hidden sm:inline">per page</span>
              <Select value={String(pageSize)} onValueChange={handlePageSizeChange}>
                <SelectTrigger className="text-xs h-8 w-20">
                  <SelectValue placeholder={String(pageSize)} />
                </SelectTrigger>
                <SelectContent>
                  {pageSizeOptions.map((opt) => (
                    <SelectItem key={opt} value={String(opt)} className="text-xs">
                      {opt}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {totalPages > 1 && (
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="icon-xs"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={safePage <= 1}
                className="cursor-pointer"
                aria-label="Previous page"
              >
                <ChevronLeft className="size-3.5" />
              </Button>
              <span className="text-xs font-semibold text-foreground tabular-nums px-1">
                {safePage} / {totalPages}
              </span>
              <Button
                type="button"
                variant="outline"
                size="icon-xs"
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={safePage >= totalPages}
                className="cursor-pointer"
                aria-label="Next page"
              >
                <ChevronRight className="size-3.5" />
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
