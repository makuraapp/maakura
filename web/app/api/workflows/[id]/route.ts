import { NextRequest, NextResponse } from "next/server"
import { getWorkflow } from "@/features/workflows/queries/workflow-queries"
import { requireApiPermission } from "@/lib/api-auth"
import { Permissions } from "@/lib/rbac"

interface RouteParams {
  params: Promise<{ id: string }>
}

export async function GET(req: NextRequest, { params }: RouteParams) {
  try {
    const { id } = await params

    const { error: authError } = await requireApiPermission(Permissions.WORKFLOW_VIEW)
    if (authError) return authError

    const workflow = await getWorkflow(id)
    if (!workflow) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "Workflow not found" } },
        { status: 404 }
      )
    }

    if (workflow.projectId) {
      const { error: projError } = await requireApiPermission(Permissions.WORKFLOW_VIEW, workflow.projectId)
      if (projError) return projError
    }

    return NextResponse.json({ data: workflow })
  } catch (error: any) {
    return NextResponse.json(
      { error: { code: "SERVER_ERROR", message: error.message } },
      { status: 500 }
    )
  }
}
