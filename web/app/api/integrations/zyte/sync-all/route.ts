import { NextRequest, NextResponse } from "next/server"
import { ZyteSyncService } from "@/lib/zyte/sync"
import { requireApiPermission } from "@/lib/api-auth"
import { Permissions } from "@/lib/rbac"

export async function POST(req: NextRequest) {
  try {
    const { error } = await requireApiPermission(Permissions.DEPLOYMENT_CREATE)
    if (error) return error

    const result = await ZyteSyncService.syncAllProjectsAndSpiders()
    return NextResponse.json(result)
  } catch (err: any) {
    return NextResponse.json(
      {
        success: false,
        error: err.message || "Failed to auto-sync Zyte projects and spiders",
      },
      { status: 500 }
    )
  }
}
