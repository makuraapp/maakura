import { NextRequest, NextResponse } from "next/server"
import { ZyteScrapyCloudClient } from "@/lib/zyte/client"
import { requireApiPermission } from "@/lib/api-auth"
import { Permissions } from "@/lib/rbac"

export async function POST(req: NextRequest) {
  try {
    const { error } = await requireApiPermission(Permissions.INTEGRATION_VIEW)
    if (error) return error

    const body = await req.json().catch(() => ({}))
    const { email, password, apiKey, projectId } = body

    // 1. If email and password provided, test Descope authentication
    if (email && email.trim() && password && password.trim()) {
      const loginRes = await ZyteScrapyCloudClient.login(email.trim(), password.trim(), false)
      if (!loginRes.success) {
        return NextResponse.json({
          success: false,
          error: loginRes.error || "Authentication failed with provided email and password.",
          message: loginRes.error || "Authentication failed.",
        })
      }

      // Fetch projects with the newly acquired token (in-memory test only)
      try {
        const pData = await ZyteScrapyCloudClient.listProjectsV2(loginRes.organizationId, loginRes.sessionJwt)
        return NextResponse.json({
          success: true,
          message: `Connection successful! Authenticated as ${email}. Found ${pData.results.length} project(s) on Organization ${loginRes.organizationId || ""}.`,
          count: pData.results.length,
          projects: pData.results,
        })
      } catch (projErr: any) {
        return NextResponse.json({
          success: true,
          message: `Connection successful! Authenticated as ${email}.`,
        })
      }
    }

    // 2. Otherwise test with API Key and optional project ID
    const result = await ZyteScrapyCloudClient.testConnection(apiKey, projectId)
    return NextResponse.json(result)
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || "Failed to test Zyte connection" },
      { status: 500 }
    )
  }
}
