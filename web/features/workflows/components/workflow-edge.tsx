"use client"

import React, { useState } from "react"
import {
  BaseEdge,
  EdgeLabelRenderer,
  getSmoothStepPath,
  type EdgeProps,
} from "@xyflow/react"
import { X } from "lucide-react"

export interface WorkflowEdgeData extends Record<string, unknown> {
  label?: string
  hasDataPassing?: boolean
  onDelete?: () => void
  onSelect?: () => void
}

export function WorkflowEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  style = {},
  markerEnd,
  data,
  selected,
}: EdgeProps) {
  const edgeData = data as WorkflowEdgeData | undefined
  const [edgePath, labelX, labelY] = getSmoothStepPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
    borderRadius: 16,
  })

  const [isHovered, setIsHovered] = useState(false)
  const isHighlighted = selected || isHovered
  const hasLabel = Boolean(edgeData?.label)

  return (
    <>
      {/* Wider invisible hit area for easy hover / selection */}
      <path
        d={edgePath}
        fill="none"
        stroke="transparent"
        strokeWidth={28}
        className="cursor-pointer"
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
        onClick={(e) => {
          e.stopPropagation()
          edgeData?.onSelect?.()
        }}
      />

      {/* Visible Edge */}
      <BaseEdge
        id={id}
        path={edgePath}
        markerEnd={markerEnd}
        style={{
          ...style,
          stroke: isHighlighted
            ? "var(--primary)"
            : edgeData?.hasDataPassing
            ? "var(--primary)"
            : "var(--muted-foreground)",
          strokeWidth: isHighlighted ? 2.5 : 2,
          strokeDasharray: undefined,
          transition: "stroke 0.2s ease, stroke-width 0.2s ease",
        }}
      />

      {/* Center Action: X icon button or data passing badge with X */}
      <EdgeLabelRenderer>
        <div
          style={{
            position: "absolute",
            transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
            pointerEvents: "all",
          }}
          className="nodrag nopan"
          onMouseEnter={() => setIsHovered(true)}
          onMouseLeave={() => setIsHovered(false)}
        >
          {hasLabel ? (
            <div
              onClick={(e) => {
                e.stopPropagation()
                edgeData?.onSelect?.()
              }}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-mono shadow-xs transition-all select-none ${
                isHighlighted
                  ? "bg-card border-primary ring-2 ring-primary/25 text-foreground shadow-sm"
                  : "bg-card/95 backdrop-blur-xs border-primary/40 text-foreground"
              }`}
            >
              <span
                className="text-[11px] font-semibold tracking-tight cursor-pointer text-primary"
                title="Configured data passing (click to edit)"
              >
                {edgeData?.label}
              </span>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  edgeData?.onDelete?.()
                }}
                className="size-4 rounded-full flex items-center justify-center text-muted-foreground hover:text-destructive hover:bg-destructive/15 transition-colors cursor-pointer shrink-0 ml-0.5"
                title="Delete connection link"
                aria-label="Delete link"
              >
                <X className="size-3 stroke-[2.5]" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                edgeData?.onDelete?.()
              }}
              className={`size-6 rounded-full bg-card border shadow-xs flex items-center justify-center transition-all cursor-pointer ${
                isHighlighted
                  ? "border-primary/60 text-foreground scale-105 shadow-sm"
                  : "border-border text-muted-foreground hover:text-foreground"
              } hover:!border-destructive hover:!bg-destructive hover:!text-destructive-foreground hover:!scale-115 hover:shadow-md`}
              title="Delete connection link"
              aria-label="Delete link"
            >
              <X className="size-3.5 stroke-[2.5]" />
            </button>
          )}
        </div>
      </EdgeLabelRenderer>
    </>
  )
}
