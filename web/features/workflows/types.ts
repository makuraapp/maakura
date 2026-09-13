export type WorkflowNodeType = "SPIDER"

export type WorkflowStatus = "QUEUED" | "RUNNING" | "COMPLETED" | "FAILED" | "CANCELLED"
export type NodeRunStatus = "QUEUED" | "RUNNING" | "COMPLETED" | "FAILED" | "SKIPPED" | "CANCELLED" | "WAITING"

export interface FieldMappingEntry {
  sourceField: string // e.g. "url" or "id" or comma-separated "url, link"
  targetArg: string // argument name passed to spider, e.g. "start_urls"
  passAs?: "json" | "comma_separated" | "first"
}

export interface SpiderInputMapping {
  enabled: boolean
  sourceStepId?: string // default: previous step in chain
  mode: "field" | "items_json" | "run_id"
  sourceField?: string // e.g. "url" or "id" or "sku"
  targetArg?: string // argument name passed to spider, e.g. "start_urls" or "urls" or "items"
  passAs?: "json" | "comma_separated" | "first"
  fieldMappings?: FieldMappingEntry[]
}

export interface SpiderStepDef {
  id: string
  name: string
  projectId: string
  spiderId?: string
  spiderName?: string
  arguments?: Record<string, any>
  inputMapping?: SpiderInputMapping
}

// Backwards-compatible node definition for legacy stored rows
export interface WorkflowNodeDef {
  id: string
  type: string
  label: string
  config: Record<string, any>
  position?: { x: number; y: number }
}

export interface WorkflowEdgeDef {
  id: string
  source: string
  target: string
  sourceHandle?: string
}

export interface WorkflowInput {
  name: string
  type: "string" | "number" | "boolean"
  label: string
  default?: any
  required?: boolean
}

export interface WorkflowDefinition {
  steps?: SpiderStepDef[]
  // Kept for backward compatibility with existing DB definitions
  nodes?: WorkflowNodeDef[]
  edges?: WorkflowEdgeDef[]
}

export interface Workflow {
  id: string
  projectId: string
  projectName?: string
  name: string
  description: string
  enabled: boolean
  currentVersion: number
  definition: WorkflowDefinition
  inputs: WorkflowInput[]
  createdBy: string | null
  createdAt: string
  updatedAt: string
}

export interface WorkflowRun {
  id: string
  workflowId: string
  workflowVersion: number
  status: WorkflowStatus
  inputs: Record<string, any>
  error: string | null
  startedAt: string | null
  finishedAt: string | null
  createdAt: string
}

export interface WorkflowNodeRun {
  id: string
  workflowRunId: string
  nodeId: string
  nodeType: string
  status: NodeRunStatus
  crawlRunId: string | null
  inputData: any
  outputData: any
  outputRef: string | null
  error: string | null
  startedAt: string | null
  finishedAt: string | null
  createdAt: string
}

export interface CreateWorkflowInput {
  projectId: string
  name: string
  description?: string
  definition?: WorkflowDefinition
  inputs?: WorkflowInput[]
}

export interface UpdateWorkflowInput {
  name?: string
  description?: string
  enabled?: boolean
  definition?: WorkflowDefinition
  inputs?: WorkflowInput[]
}

export const NODE_TYPE_LABELS: Record<string, string> = {
  SPIDER: "Spider",
}

export const NODE_TYPE_COLORS: Record<string, string> = {
  SPIDER: "bg-blue-500/10 text-blue-600 border-blue-500/30",
}
