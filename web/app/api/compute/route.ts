import { NextRequest, NextResponse } from "next/server"
import { requireApiPermission } from "@/lib/api-auth"
import { Permissions } from "@/lib/rbac"
import { getComputeTargetSummaries } from "@/features/compute/queries/get-compute-targets"

export async function GET(req: NextRequest) {
  try {
    const { error } = await requireApiPermission(Permissions.RUN_VIEW)
    if (error) return error

    const enabledOnly = req.nextUrl.searchParams.get("enabledOnly") !== "false"
    const targets = await getComputeTargetSummaries(enabledOnly)

    return NextResponse.json({ success: true, data: targets })
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || "Failed to load compute targets" },
      { status: 500 }
    )
  }
}
