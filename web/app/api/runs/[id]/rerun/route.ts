import { NextRequest, NextResponse } from "next/server"
import { rerunAction } from "@/features/runs/actions/run-actions"
import { requireApiPermission } from "@/lib/api-auth"
import { Permissions } from "@/lib/rbac"
import { db } from "@/lib/prisma"

interface RouteParams {
  params: Promise<{ id: string }>
}

export async function POST(req: NextRequest, { params }: RouteParams) {
  try {
    const { id } = await params

    const { error: authError } = await requireApiPermission(Permissions.RUN_RETRY)
    if (authError) return authError

    const [run] = await db.sql<{ project_id: string }>`SELECT project_id FROM crawl_runs WHERE id = ${id}::uuid`
    if (!run?.project_id) return NextResponse.json({ error: { code: "NOT_FOUND", message: "Run not found" } }, { status: 404 })

    const { error: projError } = await requireApiPermission(Permissions.RUN_RETRY, run.project_id)
    if (projError) return projError

    const res = await rerunAction(id)
    if (!res.success) {
      return NextResponse.json(
        { error: { code: "BAD_REQUEST", message: res.error } },
        { status: 400 }
      )
    }
    return NextResponse.json({ data: res.data }, { status: 201 })
  } catch (error: any) {
    return NextResponse.json(
      { error: { code: "SERVER_ERROR", message: error.message } },
      { status: 500 }
    )
  }
}
