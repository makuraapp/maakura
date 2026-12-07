import { NextRequest, NextResponse } from "next/server"
import { requireApiPermission } from "@/lib/api-auth"
import { Permissions } from "@/lib/rbac"
import { getProxyProfileSummaries } from "@/features/proxies/queries/get-proxies"

export async function GET(req: NextRequest) {
  try {
    const { error } = await requireApiPermission(Permissions.RUN_VIEW)
    if (error) return error

    const enabledOnly = req.nextUrl.searchParams.get("enabledOnly") !== "false"
    const profiles = await getProxyProfileSummaries(enabledOnly)

    return NextResponse.json({ success: true, data: profiles })
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || "Failed to load proxy profiles" },
      { status: 500 }
    )
  }
}
