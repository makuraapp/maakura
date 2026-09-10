import { NextRequest, NextResponse } from "next/server"
import { getProjects } from "@/features/projects/queries/get-projects"
import { createProjectSchema } from "@/features/projects/schemas/project-schema"
import { db } from "@/lib/prisma"
import { requireApiPermission } from "@/lib/api-auth"
import { Permissions } from "@/lib/rbac"

export async function GET() {
  const { error } = await requireApiPermission(Permissions.PROJECT_VIEW)
  if (error) return error
  try {
    const projects = await getProjects()
    return NextResponse.json({ data: projects })
  } catch (error: any) {
    return NextResponse.json(
      { error: { code: "SERVER_ERROR", message: error.message } },
      { status: 500 }
    )
  }
}

export async function POST(req: NextRequest) {
  const { error } = await requireApiPermission(Permissions.PROJECT_CREATE)
  if (error) return error
  try {
    const body = await req.json()
    const validated = createProjectSchema.parse(body)

    const existing = await db.sql<{ id: string }>`
      SELECT id FROM projects WHERE name = ${validated.name} LIMIT 1
    `
    if (existing.length > 0) {
      return NextResponse.json(
        { error: { code: "CONFLICT", message: `Project with name "${validated.name}" already exists` } },
        { status: 409 }
      )
    }

    const id = crypto.randomUUID()
    const inserted = await db.sql<{
      id: string
      name: string
      description: string | null
      created_at: string
      updated_at: string
    }>`
      INSERT INTO projects (id, name, description, created_at, updated_at)
      VALUES (${id}::uuid, ${validated.name}, ${validated.description || null}, NOW(), NOW())
      RETURNING id, name, description, created_at, updated_at
    `

    return NextResponse.json({ data: inserted[0] }, { status: 201 })
  } catch (error: any) {
    return NextResponse.json(
      { error: { code: "VALIDATION_ERROR", message: error.message } },
      { status: 400 }
    )
  }
}
