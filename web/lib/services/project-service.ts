import { db } from "@/lib/prisma"
import { getProjects, getProjectById } from "@/features/projects/queries/get-projects"
import type { CreateProjectInput, UpdateProjectInput } from "@/features/projects/types"

export class ProjectService {
  static async list() {
    return getProjects()
  }

  static async getById(id: string) {
    return getProjectById(id)
  }

  static async create(input: CreateProjectInput) {
    const id = crypto.randomUUID()
    const name = input.name.trim()
    const description = input.description?.trim() || null

    const existing = await db.sql<{ id: string }>`
      SELECT id FROM projects WHERE name = ${name} LIMIT 1
    `
    if (existing.length > 0) {
      throw new Error(`Project with name "${name}" already exists`)
    }

    const inserted = await db.sql<{
      id: string
      name: string
      description: string | null
      created_at: string
      updated_at: string
    }>`
      INSERT INTO projects (id, name, description, created_at, updated_at)
      VALUES (${id}::uuid, ${name}, ${description}, NOW(), NOW())
      RETURNING id, name, description, created_at, updated_at
    `

    return {
      id: inserted[0].id,
      name: inserted[0].name,
      description: inserted[0].description,
      createdAt: inserted[0].created_at,
      updatedAt: inserted[0].updated_at,
      deploymentsCount: 0,
      runsCount: 0,
      activeRunsCount: 0,
    }
  }

  static async update(id: string, input: UpdateProjectInput) {
    const name = input.name?.trim()
    const description = input.description !== undefined ? input.description?.trim() || null : undefined

    if (name) {
      const existing = await db.sql<{ id: string }>`
        SELECT id FROM projects WHERE name = ${name} AND id != ${id}::uuid LIMIT 1
      `
      if (existing.length > 0) {
        throw new Error(`Project with name "${name}" already exists`)
      }
    }

    await db.sql`
      UPDATE projects
      SET
        name = COALESCE(${name || null}, name),
        description = CASE WHEN ${description !== undefined} THEN ${description || null} ELSE description END,
        updated_at = NOW()
      WHERE id = ${id}::uuid
    `

    return getProjectById(id)
  }

  static async delete(id: string) {
    await db.sql`DELETE FROM projects WHERE id = ${id}::uuid`
    return true
  }
}
