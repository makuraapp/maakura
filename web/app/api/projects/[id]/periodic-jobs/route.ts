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
    const { error } = await requireApiPermission(Permissions.SCHEDULE_VIEW, projectId)
    if (error) return error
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
      return NextResponse.json({ error: "Not a Zyte project" }, { status: 400 })
    }

    const result = await ZyteScrapyCloudClient.listPeriodicJobs(project.zyte_project_id)
    return NextResponse.json({
      success: true,
      count: result.count,
      schedules: result.results,
    })
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to list Zyte periodic jobs" },
      { status: 500 }
    )
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: projectId } = await params
    const { error } = await requireApiPermission(Permissions.SCHEDULE_CREATE, projectId)
    if (error) return error
    const body = await req.json()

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
      return NextResponse.json({ error: "Not a Zyte project" }, { status: 400 })
    }

    const saved = await ZyteScrapyCloudClient.savePeriodicJob(
      project.zyte_project_id,
      body
    )

    return NextResponse.json({ success: true, schedule: saved }, { status: 201 })
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to save Zyte periodic job" },
      { status: 500 }
    )
  }
}
