import { NextRequest, NextResponse } from "next/server"
import { getSchedulesByProject } from "@/features/schedules/queries/get-schedules"
import { createScheduleAction } from "@/features/schedules/actions/schedule-actions"
import { requireApiPermission } from "@/lib/api-auth"
import { Permissions } from "@/lib/rbac"

interface RouteParams {
  params: Promise<{ id: string }>
}

export async function GET(req: NextRequest, { params }: RouteParams) {
  try {
    const { id: projectId } = await params
    const { error } = await requireApiPermission(Permissions.SCHEDULE_VIEW, projectId)
    if (error) return error
    const schedules = await getSchedulesByProject(projectId)
    return NextResponse.json({ schedules })
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 })
  }
}

export async function POST(req: NextRequest, { params }: RouteParams) {
  try {
    const { id: projectId } = await params
    const { error } = await requireApiPermission(Permissions.SCHEDULE_CREATE, projectId)
    if (error) return error
    const body = await req.json()

    if (!body.spiderName || !body.cron || !body.name) {
      return NextResponse.json(
        { error: "name, spiderName, and cron expression are required" },
        { status: 400 }
      )
    }

    const res = await createScheduleAction(projectId, body)
    if (!res.success) {
      return NextResponse.json({ error: res.error }, { status: 400 })
    }

    return NextResponse.json({ success: true, scheduleId: res.scheduleId }, { status: 201 })
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 })
  }
}
