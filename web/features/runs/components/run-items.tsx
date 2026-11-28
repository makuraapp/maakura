"use client"

import { useState, useMemo, useEffect, useCallback } from "react"
import {
  Search,
  AlertCircle,
  Loader2,
  ArrowDown,
  ChevronsUpDown,
  ChevronsDownUp,
  RefreshCw,
  Database,
  X,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { JsonNode } from "@/components/shared/json-viewer"
import { toast } from "sonner"
import type { CrawlItem } from "../types"

export interface RunItemsToolbarProps {
  search: string
  onSearchChange: (s: string) => void
  isAllExpanded: boolean
  onToggleExpandCollapse: () => void
  totalCount?: number
  onRefresh?: () => void
}

export function RunItemsToolbar({
  search,
  onSearchChange,
  isAllExpanded,
  onToggleExpandCollapse,
  totalCount,
  onRefresh,
}: RunItemsToolbarProps) {
  return (
    <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
      {/* Search Input */}
      <div className="relative w-36 sm:w-48">
        <Search className="absolute left-2 top-2 size-3 text-muted-foreground" />
        <Input
          placeholder="Search JSON..."
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          className="pl-6.5 pr-6 h-7 text-xs bg-background font-mono border-border text-foreground placeholder:font-sans placeholder:text-[11px] placeholder:text-muted-foreground"
        />
        {search && (
          <button
            type="button"
            onClick={() => onSearchChange("")}
            className="absolute right-1.5 top-1.5 text-muted-foreground hover:text-foreground p-0.5 rounded cursor-pointer"
          >
            <X className="size-3" />
          </button>
        )}
      </div>

      {/* Single Toggle Button for Expand All and Collapse All */}
      <Button
        variant="outline"
        size="xs"
        onClick={onToggleExpandCollapse}
        className="h-7 px-2.5 text-xs text-muted-foreground hover:text-foreground gap-1.5 cursor-pointer font-medium"
        title={isAllExpanded ? "Collapse each item" : "Expand each item"}
      >
        {isAllExpanded ? (
          <>
            <ChevronsDownUp className="size-3 text-primary" />
            <span>Collapse All</span>
          </>
        ) : (
          <>
            <ChevronsUpDown className="size-3 text-primary" />
            <span>Expand All</span>
          </>
        )}
      </Button>

      {/* Total Items Badge */}
      {totalCount !== undefined && (
        <Badge variant="secondary" className="text-xs font-mono px-2 py-0.5 hidden sm:inline-flex">
          {totalCount.toLocaleString()} items
        </Badge>
      )}

      {/* Refresh Button */}
      {onRefresh && (
        <Button
          variant="outline"
          size="xs"
          onClick={onRefresh}
          className="h-7 px-2.5 text-xs text-muted-foreground hover:text-foreground gap-1.5 cursor-pointer font-medium"
          title="Refresh items"
        >
          <RefreshCw className="size-3" />
          <span>Refresh</span>
        </Button>
      )}
    </div>
  )
}

interface RunItemsProps {
  runId: string
  items: CrawlItem[]
  totalCount?: number
  search?: string
  displayLimit?: number
  expandAllSignal?: number
  collapseAllSignal?: number
  onDisplayLimitChange?: (limit: number) => void
  outputLocation?: string | null
  outputFormat?: string | null
  storageType?: string | null
  storageName?: string | null
  onRefresh?: () => void
  purged?: boolean
  hideToolbar?: boolean
}

const DEFAULT_LIMIT = 100
const PAGE_SIZE = 100

export function RunItems({
  runId,
  items,
  totalCount,
  search: externalSearch,
  displayLimit: externalDisplayLimit,
  expandAllSignal = 0,
  collapseAllSignal = 0,
  onDisplayLimitChange: externalOnDisplayLimitChange,
  onRefresh,
  purged = false,
  hideToolbar = false,
}: RunItemsProps) {
  const [internalSearch, setInternalSearch] = useState("")
  const [internalDisplayLimit, setInternalDisplayLimit] = useState<number>(DEFAULT_LIMIT)
  const [loadedItems, setLoadedItems] = useState<CrawlItem[]>(items)
  const [isLoadingMore, setIsLoadingMore] = useState(false)
  const [internalIsAllExpanded, setInternalIsAllExpanded] = useState(true)
  const [internalExpandAllSignal, setInternalExpandAllSignal] = useState(0)
  const [internalCollapseAllSignal, setInternalCollapseAllSignal] = useState(0)

  const search = externalSearch !== undefined ? externalSearch : internalSearch
  const displayLimit = externalDisplayLimit !== undefined ? externalDisplayLimit : internalDisplayLimit

  const effectiveExpandSignal = expandAllSignal || internalExpandAllSignal
  const effectiveCollapseSignal = collapseAllSignal || internalCollapseAllSignal

  const setDisplayLimit = (val: number) => {
    if (externalOnDisplayLimitChange) {
      externalOnDisplayLimitChange(val)
    } else {
      setInternalDisplayLimit(val)
    }
  }

  useEffect(() => {
    setLoadedItems((prev) => {
      if (items.length > prev.length) return items
      return prev
    })
  }, [items])

  const total = totalCount ?? items.length

  const filteredData = useMemo(() => {
    if (!search.trim()) return loadedItems
    const q = search.toLowerCase()
    return loadedItems.filter((it) => {
      const payload = it.item || it
      return JSON.stringify(payload).toLowerCase().includes(q)
    })
  }, [loadedItems, search])

  const limitedData = useMemo(() => {
    return filteredData.slice(0, displayLimit)
  }, [filteredData, displayLimit])

  const isTruncated = filteredData.length > displayLimit
  const hasMoreServerItems = total > loadedItems.length

  const handleLoadMore = useCallback(async () => {
    if (isLoadingMore || !hasMoreServerItems) return
    setIsLoadingMore(true)

    try {
      const offset = loadedItems.length
      const res = await fetch(`/api/runs/${runId}/items?offset=${offset}&limit=${PAGE_SIZE}`)
      if (!res.ok) throw new Error("Failed to load more items")

      const data = await res.json()
      const newItems: CrawlItem[] = data.items || data.data || []

      setLoadedItems((prev) => [...prev, ...newItems])
      setDisplayLimit(displayLimit + PAGE_SIZE)
    } catch (err) {
      console.error("Error loading more items:", err)
      toast.error("Failed to load more items from server")
    } finally {
      setIsLoadingMore(false)
    }
  }, [isLoadingMore, hasMoreServerItems, loadedItems.length, runId, displayLimit])

  const cleanData = useMemo(() => {
    return limitedData.map((d) => {
      const raw = d.item || d
      if (typeof raw === "object" && raw !== null) {
        const { id, runId, run_id, ...rest } = raw as any
        return rest
      }
      return raw
    })
  }, [limitedData])

  const handleToggleInternalExpandCollapse = () => {
    if (internalIsAllExpanded) {
      setInternalCollapseAllSignal((s) => s + 1)
      setInternalIsAllExpanded(false)
    } else {
      setInternalExpandAllSignal((s) => s + 1)
      setInternalIsAllExpanded(true)
    }
  }

  return (
    <div className="border border-border bg-card text-foreground overflow-hidden rounded-md shadow-xs flex flex-col transition-all duration-200 h-full flex-1 min-h-0 w-full">
      {purged && (
        <div className="flex items-center gap-2 px-4 py-2.5 bg-amber-500/5 border-b border-amber-500/20 text-amber-600 dark:text-amber-400 text-xs shrink-0">
          <Database className="size-3.5 shrink-0" />
          <span>Scraped items have been automatically deleted based on the data retention policy.</span>
        </div>
      )}

      {/* Internal Toolbar if not hoisted to tabs level */}
      {!hideToolbar && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 bg-muted/40 border-b border-border shrink-0">
          <RunItemsToolbar
            search={internalSearch}
            onSearchChange={setInternalSearch}
            isAllExpanded={internalIsAllExpanded}
            onToggleExpandCollapse={handleToggleInternalExpandCollapse}
            totalCount={total}
            onRefresh={onRefresh}
          />
        </div>
      )}

      {/* Load more from server notice banner */}
      {hasMoreServerItems && (
        <div className="flex items-center justify-between px-4 py-1.5 bg-blue-500/10 border-b border-blue-500/20 text-blue-600 dark:text-blue-400 text-xs shrink-0">
          <div className="flex items-center gap-1.5">
            <ArrowDown className="size-3" />
            <span>
              {loadedItems.length} of {total} items loaded. Load more from server.
            </span>
          </div>
          <button
            type="button"
            onClick={handleLoadMore}
            disabled={isLoadingMore}
            className="underline hover:opacity-80 font-semibold cursor-pointer disabled:opacity-50 flex items-center gap-1"
          >
            {isLoadingMore && <Loader2 className="size-3 animate-spin" />}
            Load {Math.min(PAGE_SIZE, total - loadedItems.length)} more
          </button>
        </div>
      )}

      {/* Truncation warning notice banner */}
      {isTruncated && (
        <div className="flex items-center justify-between px-4 py-1.5 bg-amber-500/10 border-b border-amber-500/20 text-amber-700 dark:text-amber-400 text-xs shrink-0">
          <div className="flex items-center gap-1.5">
            <AlertCircle className="size-3" />
            <span>
              Showing first {displayLimit} of {filteredData.length} loaded items for performance.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setDisplayLimit(displayLimit + 100)}
            className="underline hover:opacity-80 font-semibold cursor-pointer"
          >
            Display 100 more
          </button>
        </div>
      )}

      {/* Items JSON Tree Viewer: Pure JSON tree format like before, where Collapse All collapses each item index rather than root array */}
      <div className="flex-1 min-h-0 p-3 sm:p-4 overflow-auto font-mono text-xs leading-relaxed bg-muted/10 dark:bg-zinc-950/40 select-text">
        {limitedData.length === 0 ? (
          <div className="flex items-center justify-center h-full text-muted-foreground text-xs font-sans py-12">
            {search ? "No items matching search query." : "No scraped items recorded."}
          </div>
        ) : (
          <div className="font-mono text-xs leading-relaxed select-text space-y-0.5">
            <span className="text-muted-foreground font-bold select-none">[</span>
            <div className="pl-4 border-l border-border/40 ml-1.5 space-y-0.5 my-0.5">
              {cleanData.map((item, idx) => (
                <JsonNode
                  key={idx}
                  keyName={idx}
                  value={item}
                  depth={1}
                  isLast={idx === cleanData.length - 1}
                  initialExpandDepth={Infinity}
                  expandAllSignal={effectiveExpandSignal}
                  collapseAllSignal={effectiveCollapseSignal}
                  filterQuery={search}
                />
              ))}
            </div>
            <span className="text-muted-foreground font-bold select-none">]</span>
          </div>
        )}
      </div>
    </div>
  )
}
