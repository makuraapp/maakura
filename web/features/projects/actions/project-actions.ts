"use server"

import { revalidatePath } from "next/cache"
import { db } from "@/lib/prisma"
import { requireActionPermission } from "@/lib/action-auth"
import { Permissions } from "@/lib/rbac"
import { createProjectSchema, updateProjectSchema } from "../schemas/project-schema"
import { generateDeployToken } from "@/lib/tokens"
import type { ProjectNotificationSettings, NotificationEvent } from "@/lib/notifications/types"

function parseRepositoryUrl(url?: string | null): {
  provider: string | null
  owner: string | null
  name: string | null
} {
  if (!url) return { provider: null, owner: null, name: null }
  try {
    const parsed = new URL(url)
    const hostname = parsed.hostname.toLowerCase()
    let provider = "custom"
    if (hostname.includes("github.com")) provider = "github"
    else if (hostname.includes("gitlab.com")) provider = "gitlab"
    else if (hostname.includes("gitea")) provider = "gitea"

    const segments = parsed.pathname.replace(/^\/|\/$/g, "").split("/")
    if (segments.length >= 2) {
      const owner = segments[0]
      const name = segments[1].replace(/\.git$/, "")
      return { provider, owner, name }
    }
    return { provider, owner: null, name: null }
  } catch {
    return { provider: null, owner: null, name: null }
  }
}

import { ZyteScrapyCloudClient } from "@/lib/zyte/client"

export async function createProjectAction(data: {
  name: string
  description?: string | null
  repositoryUrl?: string | null
  githubRepositoryId?: string | null
  branch?: string
  autoDeploy?: boolean
  provider?: string
  zyteProjectId?: string | null
  selectedCrawlers?: { name: string; spiderName: string; path: string }[]
}) {
  try {
    const { error, session } = await requireActionPermission(Permissions.PROJECT_CREATE)
    if (error) return { success: false, error }

    const userId = session?.user?.id || null
    const validated = createProjectSchema.parse(data)

    // Check if project name exists
    const existing = await db.sql<{ id: string }>`
      SELECT id FROM projects WHERE name = ${validated.name} LIMIT 1
    `
    if (existing.length > 0) {
      return { success: false, error: `Project with name "${validated.name}" already exists` }
    }

    const id = crypto.randomUUID()
    const repoInfo = parseRepositoryUrl(validated.repositoryUrl)
    const tokenInfo = generateDeployToken()
    const branch = data.branch || "main"
    const autoDeploy = data.autoDeploy !== undefined ? data.autoDeploy : true
    const githubRepositoryId = data.githubRepositoryId || null
    const provider = data.provider || (data.zyteProjectId ? "zyte" : "github")
    const zyteProjectId = data.zyteProjectId || null

    const inserted = await db.sql<{ id: string; name: string }>`
      INSERT INTO projects (
        id,
        name,
        description,
        github_repository_id,
        provider,
        zyte_project_id,
        branch,
        auto_deploy,
        repository_url,
        repository_provider,
        repository_owner,
        repository_name,
        deploy_token_hash,
        deploy_token_prefix,
        deploy_token_created_at,
        created_by,
        created_at,
        updated_at
      )
      VALUES (
        ${id}::uuid,
        ${validated.name},
        ${validated.description || null},
        ${githubRepositoryId}::uuid,
        ${provider},
        ${zyteProjectId},
        ${branch},
        ${autoDeploy},
        ${validated.repositoryUrl || null},
        ${repoInfo.provider},
        ${repoInfo.owner},
        ${repoInfo.name},
        ${tokenInfo.tokenHash},
        ${tokenInfo.tokenPrefix},
        NOW(),
        ${userId}::uuid,
        NOW(),
        NOW()
      )
      RETURNING id, name
    `

    // If Zyte project, auto-discover and import spiders from Zyte Scrapy Cloud
    if (provider === "zyte" && zyteProjectId) {
      try {
        const spiders = await ZyteScrapyCloudClient.listSpiders(zyteProjectId)
        for (const sp of spiders) {
          const spiderId = crypto.randomUUID()
          const spiderName = sp.name || sp.id
          await db.sql`
            INSERT INTO crawlers (id, project_id, name, spider_name, path, enabled, created_at, updated_at)
            VALUES (${spiderId}::uuid, ${id}::uuid, ${spiderName}, ${spiderName}, ${'zyte://' + spiderName}, true, NOW(), NOW())
            ON CONFLICT (project_id, spider_name) DO NOTHING
          `
        }
      } catch (zyteErr) {
        console.warn("Failed to auto-import Zyte spiders on project creation:", zyteErr)
      }
    }

    // If initial crawlers were selected, insert them
    if (Array.isArray(data.selectedCrawlers) && data.selectedCrawlers.length > 0) {
      for (const crawler of data.selectedCrawlers) {
        const crawlerId = crypto.randomUUID()
        await db.sql`
          INSERT INTO crawlers (id, project_id, name, spider_name, path, enabled, created_at, updated_at)
          VALUES (${crawlerId}::uuid, ${id}::uuid, ${crawler.name}, ${crawler.spiderName}, ${crawler.path}, true, NOW(), NOW())
          ON CONFLICT (project_id, path) DO UPDATE
          SET name = EXCLUDED.name, spider_name = EXCLUDED.spider_name, enabled = true, updated_at = NOW()
        `
      }

      // Automatically enqueue initial worker builds for selected crawlers
      if (githubRepositoryId && autoDeploy) {
        try {
          const { deployProjectCrawlersAction } = await import("@/features/crawlers/actions/crawler-actions")
          await deployProjectCrawlersAction(id, branch)
        } catch (deployErr) {
          console.error("Initial deployment queueing error on project creation:", deployErr)
        }
      }
    }

    try {
      revalidatePath("/projects")
      revalidatePath("/")
    } catch { }

    return {
      success: true,
      data: inserted[0],
      initialDeployToken: tokenInfo.rawToken,
    }
  } catch (err: any) {
    console.error("createProjectAction error:", err)
    return { success: false, error: err.message || "Failed to create project" }
  }
}

