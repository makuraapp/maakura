import { NextRequest, NextResponse } from "next/server"
import { getSpidersByProject } from "@/features/spiders/queries/get-spiders"
import { requireApiPermission } from "@/lib/api-auth"
import { Permissions } from "@/lib/rbac"

interface RouteParams {
  params: Promise<{ id: string }>
}

export async function GET(req: NextRequest, { params }: RouteParams) {
  try {
    const { id } = await params
    const { error } = await requireApiPermission(Permissions.SPIDER_VIEW, id)
    if (error) return error
    const spiders = await getSpidersByProject(id)
    return NextResponse.json({ data: spiders })
  } catch (error: any) {
    return NextResponse.json(
      { error: { code: "SERVER_ERROR", message: error.message } },
      { status: 500 }
    )
  }
}