import { NextRequest, NextResponse } from "next/server"
import { RunService } from "@/lib/services/run-service"

interface RouteParams {
  params: Promise<{ id: string }>
}

export async function POST(req: NextRequest, { params }: RouteParams) {
  try {
    const workerSecret = process.env.WORKER_SECRET
    if (workerSecret) {
      const authHeader = req.headers.get("authorization")
      if (!authHeader || !authHeader.startsWith("Bearer ") || authHeader.slice(7) !== workerSecret) {
        return NextResponse.json({ error: { code: "UNAUTHORIZED", message: "Invalid or missing worker token" } }, { status: 401 })
      }
    }

    const { id } = await params
    const body = await req.json()
    const { status, error, itemCount } = body as {
      status?: string
      error?: string
      itemCount?: number
    }

    if (!status) {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: "status is required" } },
        { status: 400 }
      )
    }

    const allowedStatuses = ["STARTING", "RUNNING", "SUCCEEDED", "FAILED", "TIMEOUT", "CANCELLED"]
    if (!allowedStatuses.includes(status)) {
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message: `Invalid status. Must be one of: ${allowedStatuses.join(", ")}` } },
        { status: 400 }
      )
    }

    console.log(`[Worker Callback] Run ${id} → ${status}${error ? ` (error: ${error})` : ""}${itemCount != null ? ` (items: ${itemCount})` : ""}`)

    const run = await RunService.updateStatus(id, status, {
      error,
      itemCount,
    })

    if (!run) {
      return NextResponse.json(
        { error: { code: "NOT_FOUND", message: "Run not found" } },
        { status: 404 }
      )
    }

    return NextResponse.json({ success: true, data: run })
  } catch (error: any) {
    console.error(`[Worker Callback] Error updating run status:`, error)
    return NextResponse.json(
      { error: { code: "SERVER_ERROR", message: error.message } },
      { status: 500 }
    )
  }
}