export async function updateProjectAction(
  id: string,
  data: {
    name?: string
    description?: string | null
    repositoryUrl?: string | null
    githubRepositoryId?: string | null
    branch?: string
    autoDeploy?: boolean
    provider?: string
    zyteProjectId?: string | null
  }
) {
  try {
    const { error } = await requireActionPermission(Permissions.PROJECT_UPDATE, id)
    if (error) return { success: false, error }

    const validated = updateProjectSchema.parse(data)

    if (validated.name) {
      const existing = await db.sql<{ id: string }>`
        SELECT id FROM projects WHERE name = ${validated.name} AND id != ${id}::uuid LIMIT 1
      `
      if (existing.length > 0) {
        return { success: false, error: `Project name "${validated.name}" is already taken` }
      }
    }

    const repoInfo = validated.repositoryUrl !== undefined
      ? parseRepositoryUrl(validated.repositoryUrl)
      : null

    const updated = await db.sql<{ id: string; name: string }>`
      UPDATE projects
      SET
        name = COALESCE(${validated.name || null}, name),
        description = CASE WHEN ${validated.description !== undefined} THEN ${validated.description || null} ELSE description END,
        github_repository_id = CASE WHEN ${data.githubRepositoryId !== undefined} THEN ${data.githubRepositoryId ? data.githubRepositoryId : null}::uuid ELSE github_repository_id END,
        provider = CASE WHEN ${data.provider !== undefined} THEN ${data.provider} ELSE provider END,
        zyte_project_id = CASE WHEN ${data.zyteProjectId !== undefined} THEN ${data.zyteProjectId || null} ELSE zyte_project_id END,
        branch = COALESCE(${data.branch || null}, branch),
        auto_deploy = CASE WHEN ${data.autoDeploy !== undefined} THEN ${data.autoDeploy} ELSE auto_deploy END,
        repository_url = CASE WHEN ${validated.repositoryUrl !== undefined} THEN ${validated.repositoryUrl || null} ELSE repository_url END,
        repository_provider = CASE WHEN ${repoInfo !== null} THEN ${repoInfo?.provider || null} ELSE repository_provider END,
        repository_owner = CASE WHEN ${repoInfo !== null} THEN ${repoInfo?.owner || null} ELSE repository_owner END,
        repository_name = CASE WHEN ${repoInfo !== null} THEN ${repoInfo?.name || null} ELSE repository_name END,
        updated_at = NOW()
      WHERE id = ${id}::uuid
      RETURNING id, name
    `

    try {
      revalidatePath(`/projects/${id}`)
      revalidatePath(`/projects/${id}/settings`)
      revalidatePath(`/projects/${id}/crawlers`)
      revalidatePath("/projects")
      revalidatePath("/")
    } catch { }
    return { success: true, data: updated[0] }
  } catch (err: any) {
    console.error("updateProjectAction error:", err)
    return { success: false, error: err.message || "Failed to update project" }
  }
}

