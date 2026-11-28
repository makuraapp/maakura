"use server"

import { revalidatePath } from "next/cache"
import { requireActionPermission } from "@/lib/action-auth"
import { Permissions } from "@/lib/rbac/permissions"
import { db } from "@/lib/prisma"
import * as queries from "../queries/workflow-queries"
import { runWorkflow } from "../lib/workflow-runner"
import type { WorkflowDefinition, WorkflowInput } from "../types"

function mapError(err: unknown): string {
  return err instanceof Error ? err.message : "Unknown error"
}

export async function listWorkflowsAction(projectId?: string) {
  try {
    const auth = await requireActionPermission(Permissions.WORKFLOW_VIEW)
    if (auth.error) return { success: false, error: auth.error }

    const workflows = await queries.listWorkflows(projectId)
    return { success: true, data: workflows }
  } catch (err) {
    return { success: false, error: mapError(err) }
  }
}

export async function getWorkflowAction(id: string) {
  try {
    const auth = await requireActionPermission(Permissions.WORKFLOW_VIEW)
    if (auth.error) return { success: false, error: auth.error }

    const workflow = await queries.getWorkflow(id)
    if (!workflow) return { success: false, error: "Workflow not found" }
    return { success: true, data: workflow }
  } catch (err) {
    return { success: false, error: mapError(err) }
  }
}

export async function createWorkflowAction(data: {
  projectId: string
  name: string
  description?: string
  definition?: WorkflowDefinition
  inputs?: WorkflowInput[]
}) {
  try {
    const auth = await requireActionPermission(Permissions.WORKFLOW_CREATE)
    if (auth.error) return { success: false, error: auth.error }

    if (!data.projectId || !data.projectId.trim()) {
      return { success: false, error: "Project ID is required" }
    }
    if (!data.name || !data.name.trim()) {
      return { success: false, error: "Workflow name is required" }
    }

    const workflow = await queries.createWorkflow({
      ...data,
      name: data.name.trim(),
      description: data.description?.trim() || undefined,
      createdBy: auth.ctx!.user.id,
    })

    revalidatePath("/workflows")
    return { success: true, data: workflow }
  } catch (err) {
    return { success: false, error: mapError(err) }
  }
}

export async function updateWorkflowAction(id: string, data: {
  name?: string
  description?: string
  enabled?: boolean
  definition?: WorkflowDefinition
  inputs?: WorkflowInput[]
}) {
  try {
    const auth = await requireActionPermission(Permissions.WORKFLOW_UPDATE)
    if (auth.error) return { success: false, error: auth.error }

    const workflow = await queries.updateWorkflow(id, data)
    if (!workflow) return { success: false, error: "Workflow not found" }

    revalidatePath("/workflows")
    revalidatePath(`/workflows/${id}`)
    return { success: true, data: workflow }
  } catch (err) {
    return { success: false, error: mapError(err) }
  }
}

export async function deleteWorkflowAction(id: string) {
  try {
    const auth = await requireActionPermission(Permissions.WORKFLOW_DELETE)
    if (auth.error) return { success: false, error: auth.error }

    await queries.deleteWorkflow(id)
    revalidatePath("/workflows")
    return { success: true }
  } catch (err) {
    return { success: false, error: mapError(err) }
  }
}

export async function listWorkflowRunsAction(workflowId: string) {
  try {
    const auth = await requireActionPermission(Permissions.WORKFLOW_VIEW)
    if (auth.error) return { success: false, error: auth.error }

    const runs = await queries.listWorkflowRuns(workflowId)
    return { success: true, data: runs }
  } catch (err) {
    return { success: false, error: mapError(err) }
  }
}

export async function getWorkflowRunAction(id: string) {
  try {
    const auth = await requireActionPermission(Permissions.WORKFLOW_VIEW)
    if (auth.error) return { success: false, error: auth.error }

    const run = await queries.getWorkflowRun(id)
    if (!run) return { success: false, error: "Workflow run not found" }

    const nodeRuns = await queries.listWorkflowNodeRuns(id)
    return { success: true, data: { ...run, nodeRuns } }
  } catch (err) {
    return { success: false, error: mapError(err) }
  }
}

export async function runWorkflowAction(workflowId: string, inputs?: Record<string, any>) {
  try {
    const auth = await requireActionPermission(Permissions.WORKFLOW_RUN)
    if (auth.error) return { success: false, error: auth.error }

    const res = await runWorkflow(workflowId, inputs)
    if (res.success) {
      try {
        revalidatePath(`/workflows/${workflowId}`)
      } catch {}
    }
    return res
  } catch (err) {
    return { success: false, error: mapError(err) }
  }
}

export async function listCrawlersForProjectAction(projectId?: string) {
  try {
    const auth = await requireActionPermission(Permissions.WORKFLOW_VIEW)
    if (auth.error) return { success: false, error: auth.error }

    let rows: Array<{ id: string; name: string; spider_name: string; project_id: string }>
    if (projectId && projectId !== "all") {
      rows = await db.query<{ id: string; name: string; spider_name: string; project_id: string }>(
        `SELECT id, name, spider_name, project_id FROM crawlers WHERE project_id = $1 ORDER BY name ASC`,
        [projectId]
      )
    } else {
      rows = await db.query<{ id: string; name: string; spider_name: string; project_id: string }>(
        `SELECT id, name, spider_name, project_id FROM crawlers ORDER BY name ASC`
      )
    }
    return {
      success: true,
      data: rows.map((r) => ({
        id: r.id,
        name: r.name,
        spiderName: r.spider_name,
        projectId: r.project_id,
      })),
    }
  } catch (err) {
    return { success: false, error: mapError(err) }
  }
}

export async function getWorkflowsForSpiderAction(data: {
  projectId: string
  spiderName: string
}) {
  try {
    const auth = await requireActionPermission(Permissions.WORKFLOW_VIEW)
    if (auth.error) return { success: false, error: auth.error, data: [] }

    const workflows = await queries.getWorkflowsForSpider(data.projectId, data.spiderName)
    return { success: true, data: workflows }
  } catch (err) {
    return { success: false, error: mapError(err), data: [] }
  }
}

