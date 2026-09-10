import { NextRequest, NextResponse } from "next/server"
import { getScheduleById } from "@/features/schedules/queries/get-schedules"
import {
  updateScheduleAction,
  deleteScheduleAction,
} from "@/features/schedules/actions/schedule-actions"
import { requireApiPermission } from "@/lib/api-auth"
import { Permissions } from "@/lib/rbac"

interface RouteParams {
  params: Promise<{ id: string; scheduleId: string }>
}

export async function GET(req: NextRequest, { params }: RouteParams) {
  try {
    const { id, scheduleId } = await params
    const { error } = await requireApiPermission(Permissions.SCHEDULE_VIEW, id)
    if (error) return error
    const schedule = await getScheduleById(scheduleId)
    if (!schedule) {
      return NextResponse.json({ error: "Schedule not found" }, { status: 404 })
    }
    return NextResponse.json({ schedule })
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 })
  }
}

export async function PATCH(req: NextRequest, { params }: RouteParams) {
  try {
    const { id: projectId, scheduleId } = await params
    const { error } = await requireApiPermission(Permissions.SCHEDULE_UPDATE, projectId)
    if (error) return error
    const body = await req.json()

    const res = await updateScheduleAction(scheduleId, projectId, body)
    if (!res.success) {
      return NextResponse.json({ error: res.error }, { status: 400 })
    }

    return NextResponse.json({ success: true })
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 })
  }
}

export async function DELETE(req: NextRequest, { params }: RouteParams) {
  try {
    const { id: projectId, scheduleId } = await params
    const { error } = await requireApiPermission(Permissions.SCHEDULE_DELETE, projectId)
    if (error) return error
    const res = await deleteScheduleAction(scheduleId, projectId)
    if (!res.success) {
      return NextResponse.json({ error: res.error }, { status: 400 })
    }

    return NextResponse.json({ success: true })
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 })
  }
}
