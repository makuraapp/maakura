import { NextRequest, NextResponse } from "next/server"
import { getStorageById } from "@/features/storage/queries/get-storages"
import { updateStorageAction, deleteStorageAction } from "@/features/storage/actions/storage-actions"
import { requireApiPermission } from "@/lib/api-auth"
import { Permissions } from "@/lib/rbac"

interface RouteParams {
  params: Promise<{ id: string; storageId: string }>
}

export async function GET(req: NextRequest, { params }: RouteParams) {
  try {
    const { id, storageId } = await params
    const { error } = await requireApiPermission(Permissions.STORAGE_VIEW, id)
    if (error) return error
    const storage = await getStorageById(storageId)
    if (!storage) {
      return NextResponse.json({ error: { message: "Storage not found" } }, { status: 404 })
    }
    return NextResponse.json({ data: storage })
  } catch (error: any) {
    return NextResponse.json(
      { error: { code: "SERVER_ERROR", message: error.message } },
      { status: 500 }
    )
  }
}

export async function PATCH(req: NextRequest, { params }: RouteParams) {
  try {
    const { id, storageId } = await params
    const { error } = await requireApiPermission(Permissions.STORAGE_UPDATE, id)
    if (error) return error
    const body = await req.json()
    const result = await updateStorageAction(storageId, id, body)
    if (!result.success) {
      return NextResponse.json({ error: { message: result.error } }, { status: 400 })
    }
    return NextResponse.json({ success: true })
  } catch (error: any) {
    return NextResponse.json(
      { error: { code: "SERVER_ERROR", message: error.message } },
      { status: 500 }
    )
  }
}

export async function DELETE(req: NextRequest, { params }: RouteParams) {
  try {
    const { id, storageId } = await params
    const { error } = await requireApiPermission(Permissions.STORAGE_DELETE, id)
    if (error) return error
    const result = await deleteStorageAction(storageId, id)
    if (!result.success) {
      return NextResponse.json({ error: { message: result.error } }, { status: 400 })
    }
    return NextResponse.json({ success: true })
  } catch (error: any) {
    return NextResponse.json(
      { error: { code: "SERVER_ERROR", message: error.message } },
      { status: 500 }
    )
  }
}
