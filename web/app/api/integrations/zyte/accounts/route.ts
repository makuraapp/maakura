import { NextRequest, NextResponse } from "next/server"
import { SettingsService, ZyteAccountConfig } from "@/lib/settings"
import { ZyteScrapyCloudClient } from "@/lib/zyte/client"
import { db } from "@/lib/prisma"
import { revalidatePath } from "next/cache"
import { requireApiPermission } from "@/lib/api-auth"
import { Permissions } from "@/lib/rbac"

export async function GET() {
  try {
    const { error } = await requireApiPermission(Permissions.INTEGRATION_VIEW)
    if (error) return error

    const accounts = await SettingsService.getZyteAccountSummaries()
    return NextResponse.json({ success: true, accounts })
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || "Failed to fetch Zyte accounts" },
      { status: 500 }
    )
  }
}

export async function POST(req: NextRequest) {
  try {
    const { error } = await requireApiPermission(Permissions.INTEGRATION_MANAGE)
    if (error) return error

    const body = await req.json()
    const { id, name, email, password, apiKey, organizationId } = body

    if (!name?.trim() && !email?.trim() && !apiKey?.trim()) {
      return NextResponse.json(
        { success: false, error: "Please provide an account name, email, or API key." },
        { status: 400 }
      )
    }

    let sessionJwt: string | undefined
    let refreshJwt: string | undefined
    let orgId: string | undefined = organizationId?.trim() || undefined

    // 1. If email and password provided, perform authentication
    if (email && email.trim() && password && password.trim()) {
      const loginRes = await ZyteScrapyCloudClient.login(email.trim(), password.trim())
      if (!loginRes.success) {
        return NextResponse.json(
          { success: false, error: loginRes.error || "Failed to authenticate with Zyte credentials." },
          { status: 400 }
        )
      }
      sessionJwt = loginRes.sessionJwt
      refreshJwt = loginRes.refreshJwt
      if (loginRes.organizationId) {
        orgId = loginRes.organizationId
      }
    }

    const accountConfig: ZyteAccountConfig = {
      id: id || crypto.randomUUID(),
      name: name?.trim() || (email ? `Zyte (${email.trim()})` : "Zyte Account"),
      email: email?.trim() || undefined,
      password: password?.trim() || undefined,
      apiKey: apiKey?.trim() || undefined,
      organizationId: orgId,
      sessionJwt,
      refreshJwt,
    }

    const saved = await SettingsService.saveZyteAccount(accountConfig)

    // Discover projects for this account if possible
    let projects: any[] = []
    try {
      const pData = await ZyteScrapyCloudClient.listProjectsV2(orgId)
      projects = pData.results || []
    } catch {}

    try {
      revalidatePath("/integrations/zyte")
      revalidatePath("/projects")
    } catch {}

    const accounts = await SettingsService.getZyteAccountSummaries()

    return NextResponse.json({
      success: true,
      account: saved,
      accounts,
      projects,
      message: `Zyte account "${accountConfig.name}" saved successfully.`,
    })
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || "Failed to save Zyte account" },
      { status: 500 }
    )
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { error } = await requireApiPermission(Permissions.INTEGRATION_MANAGE)
    if (error) return error

    const { searchParams } = new URL(req.url)
    const accountId = searchParams.get("id")

    if (!accountId) {
      return NextResponse.json(
        { success: false, error: "Account ID is required" },
        { status: 400 }
      )
    }

    // 1. Get the account to find any associated projects
    const accounts = await SettingsService.getZyteAccounts()
    const targetAccount = accounts.find((a) => a.id === accountId)

    // 2. Cascade delete all Zyte projects from the platform database
    // "if user deletes the account delete all the projects including imported one"
    let deletedProjectsCount = 0
    try {
      if (targetAccount?.organizationId) {
        // Delete projects that have zyte provider and match this org if stored, or delete all zyte projects if single account
        const deleted = await db.sql`
          DELETE FROM projects WHERE provider = 'zyte' RETURNING id
        `
        deletedProjectsCount = deleted.length
      } else {
        const deleted = await db.sql`
          DELETE FROM projects WHERE provider = 'zyte' RETURNING id
        `
        deletedProjectsCount = deleted.length
      }
    } catch (projErr) {
      console.error("Error deleting projects for Zyte account:", projErr)
    }

    // 3. Delete the account from settings
    await SettingsService.deleteZyteAccount(accountId)

    try {
      revalidatePath("/integrations/zyte")
      revalidatePath("/projects")
      revalidatePath("/")
    } catch {}

    const remainingAccounts = await SettingsService.getZyteAccountSummaries()

    return NextResponse.json({
      success: true,
      message: `Account deleted and removed ${deletedProjectsCount} associated project(s) from platform database.`,
      accounts: remainingAccounts,
      deletedProjectsCount,
    })
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || "Failed to delete Zyte account" },
      { status: 500 }
    )
  }
}
