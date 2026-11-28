import { NextRequest, NextResponse } from "next/server"
import { getRunRequests } from "@/features/runs/queries/get-runs"
import { requireApiPermission } from "@/lib/api-auth"
import { Permissions } from "@/lib/rbac"
import { db } from "@/lib/prisma"

export const dynamic = "force-dynamic"
export const revalidate = 0

interface RouteParams {
  params: Promise<{ id: string }>
}

export async function GET(req: NextRequest, { params }: RouteParams) {
  try {
    const { id } = await params

    const { error: authError } = await requireApiPermission(Permissions.RUN_VIEW)
    if (authError) return authError

    const [run] = await db.sql<{ project_id: string }>`SELECT project_id FROM crawl_runs WHERE id = ${id}::uuid`
    if (!run?.project_id) {
      return NextResponse.json({ error: { code: "NOT_FOUND", message: "Run not found" } }, { status: 404 })
    }

    const { error: projError } = await requireApiPermission(Permissions.RUN_VIEW, run.project_id)
    if (projError) return projError

    const { searchParams } = new URL(req.url)
    const limit = parseInt(searchParams.get("limit") || "1000", 10)
    const offset = parseInt(searchParams.get("offset") || "0", 10)
    const search = searchParams.get("search") || undefined
    const status = searchParams.get("status") || undefined
    const method = searchParams.get("method") || undefined

    const result = await getRunRequests(id, limit, offset, search, status, method)
    return NextResponse.json(
      {
        data: {
          requests: result.requests,
          total: result.total,
          summary: result.summary,
        },
        requests: result.requests,
        total: result.total,
        summary: result.summary,
      },
      {
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
        },
      }
    )
  } catch (error: any) {
    return NextResponse.json(
      { error: { code: "SERVER_ERROR", message: error.message } },
      { status: 500 }
    )
  }
}
