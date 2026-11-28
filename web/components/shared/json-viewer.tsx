"use client"

import { useState, useMemo, useCallback } from "react"
import {
  ChevronDown,
  ChevronRight,
  FileJson,
  Copy,
  Check,
  Search,
  Code2,
  ListTree,
  ChevronsUpDown,
  ChevronsDownUp,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { CopyButton } from "@/components/shared/copy-button"
import { toast } from "sonner"

export interface JsonViewerProps {
  data: any
  title?: string
  defaultExpanded?: boolean
  initialExpandDepth?: number
  maxHeight?: string
  className?: string
  showSearch?: boolean
  showViewToggle?: boolean
  showExpandCollapseAll?: boolean
  searchPlaceholder?: string
}

function getType(value: any): "object" | "array" | "string" | "number" | "boolean" | "null" | "undefined" {
  if (value === null) return "null"
  if (value === undefined) return "undefined"
  if (Array.isArray(value)) return "array"
  return typeof value as any
}

function formatPrimitive(value: any, type: string): string {
  if (type === "string") return `"${value}"`
  if (type === "null") return "null"
  if (type === "undefined") return "undefined"
  return String(value)
}

function getPrimitiveClass(type: string): string {
  switch (type) {
    case "string":
      return "text-emerald-600 dark:text-emerald-400 break-all"
    case "number":
      return "text-amber-600 dark:text-amber-400 font-mono"
    case "boolean":
      return "text-indigo-600 dark:text-indigo-400 font-semibold"
    case "null":
    case "undefined":
      return "text-muted-foreground italic font-semibold"
    default:
      return "text-foreground"
  }
}

interface JsonNodeProps {
  keyName?: string | number
  value: any
  depth: number
  isLast?: boolean
  initialExpandDepth: number
  expandAllSignal: number
  collapseAllSignal: number
  filterQuery?: string
}

export function JsonNode({
  keyName,
  value,
  depth,
  isLast = true,
  initialExpandDepth,
  expandAllSignal,
  collapseAllSignal,
  filterQuery = "",
}: JsonNodeProps) {
  const type = getType(value)
  const isExpandable = type === "object" || type === "array"

  // Local expand state
  const [isOpen, setIsOpen] = useState<boolean>(() => {
    return depth < initialExpandDepth
  })
  const [lastExpandSignal, setLastExpandSignal] = useState(expandAllSignal)
  const [lastCollapseSignal, setLastCollapseSignal] = useState(collapseAllSignal)

  // Sync with global Expand All / Collapse All signals
  if (expandAllSignal !== lastExpandSignal) {
    setLastExpandSignal(expandAllSignal)
    if (isExpandable) setIsOpen(true)
  }
  if (collapseAllSignal !== lastCollapseSignal) {
    setLastCollapseSignal(collapseAllSignal)
    if (isExpandable) setIsOpen(false)
  }

  // Filter check
  const matchesFilter = useMemo(() => {
    if (!filterQuery) return true
    const q = filterQuery.toLowerCase()
    if (keyName !== undefined && String(keyName).toLowerCase().includes(q)) return true
    if (!isExpandable && String(value).toLowerCase().includes(q)) return true
    if (isExpandable) {
      try {
        return JSON.stringify(value).toLowerCase().includes(q)
      } catch {
        return false
      }
    }
    return false
  }, [filterQuery, keyName, value, isExpandable])

  if (!matchesFilter) return null

  // Copy node value helper
  const handleCopyNode = (e: React.MouseEvent) => {
    e.stopPropagation()
    const text = typeof value === "object" ? JSON.stringify(value, null, 2) : String(value)
    navigator.clipboard.writeText(text)
    toast.success("Copied to clipboard")
  }

  if (!isExpandable) {
    return (
      <div className="group flex items-start gap-1 py-0.5 px-1 rounded-xs hover:bg-muted/40 font-mono text-xs leading-relaxed">
        {keyName !== undefined && (
          <span className="text-foreground/80 dark:text-foreground/80 font-medium select-none shrink-0">
            {typeof keyName === "number" ? (
              <span className="text-muted-foreground font-normal">{keyName}: </span>
            ) : (
              <span className="text-primary/90 dark:text-primary/90 font-medium">"{keyName}": </span>
            )}
          </span>
        )}
        <span className={getPrimitiveClass(type)}>
          {formatPrimitive(value, type)}
        </span>
        {!isLast && <span className="text-muted-foreground select-none">,</span>}

        {/* Hover copy button */}
        <button
          type="button"
          onClick={handleCopyNode}
          title="Copy value"
          className="opacity-0 group-hover:opacity-100 transition-opacity ml-1.5 p-0.5 text-muted-foreground hover:text-foreground cursor-pointer"
        >
          <Copy className="size-2.5" />
        </button>
      </div>
    )
  }

  const isArray = type === "array"
  const keys = isArray ? [] : Object.keys(value || {})
  const length = isArray ? value.length : keys.length
  const openBracket = isArray ? "[" : "{"
  const closeBracket = isArray ? "]" : "}"

  return (
    <div className="group/node font-mono text-xs leading-relaxed py-0.5">
      {/* Node Header Row */}
      <div
        onClick={() => setIsOpen(!isOpen)}
        className="flex items-center gap-1 py-0.5 px-1 rounded-xs hover:bg-muted/50 cursor-pointer select-none"
      >
        <button
          type="button"
          className="p-0.5 text-muted-foreground hover:text-foreground transition-colors shrink-0"
        >
          {isOpen ? (
            <ChevronDown className="size-3.5" />
          ) : (
            <ChevronRight className="size-3.5" />
          )}
        </button>

        {keyName !== undefined && (
          <span className="font-medium shrink-0">
            {typeof keyName === "number" ? (
              <span className="text-muted-foreground font-normal">{keyName}: </span>
            ) : (
              <span className="text-primary font-medium">"{keyName}": </span>
            )}
          </span>
        )}

        <span>{openBracket}</span>

        {!isOpen && (
          <span className="text-muted-foreground text-xs mx-1 px-1.5 py-0.2 bg-muted/60 border border-border/50 rounded-xs">
            {isArray ? `${length} items` : `${length} keys`}
          </span>
        )}

        {!isOpen && <span>{closeBracket}</span>}
        {!isOpen && !isLast && <span className="text-muted-foreground">,</span>}

        {/* Hover copy node JSON */}
        <button
          type="button"
          onClick={handleCopyNode}
          title={isArray ? "Copy array" : "Copy object"}
          className="opacity-0 group-hover/node:opacity-100 transition-opacity ml-1.5 p-0.5 text-muted-foreground hover:text-foreground cursor-pointer"
        >
          <Copy className="size-2.5" />
        </button>
      </div>

      {/* Expanded Children */}
      {isOpen && (
        <div className="pl-4 ml-2 border-l border-border/50 space-y-0.5">
          {isArray
            ? value.map((item: any, index: number) => (
                <JsonNode
                  key={index}
                  keyName={index}
                  value={item}
                  depth={depth + 1}
                  isLast={index === value.length - 1}
                  initialExpandDepth={initialExpandDepth}
                  expandAllSignal={expandAllSignal}
                  collapseAllSignal={collapseAllSignal}
                  filterQuery={filterQuery}
                />
              ))
            : keys.map((k, index) => (
                <JsonNode
                  key={k}
                  keyName={k}
                  value={value[k]}
                  depth={depth + 1}
                  isLast={index === keys.length - 1}
                  initialExpandDepth={initialExpandDepth}
                  expandAllSignal={expandAllSignal}
                  collapseAllSignal={collapseAllSignal}
                  filterQuery={filterQuery}
                />
              ))}
        </div>
      )}

      {isOpen && (
        <div className="pl-2">
          <span>{closeBracket}</span>
          {!isLast && <span className="text-muted-foreground">,</span>}
        </div>
      )}
    </div>
  )
}

export function JsonViewer({
  data,
  title,
  defaultExpanded = true,
  initialExpandDepth = 2,
  maxHeight = "max-h-[500px]",
  className = "",
  showSearch = true,
  showViewToggle = true,
  showExpandCollapseAll = true,
  searchPlaceholder = "Search JSON...",
}: JsonViewerProps) {
  const [viewMode, setViewMode] = useState<"tree" | "raw">("tree")
  const [search, setSearch] = useState("")
  const [expandAllSignal, setExpandAllSignal] = useState(0)
  const [collapseAllSignal, setCollapseAllSignal] = useState(0)
  const [isSectionOpen, setIsSectionOpen] = useState(title ? defaultExpanded : true)

  const parsedData = useMemo(() => {
    if (typeof data === "string") {
      try {
        return JSON.parse(data)
      } catch {
        return data
      }
    }
    return data
  }, [data])

  const jsonString = useMemo(() => {
    if (typeof data === "string") return data
    try {
      return JSON.stringify(data, null, 2)
    } catch {
      return String(data)
    }
  }, [data])

  const handleExpandAll = useCallback(() => {
    setExpandAllSignal((prev) => prev + 1)
  }, [])

  const handleCollapseAll = useCallback(() => {
    setCollapseAllSignal((prev) => prev + 1)
  }, [])

  return (
    <div className={`rounded-sm border border-border bg-card overflow-hidden shadow-xs ${className}`}>
      {/* Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-muted/40 border-b border-border text-xs">
        <div className="flex items-center gap-2">
          {title ? (
            <button
              type="button"
              onClick={() => setIsSectionOpen(!isSectionOpen)}
              className="flex items-center gap-1.5 font-semibold text-foreground hover:text-primary transition-colors select-none cursor-pointer"
            >
              {isSectionOpen ? (
                <ChevronDown className="size-3.5" />
              ) : (
                <ChevronRight className="size-3.5" />
              )}
              <FileJson className="size-3.5 text-primary" />
              <span>{title}</span>
            </button>
          ) : (
            <div className="flex items-center gap-1.5 font-semibold text-foreground">
              <FileJson className="size-3.5 text-primary" />
              <span>JSON Viewer</span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          {/* Search Filter */}
          {showSearch && (
            <div className="relative w-36 sm:w-48">
              <Search className="absolute left-2 top-2 size-3 text-muted-foreground" />
              <Input
                placeholder={searchPlaceholder}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-7 h-7 text-xs bg-background font-mono placeholder:font-sans placeholder:text-xs"
              />
            </div>
          )}

          {/* Expand / Collapse All (in tree mode) */}
          {showExpandCollapseAll && viewMode === "tree" && (
            <div className="flex items-center border border-border rounded-xs overflow-hidden bg-background">
              <Button
                variant="ghost"
                size="xs"
                onClick={handleExpandAll}
                className="h-6 px-1.5 text-xs text-muted-foreground hover:text-foreground cursor-pointer rounded-none gap-0.5"
                title="Expand All"
              >
                <ChevronsUpDown className="size-3" />
                <span className="hidden sm:inline">Expand</span>
              </Button>
              <div className="w-px h-3.5 bg-border" />
              <Button
                variant="ghost"
                size="xs"
                onClick={handleCollapseAll}
                className="h-6 px-1.5 text-xs text-muted-foreground hover:text-foreground cursor-pointer rounded-none gap-0.5"
                title="Collapse All"
              >
                <ChevronsDownUp className="size-3" />
                <span className="hidden sm:inline">Collapse</span>
              </Button>
            </div>
          )}

          {/* Tree / Raw View Toggle */}
          {showViewToggle && (
            <div className="flex items-center border border-border rounded-xs overflow-hidden bg-background">
              <Button
                variant={viewMode === "tree" ? "secondary" : "ghost"}
                size="xs"
                onClick={() => setViewMode("tree")}
                className="h-6 px-2 text-xs gap-1 cursor-pointer rounded-none font-medium"
                title="Tree View"
              >
                <ListTree className="size-3" />
                <span className="hidden sm:inline">Tree</span>
              </Button>
              <Button
                variant={viewMode === "raw" ? "secondary" : "ghost"}
                size="xs"
                onClick={() => setViewMode("raw")}
                className="h-6 px-2 text-xs gap-1 cursor-pointer rounded-none font-medium"
                title="Raw JSON View"
              >
                <Code2 className="size-3" />
                <span className="hidden sm:inline">Raw</span>
              </Button>
            </div>
          )}

          {/* Copy Full JSON */}
          <CopyButton value={jsonString} size="icon-xs" />
        </div>
      </div>

      {/* Main Content Area */}
      {isSectionOpen && (
        <div className={`overflow-auto p-3 font-mono text-xs bg-card ${maxHeight}`}>
          {viewMode === "tree" ? (
            <div className="select-text">
              <JsonNode
                value={parsedData}
                depth={0}
                initialExpandDepth={initialExpandDepth}
                expandAllSignal={expandAllSignal}
                collapseAllSignal={collapseAllSignal}
                filterQuery={search}
              />
            </div>
          ) : (
            <pre className="p-2 text-xs font-mono overflow-auto leading-relaxed text-foreground select-text whitespace-pre">
              <code>{jsonString}</code>
            </pre>
          )}
        </div>
      )}
    </div>
  )
}
