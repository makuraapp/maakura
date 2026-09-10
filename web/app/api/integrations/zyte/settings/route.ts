import { NextRequest, NextResponse } from "next/server"
import { SettingsService } from "@/lib/settings"
import { ZyteScrapyCloudClient } from "@/lib/zyte/client"
import { revalidatePath } from "next/cache"
import { requireApiPermission } from "@/lib/api-auth"
import { Permissions } from "@/lib/rbac"

export async function GET() {
  try {
    const { error } = await requireApiPermission(Permissions.INTEGRATION_VIEW)
    if (error) return error

    const summary = await SettingsService.getPublicSummary()
    let projects: any[] = []
    try {
      if (summary.zyteConfigured) {
        const pData = await ZyteScrapyCloudClient.listProjectsV2()
        projects = pData.results
      }
    } catch {}

    return NextResponse.json({
      success: true,
      zyteConfigured: summary.zyteConfigured,
      zyteEmail: summary.zyteEmail,
      zyteOrganizationId: summary.zyteOrganizationId,
      zyteApiKeyMasked: summary.zyteApiKeyMasked,
      projects,
    })
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || "Failed to fetch Zyte settings" },
      { status: 500 }
    )
  }
}

export async function POST(req: NextRequest) {
  try {
    const { error } = await requireApiPermission(Permissions.INTEGRATION_MANAGE)
    if (error) return error

    const body = await req.json()
    const { email, password, apiKey } = body

    let loginResult: any = null
    let projects: any[] = []

    // 1. If email and password provided, perform Descope authentication
    if (email && email.trim() && password && password.trim()) {
      loginResult = await ZyteScrapyCloudClient.login(email, password)
      if (!loginResult.success) {
        return NextResponse.json(
          { success: false, error: loginResult.error || "Failed to authenticate with Zyte credentials." },
          { status: 400 }
        )
      }
    }

    // 2. If apiKey provided, save it
    if (apiKey !== undefined && apiKey !== null) {
      if (apiKey === "") {
        await SettingsService.delete("ZYTE_API_KEY")
      } else {
        await SettingsService.set("ZYTE_API_KEY", apiKey.trim(), true)
      }
    }

    // Auto-sync all projects and spiders from Zyte into local platform
    try {
      const { ZyteSyncService } = await import("@/lib/zyte/sync")
      await ZyteSyncService.syncAllProjectsAndSpiders()
      const pData = await ZyteScrapyCloudClient.listProjectsV2()
      projects = pData.results
    } catch {}

    try {
      revalidatePath("/integrations/zyte")
      revalidatePath("/projects")
      revalidatePath("/settings")
    } catch {}

    const summary = await SettingsService.getPublicSummary()
    return NextResponse.json({
      success: true,
      message: "Zyte Scrapy Cloud credentials saved and authenticated successfully.",
      zyteConfigured: summary.zyteConfigured,
      zyteEmail: summary.zyteEmail,
      zyteOrganizationId: summary.zyteOrganizationId,
      zyteApiKeyMasked: summary.zyteApiKeyMasked,
      projects,
    })
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || "Failed to save Zyte settings" },
      { status: 500 }
    )
  }
}
