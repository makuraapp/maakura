import { db } from "../../../lib/prisma"
import { normalizeWorkflowSteps } from "../lib/workflow-graph"
import type { Workflow, WorkflowRun, WorkflowNodeRun, WorkflowDefinition, WorkflowInput } from "../types"

interface WorkflowRow {
  id: string
  project_id: string
  project_name?: string | null
  name: string
  description: string | null
  enabled: boolean
  current_version: number
  definition: any
  inputs: any
  created_by: string | null
  created_at: string
  updated_at: string
}

function rowToWorkflow(row: WorkflowRow): Workflow {
  return {
    id: row.id,
    projectId: row.project_id,
    projectName: row.project_name || undefined,
    name: row.name,
    description: row.description || "",
    enabled: row.enabled,
    currentVersion: row.current_version,
    definition: row.definition as WorkflowDefinition,
    inputs: (row.inputs || []) as WorkflowInput[],
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export async function listWorkflows(projectId?: string): Promise<Workflow[]> {
  if (projectId && projectId !== "all") {
    const rows = await db.query<WorkflowRow>(
      `SELECT w.*, p.name AS project_name
       FROM workflows w
       LEFT JOIN projects p ON p.id = w.project_id
       WHERE w.project_id = $1
       ORDER BY w.updated_at DESC`,
      [projectId]
    )
    return rows.map(rowToWorkflow)
  }

  const rows = await db.query<WorkflowRow>(
    `SELECT w.*, p.name AS project_name
     FROM workflows w
     LEFT JOIN projects p ON p.id = w.project_id
     ORDER BY w.updated_at DESC`
  )
  return rows.map(rowToWorkflow)
}

export async function getWorkflow(id: string): Promise<Workflow | null> {
  const rows = await db.query<WorkflowRow>(
    `SELECT w.*, p.name AS project_name
     FROM workflows w
     LEFT JOIN projects p ON p.id = w.project_id
     WHERE w.id = $1`,
    [id]
  )
  return rows[0] ? rowToWorkflow(rows[0]) : null
}

export async function createWorkflow(data: {
  projectId: string
  name: string
  description?: string
  definition?: WorkflowDefinition
  inputs?: WorkflowInput[]
  createdBy?: string
}): Promise<Workflow> {
  const id = crypto.randomUUID()
  const rows = await db.query<WorkflowRow>(
    `INSERT INTO workflows (id, project_id, name, description, definition, inputs, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING *`,
    [
      id,
      data.projectId,
      data.name,
      data.description || null,
      JSON.stringify(data.definition || { nodes: [], edges: [] }),
      JSON.stringify(data.inputs || []),
      data.createdBy || null,
    ]
  )
  const wf = rowToWorkflow(rows[0])
  try {
    const proj = await db.query<{ name: string }>(`SELECT name FROM projects WHERE id = $1`, [data.projectId])
    if (proj[0]) wf.projectName = proj[0].name
  } catch { /* ignore */ }
  return wf
}

export async function updateWorkflow(id: string, data: {
  name?: string
  description?: string
  enabled?: boolean
  definition?: WorkflowDefinition
  inputs?: WorkflowInput[]
}): Promise<Workflow | null> {
  const sets: string[] = []
  const values: any[] = []
  let idx = 1

  if (data.name !== undefined) { sets.push(`name = $${idx++}`); values.push(data.name) }
  if (data.description !== undefined) { sets.push(`description = $${idx++}`); values.push(data.description) }
  if (data.enabled !== undefined) { sets.push(`enabled = $${idx++}`); values.push(data.enabled) }
  if (data.definition !== undefined) { sets.push(`definition = $${idx++}`); values.push(JSON.stringify(data.definition)); sets.push(`current_version = current_version + 1`) }
  if (data.inputs !== undefined) { sets.push(`inputs = $${idx++}`); values.push(JSON.stringify(data.inputs)) }

  sets.push(`updated_at = NOW()`)
  values.push(id)

  const rows = await db.query<WorkflowRow>(
    `UPDATE workflows SET ${sets.join(", ")} WHERE id = $${idx} RETURNING *`,
    values
  )
  if (!rows[0]) return null
  const wf = rowToWorkflow(rows[0])
  try {
    const proj = await db.query<{ name: string }>(`SELECT name FROM projects WHERE id = $1`, [rows[0].project_id])
    if (proj[0]) wf.projectName = proj[0].name
  } catch { /* ignore */ }
  return wf
}

export async function deleteWorkflow(id: string): Promise<boolean> {
  const rows = await db.query(`DELETE FROM workflows WHERE id = $1`, [id])
  return rows.length > 0
}

// Workflow Runs
interface WorkflowRunRow {
  id: string
  workflow_id: string
  workflow_version: number
  status: string
  inputs: any
  error: string | null
  started_at: string | null
  finished_at: string | null
  created_at: string
}

function rowToWorkflowRun(row: WorkflowRunRow): WorkflowRun {
  return {
    id: row.id,
    workflowId: row.workflow_id,
    workflowVersion: row.workflow_version,
    status: row.status as WorkflowRun["status"],
    inputs: row.inputs || {},
    error: row.error,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    createdAt: row.created_at,
  }
}

export async function listWorkflowRuns(workflowId: string, limit = 50): Promise<WorkflowRun[]> {
  const rows = await db.query<WorkflowRunRow>(
    `SELECT * FROM workflow_runs WHERE workflow_id = $1 ORDER BY created_at DESC LIMIT $2`,
    [workflowId, limit]
  )
  return rows.map(rowToWorkflowRun)
}

export async function getWorkflowRun(id: string): Promise<WorkflowRun | null> {
  const rows = await db.query<WorkflowRunRow>(
    `SELECT * FROM workflow_runs WHERE id = $1`,
    [id]
  )
  return rows[0] ? rowToWorkflowRun(rows[0]) : null
}

export async function createWorkflowRun(data: {
  workflowId: string
  workflowVersion: number
  inputs?: Record<string, any>
}): Promise<WorkflowRun> {
  const id = crypto.randomUUID()
  const rows = await db.query<WorkflowRunRow>(
    `INSERT INTO workflow_runs (id, workflow_id, workflow_version, inputs, status)
     VALUES ($1, $2, $3, $4, 'QUEUED')
     RETURNING *`,
    [id, data.workflowId, data.workflowVersion, JSON.stringify(data.inputs || {})]
  )
  return rowToWorkflowRun(rows[0])
}

export async function updateWorkflowRunStatus(id: string, status: string, error?: string): Promise<void> {
  if (error) {
    await db.query(
      `UPDATE workflow_runs SET status = $1, error = $2, finished_at = NOW() WHERE id = $3`,
      [status, error, id]
    )
  } else if (status === "RUNNING") {
    await db.query(
      `UPDATE workflow_runs SET status = $1, started_at = NOW() WHERE id = $2`,
      [status, id]
    )
  } else {
    await db.query(
      `UPDATE workflow_runs SET status = $1, finished_at = NOW() WHERE id = $2`,
      [status, id]
    )
  }
}

// Workflow Node Runs
interface WorkflowNodeRunRow {
  id: string
  workflow_run_id: string
  node_id: string
  node_type: string
  status: string
  crawl_run_id: string | null
  input_data: any
  output_data: any
  output_ref: string | null
  error: string | null
  started_at: string | null
  finished_at: string | null
  created_at: string
}

function rowToNodeRun(row: WorkflowNodeRunRow): WorkflowNodeRun {
  return {
    id: row.id,
    workflowRunId: row.workflow_run_id,
    nodeId: row.node_id,
    nodeType: row.node_type as WorkflowNodeRun["nodeType"],
    status: row.status as WorkflowNodeRun["status"],
    crawlRunId: row.crawl_run_id,
    inputData: row.input_data,
    outputData: row.output_data,
    outputRef: row.output_ref,
    error: row.error,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    createdAt: row.created_at,
  }
}

export async function listWorkflowNodeRuns(workflowRunId: string): Promise<WorkflowNodeRun[]> {
  const rows = await db.query<WorkflowNodeRunRow>(
    `SELECT * FROM workflow_node_runs WHERE workflow_run_id = $1 ORDER BY created_at`,
    [workflowRunId]
  )
  return rows.map(rowToNodeRun)
}

export async function createWorkflowNodeRun(data: {
  workflowRunId: string
  nodeId: string
  nodeType: string
  inputData?: any
}): Promise<WorkflowNodeRun> {
  const id = crypto.randomUUID()
  const rows = await db.query<WorkflowNodeRunRow>(
    `INSERT INTO workflow_node_runs (id, workflow_run_id, node_id, node_type, input_data, status)
     VALUES ($1, $2, $3, $4, $5, 'QUEUED')
     RETURNING *`,
    [id, data.workflowRunId, data.nodeId, data.nodeType, JSON.stringify(data.inputData || null)]
  )
  return rowToNodeRun(rows[0])
}

export async function updateWorkflowNodeRunStatus(
  id: string,
  status: string,
  data?: { error?: string; outputData?: any; outputRef?: string; crawlRunId?: string }
): Promise<void> {
  const crawlRunId = data?.crawlRunId || null
  const outputDataJson = data?.outputData ? JSON.stringify(data.outputData) : null
  const outputRef = data?.outputRef || null
  const errorMsg = data?.error || null

  if (status === "RUNNING") {
    await db.query(
      `UPDATE workflow_node_runs 
       SET status = $1, 
           crawl_run_id = COALESCE($2, crawl_run_id), 
           output_data = COALESCE($3, output_data), 
           output_ref = COALESCE($4, output_ref),
           started_at = COALESCE(started_at, NOW()) 
       WHERE id = $5`,
      [status, crawlRunId, outputDataJson, outputRef, id]
    )
  } else if (status === "COMPLETED") {
    await db.query(
      `UPDATE workflow_node_runs 
       SET status = $1, 
           output_data = COALESCE($2, output_data), 
           output_ref = COALESCE($3, output_ref), 
           crawl_run_id = COALESCE($4, crawl_run_id), 
           finished_at = NOW() 
       WHERE id = $5`,
      [status, outputDataJson, outputRef, crawlRunId, id]
    )
  } else if (status === "FAILED") {
    await db.query(
      `UPDATE workflow_node_runs 
       SET status = $1, 
           error = $2, 
           crawl_run_id = COALESCE($3, crawl_run_id),
           output_data = COALESCE($4, output_data),
           finished_at = NOW() 
       WHERE id = $5`,
      [status, errorMsg, crawlRunId, outputDataJson, id]
    )
  } else {
    await db.query(
      `UPDATE workflow_node_runs 
       SET status = $1, 
           error = COALESCE($2, error),
           finished_at = NOW() 
       WHERE id = $3`,
      [status, errorMsg, id]
    )
  }
}

export async function getWorkflowsForSpider(
  projectId: string,
  spiderName: string
): Promise<
  Array<{
    id: string
    name: string
    enabled: boolean
    isStartStep: boolean
    stepIndex: number
    totalSteps: number
  }>
> {
  const workflows = await listWorkflows(projectId)
  const matches: Array<{
    id: string
    name: string
    enabled: boolean
    isStartStep: boolean
    stepIndex: number
    totalSteps: number
  }> = []

  const searchTarget = spiderName.trim().toLowerCase()

  for (const wf of workflows) {
    if (!wf.enabled) continue
    const steps = normalizeWorkflowSteps(wf.definition)
    if (steps.length === 0) continue

    const idx = steps.findIndex((s) => {
      const sName = (s.spiderName || s.name || "").trim().toLowerCase()
      return sName === searchTarget
    })

    if (idx !== -1) {
      matches.push({
        id: wf.id,
        name: wf.name,
        enabled: wf.enabled,
        isStartStep: idx === 0,
        stepIndex: idx,
        totalSteps: steps.length,
      })
    }
  }

  // Sort so start-step workflows appear first
  matches.sort((a, b) => {
    if (a.isStartStep && !b.isStartStep) return -1
    if (!a.isStartStep && b.isStartStep) return 1
    return 0
  })

  return matches
}
