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

export async function checkDeploymentImagesAction(projectId: string) {
  try {
    const { db } = await import("@/lib/prisma")
    const { DockerImageService } = await import("@/lib/services/docker-image-service")

    const deployments = await db.sql<{ id: string; image: string; image_digest: string | null; git_commit: string | null }>`
      SELECT id, image, image_digest, git_commit
      FROM deployments
      WHERE project_id = ${projectId}::uuid
      ORDER BY created_at DESC
      LIMIT 50
    `

    const results = await DockerImageService.checkDeployments(
      deployments.map((d) => ({
        id: d.id,
        image: d.image,
        imageDigest: d.image_digest,
        gitCommit: d.git_commit,
      }))
    )

    return { success: true, data: results }
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to check images" }
  }
}


