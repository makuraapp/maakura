import { NextRequest, NextResponse } from "next/server"
import { runScheduleNowAction } from "@/features/schedules/actions/schedule-actions"
import { requireApiPermission } from "@/lib/api-auth"
import { Permissions } from "@/lib/rbac"

interface RouteParams {
  params: Promise<{ id: string; scheduleId: string }>
}

export async function POST(req: NextRequest, { params }: RouteParams) {
  try {
    const { id: projectId, scheduleId } = await params
    const { error } = await requireApiPermission(Permissions.RUN_CREATE, projectId)
    if (error) return error
    const res = await runScheduleNowAction(scheduleId, projectId)

    if (!res.success) {
      return NextResponse.json(
        { error: (res as any).error || "Failed to run schedule immediately" },
        { status: 400 }
      )
    }

    return NextResponse.json({ success: true, runId: res.runId })
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 })
  }
}
