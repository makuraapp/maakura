import { NextRequest, NextResponse } from "next/server"
import { ZyteSyncService } from "@/lib/zyte/sync"
import { requireApiPermission } from "@/lib/api-auth"
import { Permissions } from "@/lib/rbac"

export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const { projectId } = body
    if (!projectId) {
      return NextResponse.json(
        { success: false, error: "Project ID is required" },
        { status: 400 }
      )
    }

    const { error } = await requireApiPermission(Permissions.DEPLOYMENT_CREATE, projectId)
    if (error) return error

    const result = await ZyteSyncService.syncProjectSpiders(projectId)
    return NextResponse.json(result)
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || "Failed to resync spiders for project" },
      { status: 500 }
    )
  }
}

