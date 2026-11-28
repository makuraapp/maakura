import { db } from "@/lib/prisma"
import { generateDeployToken } from "@/lib/tokens"
import { ZyteScrapyCloudClient } from "./client"
import { revalidatePath } from "next/cache"

export class ZyteSyncService {
  /**
   * Import or synchronize selected Zyte projects and their spiders into the platform database
   */
  static async syncSelectedProjects(zyteProjectIds: string[]): Promise<{
    success: boolean
    projectsCount: number
    spidersCount: number
    projects: Array<{ id: string; name: string; zyteProjectId: string; spidersCount: number }>
    error?: string
  }> {
    try {
      if (!zyteProjectIds || zyteProjectIds.length === 0) {
        return { success: true, projectsCount: 0, spidersCount: 0, projects: [] }
      }

      const v2Data = await ZyteScrapyCloudClient.listProjectsV2()
      const allZyteProjects = v2Data.results || []
      const targetProjects = allZyteProjects.filter((p) =>
        zyteProjectIds.includes(String(p.id))
      )

      let totalSpidersSynced = 0
      const syncedProjects: Array<{ id: string; name: string; zyteProjectId: string; spidersCount: number }> = []

      for (const zp of targetProjects) {
        const zyteIdStr = String(zp.id)
        const projName = zp.name || `Zyte Project ${zp.id}`
        const projDesc = zp.organization_name
          ? `Imported from Zyte Scrapy Cloud (${zp.organization_name})`
          : "Imported from Zyte Scrapy Cloud"

        // Check if project exists by zyte_project_id
        let projectRow = (await db.sql<{ id: string; name: string }>`
          SELECT id, name FROM projects WHERE zyte_project_id = ${zyteIdStr} LIMIT 1
        `)[0]

        if (!projectRow) {
          projectRow = (await db.sql<{ id: string; name: string }>`
            SELECT id, name FROM projects WHERE name = ${projName} LIMIT 1
          `)[0]
        }

        let projectId: string
        if (projectRow) {
          projectId = projectRow.id
          await db.sql`
            UPDATE projects
            SET provider = 'zyte', zyte_project_id = ${zyteIdStr}, updated_at = NOW()
            WHERE id = ${projectId}::uuid
          `
        } else {
          projectId = crypto.randomUUID()
          const tokenInfo = generateDeployToken()
          await db.sql`
            INSERT INTO projects (
              id,
              name,
              description,
              provider,
              zyte_project_id,
              branch,
              auto_deploy,
              deploy_token_hash,
              deploy_token_prefix,
              deploy_token_created_at,
              created_at,
              updated_at
            )
            VALUES (
              ${projectId}::uuid,
              ${projName},
              ${projDesc},
              'zyte',
              ${zyteIdStr},
              'main',
              false,
              ${tokenInfo.tokenHash},
              ${tokenInfo.tokenPrefix},
              NOW(),
              NOW(),
              NOW()
            )
          `
        }

        // Sync spiders for this project
        let projectSpidersCount = 0
        try {
          const spiders = await ZyteScrapyCloudClient.listSpiders(zyteIdStr)
          for (const sp of spiders) {
            const spiderName = sp.name || sp.id
            const spiderId = crypto.randomUUID()
            await db.sql`
              INSERT INTO crawlers (id, project_id, name, spider_name, path, enabled, created_at, updated_at)
              VALUES (${spiderId}::uuid, ${projectId}::uuid, ${spiderName}, ${spiderName}, ${'zyte://' + spiderName}, true, NOW(), NOW())
              ON CONFLICT (project_id, spider_name) DO UPDATE
              SET name = EXCLUDED.name, enabled = true, updated_at = NOW()
            `
            projectSpidersCount++
            totalSpidersSynced++
          }
        } catch (spiderErr) {
          console.warn(`Could not fetch spiders for Zyte project ${zyteIdStr}:`, spiderErr)
        }

        syncedProjects.push({
          id: projectId,
          name: projName,
          zyteProjectId: zyteIdStr,
          spidersCount: projectSpidersCount,
        })
      }

      try {
        revalidatePath("/projects")
        revalidatePath("/integrations/zyte")
        revalidatePath("/")
      } catch {}

      return {
        success: true,
        projectsCount: syncedProjects.length,
        spidersCount: totalSpidersSynced,
        projects: syncedProjects,
      }
    } catch (err: any) {
      console.error("syncSelectedProjects error:", err)
      return {
        success: false,
        projectsCount: 0,
        spidersCount: 0,
        projects: [],
        error: err.message || "Failed to import selected Zyte projects",
      }
    }
  }

  /**
   * Re-sync spiders for a specific project from Zyte Scrapy Cloud
   */
  static async syncProjectSpiders(projectId: string): Promise<{
    success: boolean
    spidersCount: number
    error?: string
  }> {
    try {
      const project = (await db.sql<{ id: string; zyte_project_id: string }>`
        SELECT id, zyte_project_id FROM projects WHERE id = ${projectId}::uuid LIMIT 1
      `)[0]

      if (!project || !project.zyte_project_id) {
        return { success: false, spidersCount: 0, error: "Project is not linked to Zyte Scrapy Cloud" }
      }

      const spiders = await ZyteScrapyCloudClient.listSpiders(project.zyte_project_id)
      let count = 0
      for (const sp of spiders) {
        const spiderName = sp.name || sp.id
        const spiderId = crypto.randomUUID()
        await db.sql`
          INSERT INTO crawlers (id, project_id, name, spider_name, path, enabled, created_at, updated_at)
          VALUES (${spiderId}::uuid, ${projectId}::uuid, ${spiderName}, ${spiderName}, ${'zyte://' + spiderName}, true, NOW(), NOW())
          ON CONFLICT (project_id, spider_name) DO UPDATE
          SET name = EXCLUDED.name, enabled = true, updated_at = NOW()
        `
        count++
      }

      try {
        revalidatePath(`/projects/${projectId}`)
        revalidatePath(`/projects/${projectId}/spiders`)
        revalidatePath("/integrations/zyte")
      } catch {}

      return { success: true, spidersCount: count }
    } catch (err: any) {
      return { success: false, spidersCount: 0, error: err.message || "Failed to resync spiders from Zyte" }
    }
  }

  /**
   * Automatically import or synchronize all Zyte projects
   */
  static async syncAllProjectsAndSpiders() {
    try {
      const v2Data = await ZyteScrapyCloudClient.listProjectsV2()
      const zyteProjects = v2Data.results || []
      const ids = zyteProjects.map((p) => String(p.id))
      return await this.syncSelectedProjects(ids)
    } catch (err: any) {
      return {
        success: false,
        projectsCount: 0,
        spidersCount: 0,
        projects: [],
        error: err.message || "Failed to list Zyte projects",
      }
    }
  }
}

export * from "./migration"