export async function deleteProjectAction(id: string) {
  try {
    const { error } = await requireActionPermission(Permissions.PROJECT_DELETE, id)
    if (error) return { success: false, error }

    await db.sql`
      DELETE FROM projects WHERE id = ${id}::uuid
    `
    try {
      revalidatePath("/projects")
      revalidatePath("/")
    } catch { }
    return { success: true }
  } catch (err: any) {
    console.error("deleteProjectAction error:", err)
    return { success: false, error: err.message || "Failed to delete project" }
  }
}

export async function generateDeployTokenAction(projectId: string) {
  try {
    const { error } = await requireActionPermission(Permissions.PROJECT_UPDATE, projectId)
    if (error) return { success: false, error }

    const tokenInfo = generateDeployToken()

    await db.sql`
      UPDATE projects
      SET
        deploy_token_hash = ${tokenInfo.tokenHash},
        deploy_token_prefix = ${tokenInfo.tokenPrefix},
        deploy_token_created_at = NOW(),
        updated_at = NOW()
      WHERE id = ${projectId}::uuid
    `

    try {
      revalidatePath(`/projects/${projectId}`)
      revalidatePath(`/projects/${projectId}/settings`)
    } catch { }

    return {
      success: true,
      rawToken: tokenInfo.rawToken,
      tokenPrefix: tokenInfo.tokenPrefix,
    }
  } catch (err: any) {
    console.error("generateDeployTokenAction error:", err)
    return { success: false, error: err.message || "Failed to generate deploy token" }
  }
}

export async function revokeDeployTokenAction(projectId: string) {
  try {
    const { error } = await requireActionPermission(Permissions.PROJECT_UPDATE, projectId)
    if (error) return { success: false, error }

    await db.sql`
      UPDATE projects
      SET
        deploy_token_hash = NULL,
        deploy_token_prefix = NULL,
        deploy_token_created_at = NULL,
        updated_at = NOW()
      WHERE id = ${projectId}::uuid
    `

    try {
      revalidatePath(`/projects/${projectId}`)
      revalidatePath(`/projects/${projectId}/settings`)
    } catch { }

    return { success: true }
  } catch (err: any) {
    console.error("revokeDeployTokenAction error:", err)
    return { success: false, error: err.message || "Failed to revoke deploy token" }
  }
}

export async function getProjectCrawlersAction(projectId: string) {
  try {
    const { error } = await requireActionPermission(Permissions.PROJECT_VIEW, projectId)
    if (error) return { success: false, error }

    const rows = await db.sql<{ id: string; name: string; spiderName: string; path: string; enabled: boolean }>`
      SELECT id, name, spider_name as "spiderName", path, enabled
      FROM crawlers
      WHERE project_id = ${projectId}::uuid
      ORDER BY name ASC
    `
    return { success: true, crawlers: rows }
  } catch (err: any) {
    console.error("getProjectCrawlersAction error:", err)
    return { success: false, error: err.message || "Failed to load crawlers", crawlers: [] }
  }
}

