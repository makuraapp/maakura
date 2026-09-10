import { NextRequest, NextResponse } from "next/server"
import { db } from "@/lib/prisma"
import { ZyteScrapyCloudClient } from "@/lib/zyte/client"
import { revalidatePath } from "next/cache"
import { requireApiPermission } from "@/lib/api-auth"
import { Permissions } from "@/lib/rbac"

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: projectId } = await params
    const { error } = await requireApiPermission(Permissions.DEPLOYMENT_CREATE, projectId)
    if (error) return error

    const projectRows = await db.sql<{
      id: string
      name: string
      provider: string
      zyte_project_id: string | null
    }>`
      SELECT id, name, provider, zyte_project_id
      FROM projects
      WHERE id = ${projectId}::uuid
      LIMIT 1
    `

    if (projectRows.length === 0) {
      return NextResponse.json(
        { success: false, error: "Project not found" },
        { status: 404 }
      )
    }

    const project = projectRows[0]
    if (project.provider !== "zyte" || !project.zyte_project_id) {
      return NextResponse.json(
        { success: false, error: "This project is not configured with Zyte Scrapy Cloud" },
        { status: 400 }
      )
    }

    // Fetch spiders from Zyte Scrapy Cloud
    const spiders = await ZyteScrapyCloudClient.listSpiders(project.zyte_project_id)

    const syncedSpiders: Array<{ id: string; name: string; spider_name: string }> = []

    for (const spider of spiders) {
      const spiderId = crypto.randomUUID()
      const spiderName = spider.name || spider.id
      const spiderPath = `zyte://${spiderName}`

      const inserted = await db.sql<{ id: string; name: string; spider_name: string }>`
        INSERT INTO crawlers (
          id,
          project_id,
          name,
          spider_name,
          path,
          enabled,
          created_at,
          updated_at
        )
        VALUES (
          ${spiderId}::uuid,
          ${projectId}::uuid,
          ${spiderName},
          ${spiderName},
          ${spiderPath},
          true,
          NOW(),
          NOW()
        )
        ON CONFLICT (project_id, spider_name) DO UPDATE
        SET
          name = EXCLUDED.name,
          path = EXCLUDED.path,
          enabled = true,
          updated_at = NOW()
        RETURNING id, name, spider_name
      `
      if (inserted.length > 0) {
        syncedSpiders.push(inserted[0])
      }
    }

    try {
      revalidatePath(`/projects/${projectId}`)
      revalidatePath(`/projects/${projectId}/spiders`)
    } catch {}

    return NextResponse.json({
      success: true,
      count: syncedSpiders.length,
      spiders: syncedSpiders,
    })
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || "Failed to sync Zyte spiders" },
      { status: 500 }
    )
  }
}
