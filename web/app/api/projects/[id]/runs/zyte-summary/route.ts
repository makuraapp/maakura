import { NextRequest, NextResponse } from "next/server"
import { db } from "@/lib/prisma"
import { ZyteScrapyCloudClient } from "@/lib/zyte/client"
import { requireApiPermission } from "@/lib/api-auth"
import { Permissions } from "@/lib/rbac"

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: projectId } = await params
    const { error } = await requireApiPermission(Permissions.RUN_VIEW, projectId)
    if (error) return error
    const { searchParams } = new URL(req.url)
    const state = (searchParams.get("state") || "all") as any
    const count = parseInt(searchParams.get("count") || "50", 10)

    const projectRows = await db.sql<{
      id: string
      name: string
      provider: string
      zyte_project_id: string | null
    }>`
      SELECT id, name, provider, zyte_project_id
      FROM projects
      WHERE id = ${projectId}::uuid
      LIMIT 1
    `

    if (projectRows.length === 0) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 })
    }

    const project = projectRows[0]
    if (project.provider !== "zyte" || !project.zyte_project_id) {
      return NextResponse.json(
        { error: "Not a Zyte project" },
        { status: 400 }
      )
    }

    const summaryGroups = await ZyteScrapyCloudClient.getJobqSummary(
      project.zyte_project_id,
      state,
      count
    )

    return NextResponse.json({
      success: true,
      projectId,
      zyteProjectId: project.zyte_project_id,
      groups: summaryGroups,
    })
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to fetch Zyte job summary" },
      { status: 500 }
    )
  }
}
