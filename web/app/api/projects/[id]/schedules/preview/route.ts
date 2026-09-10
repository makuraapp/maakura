import { NextRequest, NextResponse } from "next/server"
import { previewScheduleAction } from "@/features/schedules/actions/schedule-actions"
import { requireApiPermission } from "@/lib/api-auth"
import { Permissions } from "@/lib/rbac"

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: projectId } = await params
    const { error } = await requireApiPermission(Permissions.SCHEDULE_VIEW, projectId)
    if (error) return error
    const body = await req.json()
    const { cron, timezone = "UTC", count = 5 } = body

    if (!cron) {
      return NextResponse.json({ error: "cron is required" }, { status: 400 })
    }

    const res = await previewScheduleAction(cron, timezone, count)
    if (!res.success) {
      return NextResponse.json({ error: res.error }, { status: 400 })
    }

    return NextResponse.json({ result: res.result })
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 })
  }
}
