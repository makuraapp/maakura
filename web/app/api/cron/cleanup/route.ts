import { NextRequest, NextResponse } from "next/server"
import { runCleanup } from "@/lib/cleanup"

/**
 * POST /api/cron/cleanup
 *
 * Runs the data retention cleanup job. Intended to be called by an external
 * cron scheduler (e.g. system cron, GitHub Actions, or a cloud scheduler).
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
    const result = await runCleanup()
    return NextResponse.json({
      success: true,
      message: `Cleanup completed: ${result.logsDeleted} logs, ${result.itemsDeleted} items, ${result.exportsDeleted} exports deleted`,
      ...result,
    })
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || "Cleanup failed" },
      { status: 500 }
    )
  }
}
