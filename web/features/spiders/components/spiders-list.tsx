"use client"

import { useState, useMemo } from "react"
import { Search, X, ChevronLeft, ChevronRight, Bug, ArrowUpDown, Filter } from "lucide-react"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { EmptyState } from "@/components/shared/empty-state"
import { SpiderCard } from "./spider-card"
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
  defaultPageSize = 9,
  emptyAction,
  onRunSpider,
}: SpidersListProps) {
  const [search, setSearch] = useState("")
  const [statusFilter, setStatusFilter] = useState("ALL")
  const [sortBy, setSortBy] = useState<"name" | "items" | "runs" | "newest" | "oldest">("name")
  const [pageSize, setPageSize] = useState(defaultPageSize)
  const [page, setPage] = useState(1)

  const pageSizeOptions = useMemo(() => {
    if (defaultPageSize === 6) return [6, 12, 24, 48]
    return [9, 18, 27, 45]
  }, [defaultPageSize])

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
        <div className="flex flex-1 items-center gap-2">
          {/* Search Input */}
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-2.5 top-2.5 size-3.5 text-muted-foreground pointer-events-none" />
            <Input
              type="search"
              placeholder="Search spiders by name, code class, path, cron..."
              value={search}
              onChange={(e) => handleSearchChange(e.target.value)}
              className="pl-8 pr-8 h-8 text-xs bg-background border-border placeholder:text-muted-foreground"
            />
            {search && (
              <button
                type="button"
                onClick={() => handleSearchChange("")}
                className="absolute right-2 top-2 text-muted-foreground hover:text-foreground p-0.5 rounded cursor-pointer"
                title="Clear search"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>

          {/* Status Filter */}
          <Select value={statusFilter} onValueChange={handleStatusChange}>
            <SelectTrigger className="h-8 text-xs w-[150px] shrink-0">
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
        </div>

        {/* Sort Select & Reset */}
        <div className="flex items-center gap-2 shrink-0">
          <Select value={sortBy} onValueChange={handleSortChange}>
            <SelectTrigger className="h-8 text-xs w-[160px] shrink-0">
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
              className="h-8 px-2 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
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
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {pagedSpiders.map((spider) => (
            <SpiderCard
              key={spider.id}
              spider={spider}
              projectId={projectId}
              onRunSpider={onRunSpider}
            />
          ))}
        </div>
      )}

      {/* Pagination Controls */}
      {sorted.length > 0 && (
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2">
          <div className="flex items-center gap-2 text-xs text-muted-foreground font-mono">
            <span>
              Showing {start + 1}-{Math.min(start + pageSize, sorted.length)} of {sorted.length} spiders
            </span>
            <div className="flex items-center gap-1.5 ml-2">
              <span className="hidden sm:inline font-sans text-xs">per page:</span>
              <Select value={String(pageSize)} onValueChange={handlePageSizeChange}>
                <SelectTrigger className="text-xs h-7 w-[76px] font-mono">
                  <SelectValue placeholder={String(pageSize)} />
                </SelectTrigger>
                <SelectContent>
                  {pageSizeOptions.map((opt) => (
                    <SelectItem key={opt} value={String(opt)} className="text-xs font-mono">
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
                className="cursor-pointer size-7"
                aria-label="Previous page"
              >
                <ChevronLeft className="size-3.5" />
              </Button>
              <span className="text-xs font-mono font-medium text-foreground px-1.5">
                Page {safePage} of {totalPages}
              </span>
              <Button
                type="button"
                variant="outline"
                size="icon-xs"
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={safePage >= totalPages}
                className="cursor-pointer size-7"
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
