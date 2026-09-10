import { NextRequest, NextResponse } from "next/server"
import { testStorageConnectionAction } from "@/features/storage/actions/storage-actions"
import { requireApiPermission } from "@/lib/api-auth"
import { Permissions } from "@/lib/rbac"

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: projectId } = await params
    const { error } = await requireApiPermission(Permissions.STORAGE_VIEW, projectId)
    if (error) return error
    const body = await req.json()
    const result = await testStorageConnectionAction(body)
    if (!result.success) {
      return NextResponse.json({ error: { message: result.error } }, { status: 400 })
    }
    return NextResponse.json({ success: true, message: result.message })
  } catch (error: any) {
    return NextResponse.json(
      { error: { code: "SERVER_ERROR", message: error.message } },
      { status: 500 }
    )
  }
}
