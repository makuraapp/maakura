"use client"

import React, { useMemo, useCallback, useEffect, useState } from "react"
import {
  ReactFlow,
  Background,
  Controls,
  MarkerType,
  applyNodeChanges,
  applyEdgeChanges,
  useReactFlow,
  ReactFlowProvider,
  BackgroundVariant,
  type Node,
  type Edge,
  type OnNodesChange,
  type OnEdgesChange,
  type OnConnect,
  type Connection,
} from "@xyflow/react"
import "@xyflow/react/dist/style.css"
import { SpiderNode, type SpiderNodeData } from "./nodes/spider-node"
import type { SpiderStepDef, WorkflowRun, WorkflowNodeRun } from "../types"

const nodeTypes = {
  spiderStep: SpiderNode,
}

interface WorkflowCanvasProps {
  steps: SpiderStepDef[]
  selectedStepId: string | null
  runDetails?: (WorkflowRun & { nodeRuns: WorkflowNodeRun[] }) | null
  onSelectStep: (stepId: string | null) => void
  onUpdateStep: (index: number, updated: SpiderStepDef) => void
}

function InnerWorkflowCanvas({
  steps,
  selectedStepId,
  runDetails,
  onSelectStep,
  onUpdateStep,
}: WorkflowCanvasProps) {
  const { fitView } = useReactFlow()

  // Run status map
  const runStatusMap = useMemo(() => {
    const map = new Map<string, { status: any; crawlRunId: string | null }>()
    if (runDetails?.nodeRuns) {
      for (const nr of runDetails.nodeRuns) {
        map.set(nr.nodeId, {
          status: nr.status,
          crawlRunId: nr.crawlRunId || (nr.outputData as any)?.crawlRunId || null,
        })
      }
    }
    return map
  }, [runDetails])

  // Nodes state for smooth interactive dragging
  const [nodes, setNodes] = useState<Node<SpiderNodeData>[]>([])

  // Keep nodes in sync with steps and selection while preserving dragged positions
  useEffect(() => {
    setNodes((prevNodes) => {
      const posMap = new Map(prevNodes.map((n) => [n.id, n.position]))

      return steps.map((step, index) => {
        const existingPos = posMap.get(step.id)
        // Default sequential placement if node doesn't have a position yet
        const position = existingPos || { x: index * 240 + 80, y: 160 }

        return {
          id: step.id,
          type: "spiderStep",
          position,
          data: {
            step,
            index,
            isSelected: selectedStepId === step.id,
            runStatus: runStatusMap.get(step.id)?.status || null,
            onSelect: () => onSelectStep(step.id),
          },
        }
      })
    })
  }, [steps, selectedStepId, runStatusMap, onSelectStep])

  // Handle node movement (dragging)
  const onNodesChange: OnNodesChange<Node<SpiderNodeData>> = useCallback((changes) => {
    setNodes((nds) => applyNodeChanges(changes, nds))
  }, [])

  // Generate edges connecting sequential steps
  const edges: Edge[] = useMemo(() => {
    const edgeList: Edge[] = []
    for (let i = 1; i < steps.length; i++) {
      const prev = steps[i - 1]
      const curr = steps[i]
      const hasDataPassing = curr.inputMapping?.enabled

      edgeList.push({
        id: `e-${prev.id}-${curr.id}`,
        source: prev.id,
        sourceHandle: "source",
        target: curr.id,
        targetHandle: "target",
        animated: true,
        type: "smoothstep",
        style: {
          stroke: hasDataPassing ? "var(--primary)" : "var(--border)",
          strokeWidth: 2,
        },
        markerEnd: {
          type: MarkerType.ArrowClosed,
          width: 14,
          height: 14,
          color: hasDataPassing ? "var(--primary)" : "var(--muted-foreground)",
        },
        label: hasDataPassing
          ? `${curr.inputMapping?.sourceField || "item"} → ${curr.inputMapping?.targetArg || "arg"}`
          : undefined,
        labelBgPadding: [6, 3],
        labelBgBorderRadius: 4,
        labelStyle: {
          fontSize: 10,
          fontWeight: 600,
          fill: "var(--foreground)",
          fontFamily: "monospace",
        },
        labelBgStyle: {
          fill: "var(--card)",
          stroke: "var(--border)",
          strokeWidth: 1,
        },
      })
    }
    return edgeList
  }, [steps])

  // Handle connecting handles
  const onConnect: OnConnect = useCallback(
    (params: Connection) => {
      const sourceId = params.source
      const targetId = params.target
      if (!sourceId || !targetId || sourceId === targetId) return

      const sourceIdx = steps.findIndex((s) => s.id === sourceId)
      const targetIdx = steps.findIndex((s) => s.id === targetId)
      if (sourceIdx === -1 || targetIdx === -1) return

      // If connecting forward, enable data passing
      if (targetIdx > sourceIdx) {
        const updatedTarget: SpiderStepDef = {
          ...steps[targetIdx],
          inputMapping: {
            enabled: true,
            mode: "field",
            sourceField: "url",
            targetArg: "start_urls",
            passAs: "json",
          },
        }
        onUpdateStep(targetIdx, updatedTarget)
        onSelectStep(targetId)
      }
    },
    [steps, onUpdateStep, onSelectStep]
  )

  // Fit view once initially
  useEffect(() => {
    const timer = setTimeout(() => {
      fitView({ padding: 0.25, duration: 250 })
    }, 150)
    return () => clearTimeout(timer)
  }, [fitView])

  return (
    <div className="w-full h-full relative bg-muted/5">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onConnect={onConnect}
        onPaneClick={() => onSelectStep(null)}
        fitView
        minZoom={0.2}
        maxZoom={1.5}
        defaultEdgeOptions={{
          type: "smoothstep",
          animated: true,
        }}
        proOptions={{ hideAttribution: true }}
      >
        <Background variant={BackgroundVariant.Dots} gap={16} size={1} className="opacity-50" />
        <Controls position="bottom-left" showInteractive={false} className="bg-card border-border shadow-xs" />
      </ReactFlow>
    </div>
  )
}

export function WorkflowCanvas(props: WorkflowCanvasProps) {
  return (
    <ReactFlowProvider>
      <InnerWorkflowCanvas {...props} />
    </ReactFlowProvider>
  )
}
