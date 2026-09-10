import { NextRequest, NextResponse } from "next/server"
import { getProjectById } from "@/features/projects/queries/get-projects"
import { updateProjectSchema } from "@/features/projects/schemas/project-schema"
import { db } from "@/lib/prisma"
import { requireApiPermission } from "@/lib/api-auth"
import { Permissions } from "@/lib/rbac"

interface RouteParams {
  params: Promise<{ id: string }>
}

export async function GET(req: NextRequest, { params }: RouteParams) {
  try {
    const { id } = await params
    const { error } = await requireApiPermission(Permissions.PROJECT_VIEW, id)
    if (error) return error
    const project = await getProjectById(id)
    if (!project) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "Project not found" } },
        { status: 404 }
      )
    }
    return NextResponse.json({ data: project })
  } catch (error: any) {
    return NextResponse.json(
      { error: { code: "SERVER_ERROR", message: error.message } },
      { status: 500 }
    )
  }
}

export async function PATCH(req: NextRequest, { params }: RouteParams) {
  try {
    const { id } = await params
    const { error } = await requireApiPermission(Permissions.PROJECT_UPDATE, id)
    if (error) return error
    const body = await req.json()
    const validated = updateProjectSchema.parse(body)

    if (validated.name) {
      const existing = await db.sql<{ id: string }>`
        SELECT id FROM projects WHERE name = ${validated.name} AND id != ${id}::uuid LIMIT 1
      `
      if (existing.length > 0) {
        return NextResponse.json(
          { error: { code: "CONFLICT", message: `Project name "${validated.name}" is already taken` } },
          { status: 409 }
        )
      }
    }

    const updated = await db.sql<{
      id: string
      name: string
      description: string | null
      created_at: string
      updated_at: string
    }>`
      UPDATE projects
      SET
        name = COALESCE(${validated.name || null}, name),
        description = ${validated.description !== undefined ? validated.description : null},
        updated_at = NOW()
      WHERE id = ${id}::uuid
      RETURNING id, name, description, created_at, updated_at
    `

    if (updated.length === 0) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "Project not found" } },
        { status: 404 }
      )
    }

    return NextResponse.json({ data: updated[0] })
  } catch (error: any) {
    return NextResponse.json(
      { error: { code: "VALIDATION_ERROR", message: error.message } },
      { status: 400 }
    )
  }
}

export async function DELETE(req: NextRequest, { params }: RouteParams) {
  try {
    const { id } = await params
    const { error } = await requireApiPermission(Permissions.PROJECT_DELETE, id)
    if (error) return error
    await db.sql`DELETE FROM projects WHERE id = ${id}::uuid`
    return NextResponse.json({ data: { success: true } })
  } catch (error: any) {
    return NextResponse.json(
      { error: { code: "SERVER_ERROR", message: error.message } },
      { status: 500 }
    )
  }
}
