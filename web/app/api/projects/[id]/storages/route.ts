import { NextRequest, NextResponse } from "next/server"
import { getStoragesByProject } from "@/features/storage/queries/get-storages"
import { createStorageAction } from "@/features/storage/actions/storage-actions"
import { requireApiPermission } from "@/lib/api-auth"
import { Permissions } from "@/lib/rbac"

interface RouteParams {
  params: Promise<{ id: string }>
}

export async function GET(req: NextRequest, { params }: RouteParams) {
  try {
    const { id } = await params
    const { error } = await requireApiPermission(Permissions.STORAGE_VIEW, id)
    if (error) return error
    const storages = await getStoragesByProject(id)
    return NextResponse.json({ data: storages })
  } catch (error: any) {
    return NextResponse.json(
      { error: { code: "SERVER_ERROR", message: error.message } },
      { status: 500 }
    )
  }
}

export async function POST(req: NextRequest, { params }: RouteParams) {
  try {
    const { id } = await params
    const { error } = await requireApiPermission(Permissions.STORAGE_CREATE, id)
    if (error) return error
    const body = await req.json()
    const result = await createStorageAction(id, body)
    if (!result.success) {
      return NextResponse.json({ error: { message: result.error } }, { status: 400 })
    }
    return NextResponse.json({ data: { id: result.id } }, { status: 201 })
  } catch (error: any) {
    return NextResponse.json(
      { error: { code: "SERVER_ERROR", message: error.message } },
      { status: 500 }
    )
  }
}
