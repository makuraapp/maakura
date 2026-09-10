import { NextRequest, NextResponse } from "next/server"
import { getDeploymentsByProject } from "@/features/deployments/queries/get-deployments"
import { createDeploymentSchema } from "@/features/deployments/schemas/deployment-schema"
import { db } from "@/lib/prisma"
import { requireApiPermission } from "@/lib/api-auth"
import { Permissions } from "@/lib/rbac"

interface RouteParams {
  params: Promise<{ id: string }>
}

export async function GET(req: NextRequest, { params }: RouteParams) {
  try {
    const { id } = await params
    const { error } = await requireApiPermission(Permissions.DEPLOYMENT_VIEW, id)
    if (error) return error
    const projectRows = await db.sql<{ provider: string; zyte_project_id: string | null }>`
      SELECT provider, zyte_project_id FROM projects WHERE id = ${id}::uuid LIMIT 1
    `
    if (projectRows.length > 0 && projectRows[0].provider === "zyte" && projectRows[0].zyte_project_id) {
      const { ZyteScrapyCloudClient } = await import("@/lib/zyte/client")
      const zyteDeps = await ZyteScrapyCloudClient.getProjectDeploymentsV2(projectRows[0].zyte_project_id)
      return NextResponse.json({
        data: zyteDeps.results.map((d) => ({
          id: String(d.id),
          deployId: d.deploy_id,
          version: d.version,
          state: d.state,
          source: d.source,
          stack: d.stack,
          spidersCount: d.spiders_count,
          createdAt: d.created_at,
          provider: "zyte",
        })),
      })
    }

    const deployments = await getDeploymentsByProject(id)
    return NextResponse.json({ data: deployments })
  } catch (error: any) {
    return NextResponse.json(
      { error: { code: "SERVER_ERROR", message: error.message } },
      { status: 500 }
    )
  }
}

export async function POST(req: NextRequest, { params }: RouteParams) {
  try {
    const { id: projectId } = await params
    const { error } = await requireApiPermission(Permissions.DEPLOYMENT_CREATE, projectId)
    if (error) return error
    const body = await req.json()
    const validated = createDeploymentSchema.parse({
      ...body,
      projectId,
    })

    const deploymentId = crypto.randomUUID()
    const inserted = await db.sql<{
      id: string
      project_id: string
      image: string
      image_digest: string | null
      git_commit: string | null
      created_at: string
    }>`
      INSERT INTO deployments (id, project_id, image, image_digest, git_commit, created_at)
      VALUES (
        ${deploymentId}::uuid,
        ${validated.projectId}::uuid,
        ${validated.image},
        ${validated.imageDigest || null},
        ${validated.gitCommit || null},
        NOW()
      )
      RETURNING id, project_id, image, image_digest, git_commit, created_at
    `

    return NextResponse.json({ data: inserted[0] }, { status: 201 })
  } catch (error: any) {
    return NextResponse.json(
      { error: { code: "VALIDATION_ERROR", message: error.message } },
      { status: 400 }
    )
  }
}
