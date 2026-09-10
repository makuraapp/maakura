import { NextRequest, NextResponse } from "next/server"
import { db } from "@/lib/prisma"
import { ZyteScrapyCloudClient } from "@/lib/zyte/client"
import { requireApiPermission } from "@/lib/api-auth"
import { Permissions } from "@/lib/rbac"

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; jobId: string }> }
) {
  try {
    const { id: projectId, jobId } = await params
    const { error } = await requireApiPermission(Permissions.SCHEDULE_DELETE, projectId)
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

    const ok = await ZyteScrapyCloudClient.deletePeriodicJob(
      project.zyte_project_id,
      jobId
    )

    // Also clean up any local schedule reference
    try {
      await db.sql`
        DELETE FROM crawl_schedules
        WHERE project_id = ${projectId}::uuid
          AND (name ILIKE '%' || ${jobId} || '%' OR id::text = ${jobId})
      `
    } catch {}

    return NextResponse.json({ success: ok })
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to delete Zyte periodic job" },
      { status: 500 }
    )
  }
}

async function handleUpdate(
  req: NextRequest,
  params: Promise<{ id: string; jobId: string }>
) {
  try {
    const { id: projectId, jobId } = await params
    const { error } = await requireApiPermission(Permissions.SCHEDULE_UPDATE, projectId)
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
      {
        ...body,
        id: parseInt(jobId, 10),
      }
    )

    return NextResponse.json({ success: true, schedule: saved })
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to update Zyte periodic job" },
      { status: 500 }
    )
  }
}

export async function PUT(
  req: NextRequest,
  context: { params: Promise<{ id: string; jobId: string }> }
) {
  return handleUpdate(req, context.params)
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string; jobId: string }> }
) {
  return handleUpdate(req, context.params)
}
