import { NextRequest, NextResponse } from "next/server"
import { syncAllZyteRuns } from "@/features/runs/queries/get-runs"

/**
 * POST /api/cron/zyte-sync
 *
 * Polls Zyte Scrapy Cloud for run status updates and dispatches notifications.
 * Intended to be called by an external cron scheduler every 1-2 minutes.
 *
 * Optional header: Authorization: Bearer <CRON_SECRET>
 */
export async function POST(req: NextRequest) {
  const authHeader = req.headers.get("authorization")
  const cronSecret = process.env.CRON_SECRET

  if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
    const result = await syncAllZyteRuns()
    return NextResponse.json({
      success: true,
      message: `Synced ${result.synced} runs across ${result.projects} Zyte projects, dispatched ${result.notifications} notifications`,
      ...result,
    })
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || "Zyte sync failed" },
      { status: 500 }
    )
  }
}
