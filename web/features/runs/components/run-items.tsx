"use client"

import { useState, useMemo, useEffect, useCallback } from "react"
import {
  Search,
  FileJson,
  AlertCircle,
  Loader2,
  ArrowDown,
  ChevronsUpDown,
  ChevronsDownUp,
  RefreshCw,
  Database,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { JsonNode } from "@/components/shared/json-viewer"
import { toast } from "sonner"
import type { CrawlItem } from "../types"

interface RunItemsProps {
  runId: string
  items: CrawlItem[]
  totalCount?: number
  outputLocation?: string | null
  outputFormat?: string | null
  storageType?: string | null
  storageName?: string | null
  onRefresh?: () => void
  purged?: boolean
}

const DEFAULT_LIMIT = 100
const PAGE_SIZE = 100

export function RunItems({
  runId,
  items,
  totalCount,
  onRefresh,
  purged = false,
}: RunItemsProps) {
  const [search, setSearch] = useState("")
  const [displayLimit, setDisplayLimit] = useState<number>(DEFAULT_LIMIT)
  const [loadedItems, setLoadedItems] = useState<CrawlItem[]>(items)
  const [isLoadingMore, setIsLoadingMore] = useState(false)
  const [expandAllSignal, setExpandAllSignal] = useState(0)
  const [collapseAllSignal, setCollapseAllSignal] = useState(0)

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
      setDisplayLimit((prev) => prev + PAGE_SIZE)
    } catch (err) {
      console.error("Error loading more items:", err)
      toast.error("Failed to load more items from server")
    } finally {
      setIsLoadingMore(false)
    }
  }, [isLoadingMore, hasMoreServerItems, loadedItems.length, runId])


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

  return (
    <div className="space-y-4">
      {purged && (
        <div className="flex items-center gap-2 px-4 py-3 bg-amber-500/5 border border-amber-500/20 rounded-sm text-amber-600 dark:text-amber-400 text-xs">
          <Database className="size-3.5 shrink-0" />
          <span>Scraped items have been automatically deleted based on the data retention policy.</span>
        </div>
      )}
      {/* Main Items JSON Viewer Container */}
      <div className="border border-border bg-card text-foreground overflow-hidden rounded-sm shadow-xs flex flex-col transition-all duration-200 min-h-[500px] h-[calc(100vh-16rem)] max-h-[85vh] w-full">
        {/* Toolbar Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-muted/40 border-b border-border shrink-0">
          <div className="flex items-center gap-2.5">
            <FileJson className="size-4 text-primary" />
            <span className="text-xs font-semibold text-foreground">
              Scraped Items JSON
            </span>
            <Badge variant="secondary" className="text-xs font-mono px-1.5 py-0">
              {total} items
            </Badge>
            {isTruncated && (
              <span className="text-xs text-muted-foreground font-mono hidden sm:inline">
                (Showing first {displayLimit})
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Search */}
            <div className="relative w-36 sm:w-44">
              <Search className="absolute left-2 top-2 size-3 text-muted-foreground" />
              <Input
                placeholder="Search JSON..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-7 h-7 text-xs bg-background font-mono"
              />
            </div>

            {/* Expand / Collapse All Controls */}
            <div className="flex items-center border border-border rounded-xs overflow-hidden bg-background">
              <Button
                variant="ghost"
                size="xs"
                onClick={() => setExpandAllSignal((s) => s + 1)}
                className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground cursor-pointer rounded-none gap-1"
                title="Expand All Nodes"
              >
                <ChevronsUpDown className="size-3" />
                <span className="hidden md:inline">Expand All</span>
              </Button>
              <div className="w-px h-3.5 bg-border" />
              <Button
                variant="ghost"
                size="xs"
                onClick={() => setCollapseAllSignal((s) => s + 1)}
                className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground cursor-pointer rounded-none gap-1"
                title="Collapse All Nodes"
              >
                <ChevronsDownUp className="size-3" />
                <span className="hidden md:inline">Collapse All</span>
              </Button>
            </div>

            {/* Limit Selector */}
            {filteredData.length > DEFAULT_LIMIT && (
              <Select
                value={String(displayLimit)}
                onValueChange={(val: any) => val && setDisplayLimit(Number(val))}
              >
                <SelectTrigger size="sm" className="h-7 px-2 text-xs font-mono w-[110px]">
                  <SelectValue placeholder="Limit" />
                </SelectTrigger>
                <SelectContent className="font-mono text-xs">
                  <SelectItem value="100">Limit 100</SelectItem>
                  <SelectItem value="250">Limit 250</SelectItem>
                  <SelectItem value="500">Limit 500</SelectItem>
                  <SelectItem value={String(filteredData.length)}>
                    All ({filteredData.length})
                  </SelectItem>
                </SelectContent>
              </Select>
            )}


            {/* Refresh Button */}
            {onRefresh && (
              <Button
                variant="ghost"
                size="icon-xs"
                onClick={onRefresh}
                className="text-muted-foreground hover:text-foreground cursor-pointer h-7 w-7"
                title="Refresh items"
              >
                <RefreshCw className="size-3" />
              </Button>
            )}
          </div>
        </div>

        {/* Load more banner */}
        {hasMoreServerItems && (
          <div className="flex items-center justify-between px-4 py-1.5 bg-blue-500/10 border-b border-blue-500/20 text-blue-600 dark:text-blue-400 text-xs">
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
          <div className="flex items-center justify-between px-4 py-1.5 bg-amber-500/10 border-b border-amber-500/20 text-amber-700 dark:text-amber-400 text-xs">
            <div className="flex items-center gap-1.5">
              <AlertCircle className="size-3" />
              <span>
                Showing first {displayLimit} of {filteredData.length} loaded items for performance.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setDisplayLimit((prev) => prev + 100)}
              className="underline hover:opacity-80 font-semibold cursor-pointer"
            >
              Display 100 more
            </button>
          </div>
        )}

        {/* Items JSON Viewer Content - Tree view all expanded by default */}
        <div className="flex-1 p-4 overflow-auto font-mono text-xs leading-relaxed bg-muted/10 dark:bg-zinc-950/40 select-text">
          {limitedData.length === 0 ? (
            <div className="flex items-center justify-center h-full text-muted-foreground text-xs font-sans">
              {search ? "No items matching search query." : "No scraped items recorded."}
            </div>
          ) : (
            <div className="space-y-0.5">
              <JsonNode
                value={cleanData}
                depth={0}
                initialExpandDepth={Infinity}
                expandAllSignal={expandAllSignal}
                collapseAllSignal={collapseAllSignal}
                filterQuery={search}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
