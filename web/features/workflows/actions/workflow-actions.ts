"use server"

import { revalidatePath } from "next/cache"
import { requireActionPermission } from "@/lib/action-auth"
import { Permissions } from "@/lib/rbac/permissions"
import { db } from "@/lib/prisma"
import * as queries from "../queries/workflow-queries"
import type { WorkflowDefinition, WorkflowInput, SpiderStepDef } from "../types"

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

function getStepsFromDefinition(definition: any): SpiderStepDef[] {
  if (Array.isArray(definition?.steps) && definition.steps.length > 0) {
    return definition.steps
  }
  if (Array.isArray(definition?.nodes)) {
    return definition.nodes
      .filter((n: any) => n.type === "SPIDER" || !n.type)
      .map((n: any) => ({
        id: n.id,
        name: n.label || n.config?.spiderName || n.id,
        projectId: n.config?.projectId || "",
        spiderId: n.config?.spiderId || "",
        spiderName: n.config?.spiderName || "",
        arguments: n.config?.arguments || {},
        inputMapping: n.config?.inputMapping,
      }))
  }
  return []
}

export async function runWorkflowAction(workflowId: string, inputs?: Record<string, any>) {
  try {
    const auth = await requireActionPermission(Permissions.WORKFLOW_RUN)
    if (auth.error) return { success: false, error: auth.error }

    const workflow = await queries.getWorkflow(workflowId)
    if (!workflow) return { success: false, error: "Workflow not found" }
    if (!workflow.enabled) return { success: false, error: "Workflow is disabled" }

    const steps = getStepsFromDefinition(workflow.definition)
    if (steps.length === 0) {
      return { success: false, error: "Workflow has no spider steps to run" }
    }

    const run = await queries.createWorkflowRun({
      workflowId,
      workflowVersion: workflow.currentVersion,
      inputs,
    })

    // Create node runs for each spider step
    for (const step of steps) {
      await queries.createWorkflowNodeRun({
        workflowRunId: run.id,
        nodeId: step.id,
        nodeType: "SPIDER",
      })
    }

    // Start execution asynchronously
    executeWorkflow(run.id, workflow).catch(err => {
      console.error(`[Workflow] Execution failed for run ${run.id}:`, err)
    })

    revalidatePath(`/workflows/${workflowId}`)
    return { success: true, data: run }
  } catch (err) {
    return { success: false, error: mapError(err) }
  }
}

