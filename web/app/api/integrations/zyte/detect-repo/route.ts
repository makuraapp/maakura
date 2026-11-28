import { NextRequest, NextResponse } from "next/server"
import { ZyteScrapyCloudClient } from "@/lib/zyte/client"
import { db } from "@/lib/prisma"
import { requireApiPermission } from "@/lib/api-auth"
import { Permissions } from "@/lib/rbac"

export async function GET(req: NextRequest) {
  try {
    const { error } = await requireApiPermission(Permissions.PROJECT_CREATE)
    if (error) return error

    const { searchParams } = new URL(req.url)
    const zyteProjectId = searchParams.get("projectId") || searchParams.get("zyteProjectId")

    if (!zyteProjectId) {
      return NextResponse.json(
        { success: false, error: "projectId query parameter is required" },
        { status: 400 }
      )
    }

    const detected = await ZyteScrapyCloudClient.getProjectGithubIntegration(zyteProjectId)

    if (!detected) {
      return NextResponse.json({
        success: true,
        detected: false,
        error: `No GitHub repository found connected to Zyte project #${zyteProjectId}.`,
      })
    }

    // Check if this repository is connected in Maakura
    const repoRow = (
      await db.sql<{ id: string; full_name: string; name: string; default_branch: string }>`
        SELECT id, full_name, name, default_branch FROM github_repositories
        WHERE LOWER(full_name) = LOWER(${detected.fullName})
           OR LOWER(name) = LOWER(${detected.repo})
        LIMIT 1
      `
    )[0]

    return NextResponse.json({
      success: true,
      detected: true,
      zyteRepository: detected.fullName,
      branch: detected.branch || detected.defaultBranch || "main",
      isPlatformConnected: Boolean(repoRow),
      connectedRepositoryId: repoRow?.id || null,
      connectedRepositoryFullName: repoRow?.full_name || null,
      error: !repoRow
        ? `Zyte project #${zyteProjectId} is linked to "${detected.fullName}", but this repository is not connected to Maakura. Please install the GitHub App for "${detected.fullName}" in Settings -> GitHub.`
        : null,
    })
  } catch (err: any) {
    console.error("Detect Zyte repo error:", err)
    return NextResponse.json(
      { success: false, error: err.message || "Failed to detect repository from Zyte" },
      { status: 500 }
    )
  }
}
