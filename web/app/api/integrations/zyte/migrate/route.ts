import { NextRequest, NextResponse } from "next/server"
import { ZyteMigrationService, type ZyteMigrationOptions } from "@/lib/zyte/migration"
import { requireApiPermission } from "@/lib/api-auth"
import { Permissions } from "@/lib/rbac"

export async function POST(req: NextRequest) {
  try {
    const { error } = await requireApiPermission(Permissions.PROJECT_CREATE)
    if (error) return error

    const body = await req.json()
    const { projectId, zyteProjectId, projectIds, options } = body as {
      projectId?: string
      zyteProjectId?: string
      projectIds?: string[]
      options?: ZyteMigrationOptions
    }

    // Multiple projects migration
    if (Array.isArray(projectIds) && projectIds.length > 0) {
      const result = await ZyteMigrationService.migrateSelectedProjects(projectIds, options)
      return NextResponse.json(result)
    }

    // Single project migration
    const targetId = zyteProjectId || projectId
    if (!targetId) {
      return NextResponse.json(
        { success: false, error: "Project ID or Zyte Project ID is required for migration" },
        { status: 400 }
      )
    }

    const result = await ZyteMigrationService.migrateProject(targetId, options)
    return NextResponse.json(result)
  } catch (err: any) {
    console.error("Zyte migration route error:", err)
    return NextResponse.json(
      { success: false, error: err.message || "Failed to execute Zyte migration" },
      { status: 500 }
    )
  }
}