export async function getProjectNotificationSettingsAction(projectId: string) {
  try {
    const { error } = await requireActionPermission(Permissions.PROJECT_VIEW, projectId)
    if (error) return { success: false, error }

    const rows = await db.sql<{
      enabled: boolean
      channels: string[]
      events: string[]
      spiders: string[]
      email_recipients: string[]
      telegram_chat_ids: string[]
      spider_events: Record<string, string[]>
    }>`
      SELECT
        enabled,
        channels,
        events,
        spiders,
        email_recipients,
        telegram_chat_ids,
        spider_events
      FROM project_notifications
      WHERE project_id = ${projectId}::uuid
      LIMIT 1
    `
    if (rows.length === 0) {
      return {
        success: true,
        settings: {
          enabled: false,
          channels: [],
          events: [],
          spiders: [],
          spiderEvents: {},
          emailRecipients: [],
          telegramChatIds: [],
        },
      }
    }
    const r = rows[0]
    let spiderEvents: Record<string, NotificationEvent[]> =
      r.spider_events && typeof r.spider_events === "object" && !Array.isArray(r.spider_events)
        ? (r.spider_events as Record<string, NotificationEvent[]>)
        : {}

    // Backward compatibility fallback for legacy settings
    if (Object.keys(spiderEvents).length === 0 && Array.isArray(r.spiders) && r.spiders.length > 0) {
      const legacyEvents = (Array.isArray(r.events) ? r.events : []) as NotificationEvent[]
      spiderEvents = {}
      for (const s of r.spiders) {
        spiderEvents[s] = legacyEvents
      }
    }

    const settings: ProjectNotificationSettings = {
      enabled: Boolean(r.enabled),
      channels: (r.channels as any) || [],
      events: (r.events as any) || [],
      spiders: (r.spiders as any) || Object.keys(spiderEvents),
      spiderEvents,
      emailRecipients: (r.email_recipients as any) || [],
      telegramChatIds: (r.telegram_chat_ids as any) || [],
    }

    return {
      success: true,
      settings,
    }
  } catch (err: any) {
    console.error("getProjectNotificationSettingsAction error:", err)
    return { success: false, error: err.message || "Failed to load notification settings", settings: null }
  }
}

export async function saveProjectNotificationSettingsAction(
  projectId: string,
  data: {
    enabled: boolean
    channels: string[]
    events: string[]
    spiders?: string[]
    spiderEvents?: Record<string, string[]>
    emailRecipients?: string[]
    telegramChatIds?: string[]
  }
) {
  try {
    const { error } = await requireActionPermission(Permissions.PROJECT_UPDATE, projectId)
    if (error) return { success: false, error }

    const spiderEvents = data.spiderEvents || {}
    const spiderKeys = data.spiders && data.spiders.length > 0 ? data.spiders : Object.keys(spiderEvents)

    // Aggregate unique events across all spiders + project-level events
    const allEventsSet = new Set<string>(data.events || [])
    for (const evList of Object.values(spiderEvents)) {
      if (Array.isArray(evList)) {
        for (const ev of evList) {
          allEventsSet.add(ev)
        }
      }
    }
    const aggregatedEvents = Array.from(allEventsSet)

    await db.sql`
      INSERT INTO project_notifications (
        project_id,
        enabled,
        channels,
        events,
        spiders,
        email_recipients,
        telegram_chat_ids,
        spider_events,
        created_at,
        updated_at
      ) VALUES (
        ${projectId}::uuid,
        ${data.enabled},
        ${JSON.stringify(data.channels || [])}::jsonb,
        ${JSON.stringify(aggregatedEvents)}::jsonb,
        ${JSON.stringify(spiderKeys)}::jsonb,
        ${JSON.stringify(data.emailRecipients || [])}::jsonb,
        ${JSON.stringify(data.telegramChatIds || [])}::jsonb,
        ${JSON.stringify(spiderEvents)}::jsonb,
        NOW(),
        NOW()
      )
      ON CONFLICT (project_id) DO UPDATE SET
        enabled = EXCLUDED.enabled,
        channels = EXCLUDED.channels,
        events = EXCLUDED.events,
        spiders = EXCLUDED.spiders,
        email_recipients = EXCLUDED.email_recipients,
        telegram_chat_ids = EXCLUDED.telegram_chat_ids,
        spider_events = EXCLUDED.spider_events,
        updated_at = NOW()
    `

    try {
      revalidatePath(`/projects/${projectId}/notifications`)
      revalidatePath(`/projects/${projectId}/settings`)
    } catch { }

    return { success: true }
  } catch (err: any) {
    console.error("saveProjectNotificationSettingsAction error:", err)
    return { success: false, error: err.message || "Failed to save notification settings" }
  }
}

export async function testProjectNotificationAction(
  projectId: string,
  channel: "email" | "telegram"
) {
  try {
    const { error } = await requireActionPermission(Permissions.PROJECT_VIEW, projectId)
    if (error) return { success: false, error }

    const { dispatchTestNotification } = await import("@/lib/notifications/dispatcher")
    const result = await dispatchTestNotification(projectId, channel)
    return result.success
      ? { success: true, message: result.message }
      : { success: false, error: result.message }
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to dispatch test notification" }
  }
}
