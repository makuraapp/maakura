import { NextRequest, NextResponse } from "next/server"
import { ZyteSyncService } from "@/lib/zyte/sync"
import { requireApiPermission } from "@/lib/api-auth"
import { Permissions } from "@/lib/rbac"

export async function POST(req: NextRequest) {
  try {
    const { error } = await requireApiPermission(Permissions.PROJECT_CREATE)
    if (error) return error

    const body = await req.json()
    const { projectIds } = body
    if (!Array.isArray(projectIds) || projectIds.length === 0) {
      return NextResponse.json(
        { success: false, error: "No Zyte project IDs specified for import" },
        { status: 400 }
      )
    }

    const result = await ZyteSyncService.syncSelectedProjects(projectIds)
    return NextResponse.json(result)
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || "Failed to import selected Zyte projects" },
      { status: 500 }
    )
  }
}

