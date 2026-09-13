"use client"

import React, { useMemo, useCallback, useEffect, useState } from "react"
import {
  ReactFlow,
  Background,
  Controls,
  MarkerType,
  applyNodeChanges,
  useReactFlow,
  ReactFlowProvider,
  BackgroundVariant,
  type Node,
  type Edge,
  type OnNodesChange,
  type OnEdgesDelete,
  type OnConnect,
  type Connection,
} from "@xyflow/react"
import "@xyflow/react/dist/style.css"
import { SpiderNode, type SpiderNodeData } from "./nodes/spider-node"
import { WorkflowEdge, type WorkflowEdgeData } from "./workflow-edge"
import type { SpiderStepDef, SpiderInputMapping, WorkflowRun, WorkflowNodeRun } from "../types"
import { useTheme } from "@/components/theme-provider"

const nodeTypes = {
  spiderStep: SpiderNode,
}

const edgeTypes = {
  workflowEdge: WorkflowEdge,
}

function formatMappingSummary(mapping?: SpiderInputMapping): string {
  if (!mapping) return "data"
  if (mapping.mode === "items_json") {
    return `items → ${mapping.targetArg || "items"}`
  }
  if (mapping.mode === "run_id") {
    return `run_id → ${mapping.targetArg || "run_id"}`
  }
  const mappings =
    mapping.fieldMappings && mapping.fieldMappings.length > 0
      ? mapping.fieldMappings
      : [{ sourceField: mapping.sourceField || "url", targetArg: mapping.targetArg || "start_urls" }]

  const first = mappings[0]
  const base = `${first.sourceField || "item"} → ${first.targetArg || "arg"}`
  if (mappings.length > 1) {
    return `${base} (+${mappings.length - 1})`
  }
  return base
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
        const position = existingPos || { x: index * 260 + 80, y: 160 }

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

  // Handle node movement (dragging).
  // Filter out 'remove' changes so keyboard Delete/Backspace never deletes the node itself!
  const onNodesChange: OnNodesChange<Node<SpiderNodeData>> = useCallback((changes) => {
    const safeChanges = changes.filter((c) => c.type !== "remove")
    setNodes((nds) => applyNodeChanges(safeChanges, nds))
  }, [])

  // Delete a specific edge / link by target step ID
  const handleDeleteEdge = useCallback(
    (targetStepId: string) => {
      const targetIdx = steps.findIndex((s) => s.id === targetStepId)
      if (targetIdx === -1) return
      const updated: SpiderStepDef = {
        ...steps[targetIdx],
        inputMapping: undefined, // remove connection link completely
      }
      onUpdateStep(targetIdx, updated)
    },
    [steps, onUpdateStep]
  )

  // Handle keyboard edge deletion (Delete or Backspace on selected edge)
  const onEdgesDelete: OnEdgesDelete = useCallback(
    (deletedEdges: Edge[]) => {
      for (const edge of deletedEdges) {
        const targetId = edge.target
        const targetIdx = steps.findIndex((s) => s.id === targetId)
        if (targetIdx !== -1) {
          const updated: SpiderStepDef = {
            ...steps[targetIdx],
            inputMapping: undefined, // remove connection link completely
          }
          onUpdateStep(targetIdx, updated)
        }
      }
    },
    [steps, onUpdateStep]
  )

  // Generate edges for connected steps (data passing is optional)
  const edges: Edge<WorkflowEdgeData>[] = useMemo(() => {
    const edgeList: Edge<WorkflowEdgeData>[] = []

    for (let i = 0; i < steps.length; i++) {
      const step = steps[i]
      if (step.inputMapping === undefined) continue

      // Find source step (either explicitly specified by sourceStepId or defaulting to previous step)
      const sourceId =
        step.inputMapping.sourceStepId || (i > 0 ? steps[i - 1]?.id : null)
      if (!sourceId) continue

      const sourceExists = steps.some((s) => s.id === sourceId)
      if (!sourceExists) continue

      const hasDataPassing = Boolean(step.inputMapping.enabled)

      edgeList.push({
        id: `e-${sourceId}-${step.id}`,
        source: sourceId,
        sourceHandle: "source",
        target: step.id,
        targetHandle: "target",
        animated: hasDataPassing,
        type: "workflowEdge",
        style: {
          stroke: hasDataPassing ? "var(--primary)" : "var(--muted-foreground)",
          strokeWidth: 2,
        },
        markerEnd: {
          type: MarkerType.ArrowClosed,
          width: 16,
          height: 16,
          color: hasDataPassing
            ? "var(--primary)"
            : "var(--muted-foreground)",
        },
        data: {
          label: hasDataPassing ? formatMappingSummary(step.inputMapping) : "",
          hasDataPassing,
          onDelete: () => handleDeleteEdge(step.id),
          onSelect: () => onSelectStep(step.id),
        },
      })
    }

    return edgeList
  }, [steps, handleDeleteEdge, onSelectStep])

  // Handle connecting handles by dragging wire
  const onConnect: OnConnect = useCallback(
    (params: Connection) => {
      const sourceId = params.source
      const targetId = params.target
      if (!sourceId || !targetId || sourceId === targetId) return

      const sourceIdx = steps.findIndex((s) => s.id === sourceId)
      const targetIdx = steps.findIndex((s) => s.id === targetId)
      if (sourceIdx === -1 || targetIdx === -1) return

      // Connect forward
      if (targetIdx > sourceIdx) {
        const existingMappings =
          steps[targetIdx].inputMapping?.fieldMappings || []

        const updatedTarget: SpiderStepDef = {
          ...steps[targetIdx],
          inputMapping: {
            enabled: existingMappings.length > 0,
            sourceStepId: sourceId,
            mode: steps[targetIdx].inputMapping?.mode || "field",
            fieldMappings: existingMappings,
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

  const { resolvedTheme } = useTheme()

  return (
    <div className="w-full h-full relative bg-muted/5">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onEdgesDelete={onEdgesDelete}
        onConnect={onConnect}
        onPaneClick={() => onSelectStep(null)}
        fitView
        minZoom={0.2}
        maxZoom={1.5}
        colorMode={resolvedTheme === "dark" ? "dark" : "light"}
        deleteKeyCode={["Backspace", "Delete"]}
        defaultEdgeOptions={{
          type: "workflowEdge",
          animated: false,
        }}
        proOptions={{ hideAttribution: true }}
      >
        <Background variant={BackgroundVariant.Dots} gap={16} size={1} className="opacity-50" />
        <Controls position="bottom-left" showInteractive={false} />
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
