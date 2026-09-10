import { NextRequest, NextResponse } from "next/server"
import { ZyteScrapyCloudClient } from "@/lib/zyte/client"
import { requireApiPermission } from "@/lib/api-auth"
import { Permissions } from "@/lib/rbac"

export async function GET(req: NextRequest) {
  try {
    const { error } = await requireApiPermission(Permissions.INTEGRATION_VIEW)
    if (error) return error

    const projectsData = await ZyteScrapyCloudClient.listProjectsV2()
    return NextResponse.json({
      success: true,
      count: projectsData.count,
      projects: projectsData.results,
    })
  } catch (err: any) {
    return NextResponse.json(
      {
        success: false,
        error: err.message || "Failed to fetch Zyte projects",
        projects: [],
      },
      { status: 200 }
    )
  }
}
