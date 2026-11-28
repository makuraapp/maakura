"use client"

import { useState, useMemo, useEffect, useCallback } from "react"
import {
  Search,
  AlertCircle,
  Loader2,
  ArrowDown,
  ChevronsUpDown,
  ChevronsDownUp,
  ChevronRight,
  RefreshCw,
  Database,
  X,
  Table,
  Braces,
  AlignLeft,
  Copy,
  Check,
  ExternalLink,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { JsonNode } from "@/components/shared/json-viewer"
import { CopyButton } from "@/components/shared/copy-button"
import { tableShell } from "@/lib/ui-classes"
import { cn } from "@/lib/utils"
import { toast } from "sonner"
import type { CrawlItem } from "../types"

export type ItemViewFormat = "json" | "csv" | "jsonl"

export interface RunItemsToolbarProps {
  search: string
  onSearchChange: (s: string) => void
  format?: ItemViewFormat
  onFormatChange?: (f: ItemViewFormat) => void
  isAllExpanded?: boolean
  onToggleExpandCollapse?: () => void
  totalCount?: number
  onRefresh?: () => void
}

export function RunItemsToolbar({
  search,
  onSearchChange,
  format = "json",
  onFormatChange,
  isAllExpanded = true,
  onToggleExpandCollapse,
  totalCount,
  onRefresh,
}: RunItemsToolbarProps) {
  const searchPlaceholder =
    format === "csv"
      ? "Search table records..."
      : format === "jsonl"
      ? "Search JSON lines..."
      : "Search JSON fields..."

  return (
    <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
      {/* Format Selector: Table (CSV), Tree (JSON), Lines (JSONL) */}
      {onFormatChange && (
        <div className="inline-flex items-center rounded-md border border-border bg-muted/40 p-0.5 shrink-0">
          <button
            type="button"
            onClick={() => onFormatChange("csv")}
            className={cn(
              "px-2 py-1 text-xs font-medium rounded transition-colors flex items-center gap-1.5 cursor-pointer",
              format === "csv"
                ? "bg-background text-foreground shadow-xs font-semibold"
                : "text-muted-foreground hover:text-foreground"
            )}
            title="Tabular View (CSV format)"
          >
            <Table className="size-3.5 text-primary" />
            <span className="hidden sm:inline">Table (CSV)</span>
          </button>
          <button
            type="button"
            onClick={() => onFormatChange("json")}
            className={cn(
              "px-2 py-1 text-xs font-medium rounded transition-colors flex items-center gap-1.5 cursor-pointer",
              format === "json"
                ? "bg-background text-foreground shadow-xs font-semibold"
                : "text-muted-foreground hover:text-foreground"
            )}
            title="Tree View (JSON format)"
          >
            <Braces className="size-3.5 text-primary" />
            <span className="hidden sm:inline">JSON</span>
          </button>
          <button
            type="button"
            onClick={() => onFormatChange("jsonl")}
            className={cn(
              "px-2 py-1 text-xs font-medium rounded transition-colors flex items-center gap-1.5 cursor-pointer",
              format === "jsonl"
                ? "bg-background text-foreground shadow-xs font-semibold"
                : "text-muted-foreground hover:text-foreground"
            )}
            title="Raw Lines (JSONL format)"
          >
            <AlignLeft className="size-3.5 text-primary" />
            <span className="hidden sm:inline">JSONL</span>
          </button>
        </div>
      )}

      {/* Search Input */}
      <div className="relative w-36 sm:w-48">
        <Search className="absolute left-2.5 top-2 size-3 text-muted-foreground pointer-events-none" />
        <Input
          placeholder={searchPlaceholder}
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          className="pl-7 pr-6 h-7 text-xs bg-background font-mono border-border text-foreground placeholder:font-sans placeholder:text-[11px] placeholder:text-muted-foreground"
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

      {/* Expand/Collapse All (JSON tree + CSV table) */}
      {(format === "json" || format === "csv") && onToggleExpandCollapse && (
        <Button
          variant="outline"
          size="xs"
          onClick={onToggleExpandCollapse}
          className="h-7 px-2.5 text-xs text-muted-foreground hover:text-foreground gap-1.5 cursor-pointer font-medium"
          title={
            isAllExpanded
              ? format === "csv"
                ? "Collapse all rows"
                : "Collapse each item"
              : format === "csv"
              ? "Expand all rows"
              : "Expand each item"
          }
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
      )}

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
  format?: ItemViewFormat
  onFormatChange?: (f: ItemViewFormat) => void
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

function normalizeInitialFormat(outputFormat?: string | null): ItemViewFormat {
  const f = (outputFormat || "").toLowerCase()
  if (f === "csv") return "csv"
  if (f === "jsonl") return "jsonl"
  return "json"
}

function renderCellValue(val: any) {
  if (val === null || val === undefined) {
    return <span className="text-muted-foreground/40 font-mono">—</span>
  }
  if (typeof val === "number") {
    return <span className="font-mono text-center block">{val.toLocaleString()}</span>
  }
  if (typeof val === "boolean") {
    return (
      <span className="flex justify-center">
        <Badge
          variant={val ? "success" : "secondary"}
          className="text-[10px] font-mono px-1.5 py-0 uppercase"
        >
          {String(val)}
        </Badge>
      </span>
    )
  }
  if (typeof val === "string") {
    if (val.startsWith("http://") || val.startsWith("https://")) {
      return (
        <div className="flex items-center gap-1.5 max-w-xs sm:max-w-sm" onClick={(e) => e.stopPropagation()}>
          <a
            href={val}
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary hover:underline truncate font-mono text-[11px]"
            title={val}
          >
            {val}
          </a>
          <CopyButton value={val} size="icon-xs" label="URL copied" />
        </div>
      )
    }
    return (
      <span className="truncate max-w-xs sm:max-w-md block" title={val}>
        {val}
      </span>
    )
  }
  if (Array.isArray(val)) {
    if (val.length === 0) return <span className="text-muted-foreground/40 font-mono">[]</span>
    if (val.every((v) => typeof v === "string" || typeof v === "number")) {
      return (
        <div className="flex items-center gap-1 flex-wrap max-w-xs">
          {val.slice(0, 3).map((v, i) => (
            <Badge key={i} variant="outline" className="text-[10px] px-1 py-0">
              {String(v)}
            </Badge>
          ))}
          {val.length > 3 && (
            <span className="text-[10px] text-muted-foreground font-mono">+{val.length - 3}</span>
          )}
        </div>
      )
    }
    const str = JSON.stringify(val)
    return (
      <span className="font-mono text-[11px] text-muted-foreground truncate max-w-xs block" title={str}>
        {str}
      </span>
    )
  }
  if (typeof val === "object") {
    const str = JSON.stringify(val)
    return (
      <span className="font-mono text-[11px] text-muted-foreground truncate max-w-xs block" title={str}>
        {str}
      </span>
    )
  }
  return String(val)
}

// Full (unclipped) rendering of a value for an expanded cell.
// The w-0 min-w-full wrapper keeps the column at its collapsed width
// (zero min-content contribution) so growth is vertical only.
function renderExpandedCellValue(val: any) {
  if (val === null || val === undefined) {
    return <span className="text-muted-foreground/40 font-mono">—</span>
  }
  if (typeof val === "number") {
    return <span className="font-mono">{val.toLocaleString()}</span>
  }
  if (typeof val === "boolean") {
    return (
      <Badge
        variant={val ? "success" : "secondary"}
        className="text-[10px] font-mono px-1.5 py-0 uppercase"
      >
        {String(val)}
      </Badge>
    )
  }
  if (typeof val === "string") {
    if (val.startsWith("http://") || val.startsWith("https://")) {
      return (
        <span className="block w-0 min-w-full">
          <a
            href={val}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="text-primary hover:underline break-all font-mono text-[11px]"
          >
            {val}
          </a>
        </span>
      )
    }
    return (
      <span className="block w-0 min-w-full whitespace-pre-wrap break-words font-mono text-[11px]">
        {val}
      </span>
    )
  }
  if (typeof val === "object") {
    return (
      <span className="block w-0 min-w-full whitespace-pre-wrap break-words font-mono text-[11px] text-muted-foreground">
        {JSON.stringify(val, null, 2)}
      </span>
    )
  }
  return <span className="block w-0 min-w-full">{String(val)}</span>
}

export function RunItems({
  runId,
  items,
  totalCount,
  search: externalSearch,
  format: externalFormat,
  onFormatChange: externalOnFormatChange,
  displayLimit: externalDisplayLimit,
  expandAllSignal = 0,
  collapseAllSignal = 0,
  onDisplayLimitChange: externalOnDisplayLimitChange,
  outputFormat,
  onRefresh,
  purged = false,
  hideToolbar = false,
}: RunItemsProps) {
  const [internalSearch, setInternalSearch] = useState("")
  const [internalFormat, setInternalFormat] = useState<ItemViewFormat>(() =>
    normalizeInitialFormat(outputFormat)
  )
  const [internalDisplayLimit, setInternalDisplayLimit] = useState<number>(DEFAULT_LIMIT)
  const [loadedItems, setLoadedItems] = useState<CrawlItem[]>(items)
  const [isLoadingMore, setIsLoadingMore] = useState(false)
  const [internalIsAllExpanded, setInternalIsAllExpanded] = useState(true)
  const [internalExpandAllSignal, setInternalExpandAllSignal] = useState(0)
  const [internalCollapseAllSignal, setInternalCollapseAllSignal] = useState(0)
  const [copiedAllJsonl, setCopiedAllJsonl] = useState(false)
  const [csvExpansion, setCsvExpansion] = useState<{
    expandSig: number
    collapseSig: number
    rows: Set<number>
  }>({ expandSig: 0, collapseSig: 0, rows: new Set() })

  const activeFormat = externalFormat ?? internalFormat
  const handleFormatChange = externalOnFormatChange ?? setInternalFormat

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

  // Sync format if outputFormat prop changes and no external format override was set
  useEffect(() => {
    if (!externalFormat && outputFormat) {
      setInternalFormat(normalizeInitialFormat(outputFormat))
    }
  }, [outputFormat, externalFormat])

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

  // Unique column headers for Tabular (CSV) view
  const columns = useMemo(() => {
    const keysSet = new Set<string>()
    for (const item of cleanData) {
      if (item && typeof item === "object" && !Array.isArray(item)) {
        Object.keys(item).forEach((k) => keysSet.add(k))
      }
    }
    if (keysSet.size === 0) return ["value"]
    return Array.from(keysSet)
  }, [cleanData])

  // Expanded CSV rows: derived from stored rows + Expand/Collapse All signals.
  // A stale signal means the button was pressed since the last manual toggle,
  // so all rows are expanded (or none) without a state round-trip.
  const expandedCsvRows = useMemo(() => {
    if (csvExpansion.collapseSig !== effectiveCollapseSignal) return new Set<number>()
    if (csvExpansion.expandSig !== effectiveExpandSignal) {
      return new Set(cleanData.map((_, i) => i))
    }
    return csvExpansion.rows
  }, [csvExpansion, effectiveExpandSignal, effectiveCollapseSignal, cleanData])

  const toggleCsvRow = (idx: number) => {
    setCsvExpansion((prev) => {
      const rows = new Set(prev.rows)
      if (rows.has(idx)) {
        rows.delete(idx)
      } else {
        rows.add(idx)
      }
      return { expandSig: effectiveExpandSignal, collapseSig: effectiveCollapseSignal, rows }
    })
  }

  const handleToggleInternalExpandCollapse = () => {
    if (internalIsAllExpanded) {
      setInternalCollapseAllSignal((s) => s + 1)
      setInternalIsAllExpanded(false)
    } else {
      setInternalExpandAllSignal((s) => s + 1)
      setInternalIsAllExpanded(true)
    }
  }

  const handleCopyAllJsonl = () => {
    const jsonlString = cleanData.map((item) => JSON.stringify(item)).join("\n")
    navigator.clipboard.writeText(jsonlString)
    setCopiedAllJsonl(true)
    toast.success(`Copied ${cleanData.length} JSON lines to clipboard`)
    setTimeout(() => setCopiedAllJsonl(false), 2000)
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
            format={activeFormat}
            onFormatChange={handleFormatChange}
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

      {/* ── Mode 1: Tabular (CSV format) ── */}
      {activeFormat === "csv" && (
        <div className="flex-1 min-h-0 overflow-auto">
          {cleanData.length === 0 ? (
            <div className="flex items-center justify-center h-full text-muted-foreground text-xs font-sans py-12">
              {search ? "No records matching search query." : "No scraped items recorded."}
            </div>
          ) : (
            <div className="min-w-full inline-block align-middle">
              <table className="w-full text-xs text-left border-collapse">
                <thead className="bg-muted/60 text-muted-foreground font-semibold sticky top-0 z-10 border-b border-border shadow-xs backdrop-blur-xs">
                  <tr>
                    <th className="px-3 py-2 w-12 text-center font-mono text-[11px] border-r border-border/40 select-none">
                      #
                    </th>
                    {columns.map((col) => (
                      <th
                        key={col}
                        className="px-4 py-2 font-mono text-[11px] font-semibold text-foreground capitalize border-r border-border/20 last:border-r-0 whitespace-nowrap"
                      >
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {cleanData.map((row, idx) => {
                    const isRowExpanded = expandedCsvRows.has(idx)
                    return (
                      <tr
                        key={idx}
                        onClick={() => toggleCsvRow(idx)}
                        className={cn(
                          "transition-colors group select-text cursor-pointer",
                          isRowExpanded ? "bg-muted/30" : "hover:bg-muted/30"
                        )}
                        title={isRowExpanded ? "Click to collapse row" : "Click to expand row"}
                      >
                        <td className="px-2 py-2 text-center font-mono text-[11px] text-muted-foreground border-r border-border/40 select-none">
                          <div className="flex items-center justify-center gap-0.5">
                            <ChevronRight
                              className={cn(
                                "size-3 text-muted-foreground/60 transition-transform shrink-0",
                                isRowExpanded && "rotate-90 text-foreground"
                              )}
                            />
                            <span>{idx + 1}</span>
                          </div>
                        </td>
                        {columns.map((col) => {
                          const cellVal =
                            row && typeof row === "object" && !Array.isArray(row)
                              ? row[col]
                              : col === "value"
                              ? row
                              : undefined
                          return (
                            <td
                              key={col}
                              className={cn(
                                "px-4 py-2 text-xs border-r border-border/20 last:border-r-0",
                                isRowExpanded ? "align-top" : "align-middle"
                              )}
                            >
                              {isRowExpanded
                                ? renderExpandedCellValue(cellVal)
                                : renderCellValue(cellVal)}
                            </td>
                          )
                        })}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ── Mode 2: JSON Tree (JSON format) ── */}
      {activeFormat === "json" && (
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
      )}

      {/* ── Mode 3: Raw JSON Lines (JSONL format) ── */}
      {activeFormat === "jsonl" && (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-card text-foreground">
          {/* JSONL Sub-header with copy all */}
          {cleanData.length > 0 && (
            <div className="flex items-center justify-between px-3.5 py-1.5 bg-muted/30 border-b border-border text-[11px] font-mono text-muted-foreground shrink-0">
              <span>{cleanData.length} JSON Lines formatted</span>
              <Button
                variant="ghost"
                size="xs"
                onClick={handleCopyAllJsonl}
                className="h-6 px-2 text-xs text-muted-foreground hover:text-foreground hover:bg-muted/50 gap-1.5 cursor-pointer"
                title="Copy all lines to clipboard"
              >
                {copiedAllJsonl ? (
                  <>
                    <Check className="size-3 text-emerald-600 dark:text-emerald-400" />
                    <span className="text-emerald-600 dark:text-emerald-400 font-medium">Copied!</span>
                  </>
                ) : (
                  <>
                    <Copy className="size-3" />
                    <span>Copy All JSONL</span>
                  </>
                )}
              </Button>
            </div>
          )}

          <div className="flex-1 min-h-0 overflow-auto p-2 sm:p-3 font-mono text-xs leading-relaxed select-text bg-muted/10 dark:bg-zinc-950/40">
            {cleanData.length === 0 ? (
              <div className="flex items-center justify-center h-full text-muted-foreground text-xs font-sans py-12">
                {search ? "No lines matching search query." : "No scraped items recorded."}
              </div>
            ) : (
              <div className="space-y-0.5">
                {cleanData.map((item, idx) => {
                  const lineStr = JSON.stringify(item)
                  return (
                    <div
                      key={idx}
                      className="flex items-start hover:bg-muted/40 rounded transition-colors py-0.5 group"
                    >
                      {/* Monospace Line Number Gutter */}
                      <span className="w-12 pr-3 text-right text-[11px] font-mono select-none text-muted-foreground/50 group-hover:text-muted-foreground border-r border-border/60 shrink-0">
                        {idx + 1}
                      </span>
                      {/* JSON Line Content */}
                      <div className="pl-3 pr-2 flex-1 min-w-0 font-mono text-xs text-foreground/90 whitespace-pre overflow-x-auto select-text">
                        {lineStr}
                      </div>
                      {/* Quick Line Copy */}
                      <div className="opacity-0 group-hover:opacity-100 transition-opacity pr-2 shrink-0 self-center">
                        <CopyButton value={lineStr} size="icon-xs" label="Line copied" />
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
