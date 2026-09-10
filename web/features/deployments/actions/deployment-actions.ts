"use server"

import { revalidatePath } from "next/cache"
import { requireActionPermission } from "@/lib/action-auth"
import { Permissions } from "@/lib/rbac"
import { DeploymentService } from "@/lib/services/deployment-service"
import { createDeploymentSchema } from "../schemas/deployment-schema"

export async function createDeploymentAction(data: {
  projectId: string
  image: string
  imageDigest?: string
  gitCommit?: string
  gitBranch?: string
}) {
  try {
    const { error } = await requireActionPermission(Permissions.DEPLOYMENT_CREATE, data.projectId)
    if (error) return { success: false, error }

    const validated = createDeploymentSchema.parse(data)
    const result = await DeploymentService.create(validated)

    try {
      revalidatePath(`/projects/${validated.projectId}`)
    } catch {}
    return { success: true, data: result.deployment, isNew: result.isNew }
  } catch (err: any) {
    console.error("createDeploymentAction error:", err)
    return { success: false, error: err.message || "Failed to create deployment" }
  }
}

export async function deleteDeploymentAction(id: string, projectId: string) {
  try {
    const { error } = await requireActionPermission(Permissions.DEPLOYMENT_DELETE, projectId)
    if (error) return { success: false, error }

    await DeploymentService.delete(id)
    try {
      revalidatePath(`/projects/${projectId}`)
    } catch {}
    return { success: true }
  } catch (err: any) {
    console.error("deleteDeploymentAction error:", err)
    return { success: false, error: err.message || "Failed to delete deployment" }
  }
}
