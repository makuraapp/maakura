"use client"

import React, { memo } from "react"
import { Handle, Position } from "@xyflow/react"
import { Box, CheckCircle2, Loader2, XCircle } from "lucide-react"
import type { SpiderStepDef } from "../../types"

export interface SpiderNodeData extends Record<string, unknown> {
  step: SpiderStepDef
  index: number
  isSelected?: boolean
  runStatus?: "QUEUED" | "RUNNING" | "COMPLETED" | "FAILED" | "SKIPPED" | null
  onSelect?: () => void
}

function SpiderNodeComponent({ data }: { data: SpiderNodeData }) {
  const { step, isSelected, runStatus, onSelect } = data

  const displayName = step.spiderName || step.name || "Select spider"
  const isConfigured = Boolean(step.spiderName)

  return (
    <div
      onClick={(e) => {
        e.stopPropagation()
        onSelect?.()
      }}
      className={`group relative flex items-center gap-2.5 px-3 py-2 rounded-lg border bg-card text-card-foreground shadow-xs transition-all cursor-pointer min-w-[170px] max-w-[240px] select-none ${
        isSelected
          ? "border-primary ring-2 ring-primary/25 shadow-sm"
          : "border-border hover:border-primary/50 hover:shadow-xs"
      }`}
    >
      {/* Target handle (left) */}
      <Handle
        type="target"
        position={Position.Left}
        id="target"
        className="!w-2.5 !h-2.5 !bg-primary !border-2 !border-background !-left-1.5 transition-transform hover:scale-125"
      />

      {/* Spider Icon */}
      <div
        className={`p-1.5 rounded-md shrink-0 transition-colors ${
          isSelected
            ? "bg-primary text-primary-foreground"
            : "bg-primary/10 text-primary"
        }`}
      >
        <Box className="size-3.5" />
      </div>

      {/* Spider Name */}
      <div className="min-w-0 flex-1">
        <div
          className={`text-xs font-semibold truncate ${
            isConfigured ? "text-foreground font-mono" : "text-muted-foreground italic font-normal"
          }`}
          title={displayName}
        >
          {displayName}
        </div>
      </div>

      {/* Mini Run Status indicator if available */}
      {runStatus && (
        <div className="shrink-0">
          {runStatus === "COMPLETED" && <CheckCircle2 className="size-3.5 text-emerald-500" />}
          {runStatus === "RUNNING" && <Loader2 className="size-3.5 text-sky-500 animate-spin" />}
          {runStatus === "FAILED" && <XCircle className="size-3.5 text-destructive" />}
        </div>
      )}

      {/* Source handle (right) */}
      <Handle
        type="source"
        position={Position.Right}
        id="source"
        className="!w-2.5 !h-2.5 !bg-primary !border-2 !border-background !-right-1.5 transition-transform hover:scale-125"
      />
    </div>
  )
}

export const SpiderNode = memo(SpiderNodeComponent)
