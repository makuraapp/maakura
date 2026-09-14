import { db } from "@/lib/prisma"
import { DockerImageService } from "./docker-image-service"
import { getDeployments, getDeploymentById } from "@/features/deployments/queries/get-deployments"
import type { CreateDeploymentInput, Deployment } from "@/features/deployments/types"

export class DeploymentService {
  static async list(projectId?: string) {
    return getDeployments(projectId)
  }

  static async getById(id: string) {
    return getDeploymentById(id)
  }

  static async create(input: CreateDeploymentInput): Promise<{ deployment: Deployment; isNew: boolean }> {
    const projectId = input.projectId
    const image = input.image.trim()
    const gitCommit = input.gitCommit?.trim() || null
    const gitBranch = input.gitBranch?.trim() || null
    const imageDigest = input.imageDigest?.trim() || null
    const status = input.status || "READY"
    const metadata = input.metadata || {}

    // 1. Validate project existence
    const project = await db.sql<{ id: string; name: string }>`
      SELECT id, name FROM projects WHERE id = ${projectId}::uuid LIMIT 1
    `
    if (project.length === 0) {
      throw new Error(`Project "${projectId}" not found`)
    }

    // 2. Check for existing identical deployment (Idempotent registration for CI/CD)
    // If exact same image digest exists OR exact same commit & image exists for this project:
    const existing = await db.sql<{
      id: string
      project_id: string
      image: string
      image_digest: string | null
      git_commit: string | null
      git_branch: string | null
      status: string
      metadata: any
      created_at: string
    }>`
      SELECT id, project_id, image, image_digest, git_commit, git_branch, status, metadata, created_at
      FROM deployments
      WHERE project_id = ${projectId}::uuid
        AND (
          (${imageDigest}::text IS NOT NULL AND image_digest = ${imageDigest})
          OR (image = ${image} AND ${gitCommit}::text IS NOT NULL AND git_commit = ${gitCommit})
          OR (image = ${image} AND image_digest IS NULL AND ${gitCommit}::text IS NULL)
        )
      ORDER BY created_at DESC
      LIMIT 1
    `

    if (existing.length > 0) {
      const d = existing[0]
      return {
        deployment: {
          id: d.id,
          projectId: d.project_id,
          image: d.image,
          imageDigest: d.image_digest,
          gitCommit: d.git_commit,
          gitBranch: d.git_branch,
          status: d.status,
          metadata: typeof d.metadata === "string" ? JSON.parse(d.metadata) : d.metadata || {},
          createdAt: d.created_at,
        },
        isNew: false,
      }
    }

    // 3. Create fresh immutable deployment record
    const id = crypto.randomUUID()
    const inserted = await db.sql<{
      id: string
      project_id: string
      image: string
      image_digest: string | null
      git_commit: string | null
      git_branch: string | null
      status: string
      metadata: any
      created_at: string
    }>`
      INSERT INTO deployments (
        id,
        project_id,
        image,
        image_digest,
        git_commit,
        git_branch,
        status,
        metadata,
        created_at
      )
      VALUES (
        ${id}::uuid,
        ${projectId}::uuid,
        ${image},
        ${imageDigest},
        ${gitCommit},
        ${gitBranch},
        ${status},
        ${JSON.stringify(metadata)}::jsonb,
        NOW()
      )
      RETURNING id, project_id, image, image_digest, git_commit, git_branch, status, metadata, created_at
    `

    const row = inserted[0]
    return {
      deployment: {
        id: row.id,
        projectId: row.project_id,
        image: row.image,
        imageDigest: row.image_digest,
        gitCommit: row.git_commit,
        gitBranch: row.git_branch,
        status: row.status,
        metadata: typeof row.metadata === "string" ? JSON.parse(row.metadata) : row.metadata || {},
        createdAt: row.created_at,
        runsCount: 0,
      },
      isNew: true,
    }
  }

  static async delete(id: string) {
    const [dep] = await db.sql<{ id: string; image: string; image_digest: string | null }>`
      SELECT id, image, image_digest
      FROM deployments
      WHERE id = ${id}::uuid
    `

    await db.sql`DELETE FROM deployments WHERE id = ${id}::uuid`

    if (dep?.image) {
      try {
        const remaining = await db.sql<{ count: number }>`
          SELECT COUNT(*)::int as count
          FROM deployments
          WHERE image = ${dep.image}
        `
        if (!remaining[0] || remaining[0].count === 0) {
          await DockerImageService.removeImage(dep.image)
        }
        await DockerImageService.pruneDanglingImages()
      } catch (err) {
        console.warn("[DeploymentService] Error during post-deletion image cleanup:", err)
      }
    }

    return true
  }
}