async function executeWorkflow(runId: string, workflow: NonNullable<Awaited<ReturnType<typeof queries.getWorkflow>>>) {
  await queries.updateWorkflowRunStatus(runId, "RUNNING")

  const steps = getStepsFromDefinition(workflow.definition)
  if (steps.length === 0) {
    await queries.updateWorkflowRunStatus(runId, "FAILED", "Workflow has no spider steps configured")
    return
  }

  let prevStepOutput: {
    crawlRunId?: string
    spiderName?: string
    items: any[]
  } | null = null
  const stepOutputsMap = new Map<string, {
    crawlRunId?: string
    spiderName?: string
    items: any[]
  }>()

  try {
    for (let i = 0; i < steps.length; i++) {
      const step = steps[i]
      const nodeRuns = await queries.listWorkflowNodeRuns(runId)
      const nodeRun = nodeRuns.find(nr => nr.nodeId === step.id)
      const nodeRunId = nodeRun?.id

      if (nodeRunId) {
        await queries.updateWorkflowNodeRunStatus(nodeRunId, "RUNNING")
      }

      try {
        let spiderName = step.spiderName
        let projId = step.projectId || workflow.projectId

        // If spiderName is missing but spiderId is present, query DB
        if (!spiderName && step.spiderId) {
          const crawlers = await db.query<{ id: string; spider_name: string; project_id: string }>(
            `SELECT id, spider_name, project_id FROM crawlers WHERE id = $1`,
            [step.spiderId]
          )
          if (crawlers.length > 0) {
            spiderName = crawlers[0].spider_name
            if (!projId) projId = crawlers[0].project_id
          }
        }

        if (!spiderName) {
          const errMsg = `Spider step "${step.name || step.id}" is not configured with a target spider`
          if (nodeRunId) await queries.updateWorkflowNodeRunStatus(nodeRunId, "FAILED", { error: errMsg })
          await queries.updateWorkflowRunStatus(runId, "FAILED", errMsg)
          return
        }

        // Look up active deployment for project
        let deploymentId: string | null = null
        const depRows = await db.query<{ id: string }>(
          `SELECT d.id
           FROM deployments d
           LEFT JOIN crawlers c ON c.id = d.crawler_id
           WHERE d.project_id = $1::uuid
             AND d.status = 'READY'
             AND (c.spider_name = $2 OR d.crawler_id IS NULL)
           ORDER BY d.created_at DESC
           LIMIT 1`,
          [projId, spiderName]
        )
        if (depRows.length > 0) {
          deploymentId = depRows[0].id
        } else {
          const anyDep = await db.query<{ id: string }>(
            `SELECT id FROM deployments WHERE project_id = $1::uuid AND status IN ('READY', 'SUCCEEDED') ORDER BY created_at DESC LIMIT 1`,
            [projId]
          )
          if (anyDep.length > 0) deploymentId = anyDep[0].id
        }

        // Look up project provider
        const projRows = await db.query<{ id: string; provider: string; zyte_project_id?: string }>(
          `SELECT id, provider, zyte_project_id FROM projects WHERE id = $1`,
          [projId]
        )
        const provider = projRows[0]?.provider || "docker"

        // Validate deployment requirement for docker
        if (provider === "docker" && !deploymentId) {
          const anyDep = await db.query<{ status: string }>(
            `SELECT status FROM deployments WHERE project_id = $1::uuid ORDER BY created_at DESC LIMIT 1`,
            [projId]
          )
          let errMsg = `No READY deployment found for spider "${spiderName}". Please build or deploy your project first.`
          if (anyDep.length > 0 && ["BUILDING", "QUEUED", "CLONING"].includes(anyDep[0].status)) {
            errMsg = `Deployment for spider "${spiderName}" is currently ${anyDep[0].status.toLowerCase()}. Please wait for the build to finish.`
          }
          if (nodeRunId) {
            await queries.updateWorkflowNodeRunStatus(nodeRunId, "FAILED", { error: errMsg })
          }
          await queries.updateWorkflowRunStatus(runId, "FAILED", errMsg)
          return
        }

        // Validate that the deployment Docker image actually exists locally or in registry
        if (provider === "docker" && deploymentId) {
          const depCheck = await db.query<{ image: string; image_digest: string | null; git_commit: string | null; version: string | null }>(
            `SELECT image, image_digest, git_commit, version FROM deployments WHERE id = $1::uuid LIMIT 1`,
            [deploymentId]
          )
          if (depCheck.length > 0) {
            const { DockerImageService } = await import("@/lib/services/docker-image-service")
            const imageStatus = await DockerImageService.checkImage(depCheck[0].image, depCheck[0].image_digest)
            if (imageStatus.exists === false) {
              const errMsg = `Step ${i + 1} (${spiderName}): Docker image "${depCheck[0].image}" was not found in local Docker or connected registry. Please build or deploy this spider before running the workflow.`
              if (nodeRunId) {
                await queries.updateWorkflowNodeRunStatus(nodeRunId, "FAILED", { error: errMsg })
              }
              await queries.updateWorkflowRunStatus(runId, "FAILED", errMsg)
              return
            }
          }
        }

        // Lookup default spider arguments configured on the spider
        let defaultSpiderArgs: Record<string, any> = {}
        try {
          const crawlerRows = await db.query<{ spider_args?: Record<string, any> }>(
            `SELECT spider_args FROM crawlers WHERE project_id = $1 AND spider_name = $2 LIMIT 1`,
            [projId, spiderName]
          )
          if (crawlerRows.length > 0 && crawlerRows[0].spider_args) {
            defaultSpiderArgs = crawlerRows[0].spider_args
          }
        } catch {}

        // Build spider arguments starting with spider defaults
        const spiderArgs: Record<string, any> = { ...defaultSpiderArgs, ...(step.arguments || {}) }

        // Resolve input data from connected/previous step if configured
        const mapping = step.inputMapping
        if (mapping?.enabled) {
          const sourceOutput = (mapping.sourceStepId ? stepOutputsMap.get(mapping.sourceStepId) : null) || prevStepOutput
          if (sourceOutput && sourceOutput.crawlRunId) {
            let prevItems = sourceOutput.items
            if (!prevItems || prevItems.length === 0) {
              try {
                const rows = await db.query<{ item: any }>(
                  `SELECT item FROM crawl_items WHERE run_id = $1 ORDER BY id ASC LIMIT 500`,
                  [sourceOutput.crawlRunId]
                )
                prevItems = rows.map((r: { item: any }) => r.item)
                sourceOutput.items = prevItems
              } catch {
                prevItems = []
              }
            }

            if (prevItems && prevItems.length > 0) {
              const entries = (mapping.fieldMappings && mapping.fieldMappings.length > 0)
                ? mapping.fieldMappings
                : (mapping.sourceField || mapping.targetArg)
                  ? [{ sourceField: mapping.sourceField || "", targetArg: mapping.targetArg || "", passAs: mapping.passAs }]
                  : []

              for (const entry of entries) {
                if (!entry.targetArg) continue
                const candidateFields = (entry.sourceField || "")
                  .split(",")
                  .map((s) => s.trim())
                  .filter(Boolean)

                const values = prevItems
                  .map((it: any) => {
                    if (candidateFields.length === 0) return it
                    for (const field of candidateFields) {
                      const val = it?.[field]
                      if (val !== undefined && val !== null && val !== "") {
                        return val
                      }
                    }
                    return undefined
                  })
                  .filter((v: any) => v !== undefined && v !== null && v !== "")

                if (values.length > 0) {
                  const passAs = entry.passAs || mapping.passAs || "json"
                  if (passAs === "first") {
                    spiderArgs[entry.targetArg] = values.length > 0 ? String(values[0]) : ""
                  } else if (passAs === "comma_separated") {
                    spiderArgs[entry.targetArg] = values.join(",")
                  } else {
                    spiderArgs[entry.targetArg] = JSON.stringify(values)
                  }
                }
              }
            }
          }
        }

        const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
        const safeDeploymentId = (deploymentId && uuidRegex.test(deploymentId)) ? deploymentId : null

        const crawlRunId = crypto.randomUUID()
        await db.query(
          `INSERT INTO crawl_runs (
            id,
            project_id,
            deployment_id,
            trigger_type,
            provider,
            spider_name,
            status,
            retry_count,
            max_retries,
            resource_limits,
            spider_args,
            item_count,
            created_at,
            updated_at
          ) VALUES (
            $1::uuid,
            $2::uuid,
            $3::uuid,
            'WORKFLOW',
            $4,
            $5,
            'QUEUED',
            0,
            3,
            '{}'::jsonb,
            $6::jsonb,
            0,
            NOW(),
            NOW()
          )`,
          [crawlRunId, projId, safeDeploymentId, provider, spiderName, JSON.stringify(spiderArgs)]
        )

        // Immediately update nodeRun with crawlRunId and RUNNING status
        if (nodeRunId) {
          await queries.updateWorkflowNodeRunStatus(nodeRunId, "RUNNING", {
            crawlRunId,
            outputData: {
              crawlRunId,
              spiderName,
              argsPassed: spiderArgs,
              fromPrevStep: Boolean(mapping?.enabled),
              startedAt: new Date().toISOString(),
            },
            outputRef: `run://${crawlRunId}/output`,
          })
        }

        // Wait strictly sequentially for this spider step to complete
        const pollIntervalMs = 2000
        const maxQueuedWaitMs = 120000 // 2 minutes max waiting for worker to claim
        const maxTotalRunWaitMs = 60 * 60 * 1000 // 60 minutes max total crawl duration
        const stepStartTime = Date.now()

        let finalRunStatus = "QUEUED"
        let finalError: string | null = null

        while (Date.now() - stepStartTime < maxTotalRunWaitMs) {
          await new Promise((r) => setTimeout(r, pollIntervalMs))

          // Check if workflow was cancelled by user
          const wfCheck = await queries.getWorkflowRun(runId)
          if (wfCheck?.status === "CANCELLED") {
            try {
              await db.query(`UPDATE crawl_runs SET status = 'CANCELLED' WHERE id = $1`, [crawlRunId])
            } catch {}
            return
          }

          const rows = await db.query<{ status: string; error: string | null; item_count: number }>(
            `SELECT status, error, item_count FROM crawl_runs WHERE id = $1`,
            [crawlRunId]
          )

          if (rows.length === 0) {
            throw new Error(`Crawl run ${crawlRunId} was unexpectedly removed`)
          }

          finalRunStatus = rows[0].status
          finalError = rows[0].error

          // Terminal states: finished or failed
          if (["SUCCEEDED", "COMPLETED", "FAILED", "CANCELLED", "TIMEOUT", "LOST"].includes(finalRunStatus)) {
            break
          }

          // If still queued and no worker claims it within 2 minutes
          if (finalRunStatus === "QUEUED" && Date.now() - stepStartTime > maxQueuedWaitMs) {
            throw new Error(
              `Step ${i + 1} (${spiderName}) remained QUEUED for 2 minutes. Please ensure the spider background worker is running.`
            )
          }
        }

        const isSuccess = finalRunStatus === "SUCCEEDED" || finalRunStatus === "COMPLETED"

        if (!isSuccess) {
          const stepErrMsg = finalError || `Crawl run ended with status ${finalRunStatus}`
          if (nodeRunId) {
            await queries.updateWorkflowNodeRunStatus(nodeRunId, "FAILED", {
              crawlRunId,
              outputData: {
                crawlRunId,
                spiderName,
                error: stepErrMsg,
                failedAt: new Date().toISOString(),
              },
              error: stepErrMsg,
            })
          }

          // Mark all subsequent remaining steps as SKIPPED
          for (let j = i + 1; j < steps.length; j++) {
            const remainingStep = steps[j]
            const remainingNodeRun = nodeRuns.find((nr) => nr.nodeId === remainingStep.id)
            if (remainingNodeRun) {
              await queries.updateWorkflowNodeRunStatus(remainingNodeRun.id, "SKIPPED", {
                error: `Skipped because Step ${i + 1} (${spiderName}) failed`,
              })
            }
          }

          await queries.updateWorkflowRunStatus(
            runId,
            "FAILED",
            `Step ${i + 1} (${spiderName}) failed: ${stepErrMsg}`
          )
          return
        }

        // Fetch scraped items from crawl_items for next step
        let scrapedItems: any[] = []
        try {
          const itemRows = await db.query<{ item: any }>(
            `SELECT item FROM crawl_items WHERE run_id = $1 ORDER BY id ASC LIMIT 1000`,
            [crawlRunId]
          )
          scrapedItems = itemRows.map((r) => r.item)
        } catch {
          scrapedItems = []
        }

        if (nodeRunId) {
          await queries.updateWorkflowNodeRunStatus(nodeRunId, "COMPLETED", {
            crawlRunId,
            outputData: {
              crawlRunId,
              spiderName,
              argsPassed: spiderArgs,
              itemsCount: scrapedItems.length,
              fromPrevStep: Boolean(mapping?.enabled),
              completedAt: new Date().toISOString(),
            },
            outputRef: `run://${crawlRunId}/output`,
          })
        }

        // Set output context for next step in chain
        prevStepOutput = {
          crawlRunId,
          spiderName,
          items: scrapedItems,
        }
        stepOutputsMap.set(step.id, prevStepOutput)
      } catch (err) {
        const errorMsg = err instanceof Error ? err.message : "Step execution failed"
        if (nodeRunId) {
          await queries.updateWorkflowNodeRunStatus(nodeRunId, "FAILED", { error: errorMsg })
        }
        await queries.updateWorkflowRunStatus(runId, "FAILED", `Step ${i + 1} (${step.name || step.id}) failed: ${errorMsg}`)
        return
      }
    }

    await queries.updateWorkflowRunStatus(runId, "COMPLETED")
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : "Unknown error"
    await queries.updateWorkflowRunStatus(runId, "FAILED", errorMsg)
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

