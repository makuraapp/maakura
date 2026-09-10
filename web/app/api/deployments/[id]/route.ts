import { NextRequest, NextResponse } from "next/server"
import { getDeploymentById } from "@/features/deployments/queries/get-deployments"
import { db } from "@/lib/prisma"
import { requireApiPermission } from "@/lib/api-auth"
import { Permissions } from "@/lib/rbac"

interface RouteParams {
  params: Promise<{ id: string }>
}

export async function GET(req: NextRequest, { params }: RouteParams) {
  try {
    const { id } = await params

    const { error: authError } = await requireApiPermission(Permissions.DEPLOYMENT_VIEW)
    if (authError) return authError

    const deployment = await getDeploymentById(id)
    if (!deployment) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "Deployment not found" } },
        { status: 404 }
      )
    }

    const { error: projError } = await requireApiPermission(Permissions.DEPLOYMENT_VIEW, (deployment as any).project_id)
    if (projError) return projError

    return NextResponse.json({ data: deployment })
  } catch (error: any) {
    return NextResponse.json(
      { error: { code: "SERVER_ERROR", message: error.message } },
      { status: 500 }
    )
  }
}

export async function DELETE(req: NextRequest, { params }: RouteParams) {
  try {
    const { id } = await params

    const { error: authError } = await requireApiPermission(Permissions.DEPLOYMENT_DELETE)
    if (authError) return authError

    const [deployment] = await db.sql<{ project_id: string }>`SELECT project_id FROM deployments WHERE id = ${id}::uuid`
    if (!deployment?.project_id) return NextResponse.json({ error: { code: "NOT_FOUND", message: "Deployment not found" } }, { status: 404 })

    const { error: projError } = await requireApiPermission(Permissions.DEPLOYMENT_DELETE, deployment.project_id)
    if (projError) return projError

    await db.sql`DELETE FROM deployments WHERE id = ${id}::uuid`
    return NextResponse.json({ data: { success: true } })
  } catch (error: any) {
    return NextResponse.json(
      { error: { code: "SERVER_ERROR", message: error.message } },
      { status: 500 }
    )
  }
}
