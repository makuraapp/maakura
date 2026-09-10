import { db } from "@/lib/prisma"
import { SettingsService } from "@/lib/settings"
import { sendSmtpEmail, sendTelegramMessage } from "./senders"
import { buildEmailMessage, buildTelegramMessage, isPublicTelegramUrl, type NotificationContext } from "./formatters"
import { buildTemplateContext, renderTemplate } from "./templates"
import type { NotificationEvent } from "./types"

function formatDuration(startedAt?: Date | string | null, finishedAt?: Date | string | null): string | null {
  if (!startedAt || !finishedAt) return null
  const s = new Date(startedAt).getTime()
  const f = new Date(finishedAt).getTime()
  const secs = Math.max(0, Math.floor((f - s) / 1000))
  if (secs < 60) return `${secs}s`
  const mins = Math.floor(secs / 60)
  const remainingSecs = secs % 60
  return `${mins}m ${remainingSecs}s`
}

interface ProjectNotificationRow {
  project_id: string
  enabled: boolean
  channels: string[]
  events: string[]
  spiders: string[]
  email_recipients: string[]
  telegram_chat_ids: string[]
  spider_events?: Record<string, string[]>
}

async function loadProjectRow(projectId: string): Promise<ProjectNotificationRow | null> {
  const rows = await db.sql<any>`
    SELECT project_id, enabled, channels, events, spiders, email_recipients, telegram_chat_ids, spider_events
    FROM project_notifications
    WHERE project_id = ${projectId}::uuid
    LIMIT 1
  `
  if (rows.length === 0) return null
  const raw = rows[0]
  const parseJsonArray = (v: any): string[] => {
    if (Array.isArray(v)) return v
    if (typeof v === "string") { try { return JSON.parse(v) } catch { return [] } }
    return []
  }
  const parseJsonObject = (v: any): Record<string, string[]> => {
    if (v && typeof v === "object" && !Array.isArray(v)) return v
    if (typeof v === "string") { try { return JSON.parse(v) } catch { return {} } }
    return {}
  }
  return {
    project_id: raw.project_id,
    enabled: Boolean(raw.enabled),
    channels: parseJsonArray(raw.channels),
    events: parseJsonArray(raw.events),
    spiders: parseJsonArray(raw.spiders),
    email_recipients: parseJsonArray(raw.email_recipients),
    telegram_chat_ids: parseJsonArray(raw.telegram_chat_ids),
    spider_events: parseJsonObject(raw.spider_events),
  }
}

interface RunDispatchOptions {
  channelFilter?: "email" | "telegram" | null
  skipEventFilter?: boolean
  skipEnabled?: boolean
}

interface RunDispatchResult {
  attempted: boolean
  sent: string[]
  errors: string[]
}

async function runDispatch(
  row: ProjectNotificationRow,
  event: NotificationEvent,
  context: NotificationContext,
  spiderId: string | null | undefined,
  options: RunDispatchOptions = {}
): Promise<RunDispatchResult> {
  const result: RunDispatchResult = { attempted: false, sent: [], errors: [] }

  if (!options.skipEnabled && !row.enabled) return result

  if (!options.skipEventFilter) {
    const rawSpiderEvents = row.spider_events
    const spiderEvents: Record<string, string[]> =
      rawSpiderEvents && typeof rawSpiderEvents === "object" && !Array.isArray(rawSpiderEvents)
        ? (rawSpiderEvents as Record<string, string[]>)
        : {}

    const configuredSpiderKeys = Object.keys(spiderEvents)
    const hasPerSpiderConfig = configuredSpiderKeys.length > 0

    if (context.entityType === "run" || context.entityType === "qa") {
      if (hasPerSpiderConfig) {
        const matchedKey = configuredSpiderKeys.find((k) => {
          if (spiderId && (k === spiderId || k === String(spiderId))) return true
          if (context.spiderName && k.toLowerCase() === context.spiderName.toLowerCase()) return true
          return false
        })
        if (!matchedKey) return result
        const allowedEvents = Array.isArray(spiderEvents[matchedKey]) ? spiderEvents[matchedKey] : []
        if (!allowedEvents.includes(event)) return result
      } else {
        const events: string[] = Array.isArray(row.events) ? row.events : []
        if (!events.includes(event)) return result
        const spiders: string[] = Array.isArray(row.spiders) ? row.spiders : []
        if (spiders.length > 0) {
          let matches = false
          if (spiderId && (spiders.includes(spiderId) || spiders.includes(String(spiderId)))) matches = true
          if (context.spiderName && spiders.includes(context.spiderName)) matches = true
          if (!matches) return result
        }
      }
    } else if (context.entityType === "deployment") {
      let matched = false
      if (hasPerSpiderConfig && (spiderId || context.spiderName)) {
        const matchedKey = configuredSpiderKeys.find((k) => {
          if (spiderId && (k === spiderId || k === String(spiderId))) return true
          if (context.spiderName && k.toLowerCase() === context.spiderName.toLowerCase()) return true
          return false
        })
        if (matchedKey) {
          const allowedEvents = Array.isArray(spiderEvents[matchedKey]) ? spiderEvents[matchedKey] : []
          if (allowedEvents.includes(event)) matched = true
        }
      }
      const projectEvents: string[] = Array.isArray(row.events) ? row.events : []
      if (projectEvents.includes(event)) matched = true
      if (!matched) return result
    }
  }

  const [smtp, telegram, emailTemplates, telegramTemplates] = await Promise.all([
    SettingsService.getSmtpConfig(),
    SettingsService.getTelegramConfig(),
    SettingsService.getEmailTemplates(),
    SettingsService.getTelegramTemplates(),
  ])

  const channels: string[] = Array.isArray(row.channels) ? row.channels : []
  const wantEmail = (!options.channelFilter || options.channelFilter === "email") && channels.includes("email")
  const wantTelegram = (!options.channelFilter || options.channelFilter === "telegram") && channels.includes("telegram")

  result.attempted = true

  if (wantEmail) {
    if (!smtp || !smtp.host) {
      result.errors.push("Email channel selected but SMTP is not configured under Integrations")
    } else {
      const recipients =
        Array.isArray(row.email_recipients) && row.email_recipients.length > 0
          ? row.email_recipients
          : smtp.defaultRecipient
            ? [smtp.defaultRecipient]
            : smtp.fromAddress
              ? [smtp.fromAddress]
              : smtp.username
                ? [smtp.username]
                : []
      if (recipients.length === 0) {
        result.errors.push("No email recipient configured (set in Integrations → Email)")
      } else {
        try {
          const customTemplate = emailTemplates[event]
          let subject: string
          let html: string

          if (customTemplate && customTemplate.trim()) {
            const ctx = buildTemplateContext(context)
            const rendered = renderTemplate(customTemplate, ctx)
            const { eventMeta } = await import("./formatters")
            const meta = eventMeta(event)
            subject = `${meta.emoji} [${context.projectName || "MAAKURA"}] ${meta.title}${context.spiderName ? ` — ${context.spiderName}` : ""}`
            html = `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e5e7eb;border-radius:8px;background:#ffffff;white-space:pre-wrap;">${rendered}</div>`
          } else {
            const msg = buildEmailMessage(event, context)
            subject = msg.subject
            html = msg.html
          }

          await sendSmtpEmail(smtp, { recipients, subject, htmlBody: html })
          result.sent.push("email")
        } catch (err) {
          result.errors.push(`Email: ${err instanceof Error ? err.message : String(err)}`)
        }
      }
    }
  }

  if (wantTelegram) {
    if (!telegram || !telegram.botToken) {
      result.errors.push("Telegram channel selected but Telegram is not configured under Integrations")
    } else {
      const targetChatId =
        (telegram.chatId || (Array.isArray(telegram.chatIds) && telegram.chatIds[0]) || "").toString().trim()

      if (!targetChatId) {
        result.errors.push("No Telegram Chat ID configured under Integrations → Telegram")
      } else {
        try {
          const customTemplate = telegramTemplates[event]
          let messageText: string
          let buttonUrl: string | null = null
          let buttonText = "View ↗"

          if (customTemplate && customTemplate.trim()) {
            const ctx = buildTemplateContext(context)
            messageText = renderTemplate(customTemplate, ctx)
            buttonUrl = context.url || null
            buttonText = `View ${context.entityType === "run" ? "run" : "deployment"} ↗`
          } else {
            const msg = buildTelegramMessage(event, context)
            messageText = msg.text
            buttonUrl = msg.buttonUrl
            buttonText = msg.buttonText
          }

          const isValidTelegramButtonUrl = Boolean(
            buttonUrl && isPublicTelegramUrl(buttonUrl.trim())
          )
          const replyMarkup = isValidTelegramButtonUrl
            ? { inline_keyboard: [[{ text: buttonText, url: buttonUrl!.trim() }]] }
            : undefined

          await sendTelegramMessage(telegram, [targetChatId], messageText, replyMarkup)
          result.sent.push("telegram")
        } catch (err) {
          result.errors.push(`Telegram: ${err instanceof Error ? err.message : String(err)}`)
        }
      }
    }
  }

  return result
}

export async function dispatchNotification(
  projectId: string,
  event: NotificationEvent,
  context: NotificationContext,
  spiderId?: string | null
): Promise<void> {
  try {
    if (!projectId) return
    const row = await loadProjectRow(projectId)
    if (!row) return
    await runDispatch(row, event, context, spiderId)
  } catch (err) {
    console.error(`[Notification] dispatchNotification error for ${event}:`, err)
  }
}

/**
 * Send a test notification for a single channel, bypassing the event filter
 * and the master enable switch.
 */
export async function dispatchTestNotification(
  projectId: string,
  channel: "email" | "telegram"
): Promise<{ success: boolean; message: string }> {
  try {
    const rows = await db.sql<{ name: string }>`
      SELECT name FROM projects WHERE id = ${projectId}::uuid LIMIT 1
    `
    const projectName = rows[0]?.name || "Test Project"

    const context: NotificationContext = {
      entityType: "run",
      projectName,
      spiderName: "sample_spider",
      statusLabel: "COMPLETED",
      branch: "main",
      itemCount: 42,
      duration: "1m 15s",
      triggerType: "TEST",
      timestamp: new Date().toISOString(),
      url: `/projects/${projectId}`,
    }

    let row = await loadProjectRow(projectId)
    if (!row) {
      row = {
        project_id: projectId,
        enabled: true,
        channels: [channel],
        events: [],
        spiders: [],
        email_recipients: [],
        telegram_chat_ids: [],
        spider_events: {},
      }
    }

    const result = await runDispatch(row, "run_finished", context, null, {
      channelFilter: channel,
      skipEventFilter: true,
      skipEnabled: true,
    })

    if (!result.attempted) {
      return { success: false, message: `The ${channel} channel is not enabled for this project. Select it and save first.` }
    }
    if (result.sent.includes(channel)) {
      return { success: true, message: `Test ${channel} notification sent for ${projectName}!` }
    }
    return { success: false, message: result.errors.join("; ") || `Failed to send test ${channel} notification` }
  } catch (err) {
    return { success: false, message: err instanceof Error ? err.message : "Failed to dispatch test notification" }
  }
}

/**
 * Trigger a notification for a crawler run status change (used by Zyte sync only).
 */
export async function notifyRunEvent(runId: string, event: NotificationEvent): Promise<void> {
  try {
    const rows = await db.sql<{
      id: string
      project_id: string
      project_name: string
      spider_name: string
      status: string
      error: string | null
      item_count: number
      started_at: string | null
      finished_at: string | null
      trigger_type: string
      git_branch: string | null
      git_commit: string | null
      crawler_id: string | null
      notified_events: string[]
    }>`
      SELECT
        r.id,
        r.project_id,
        p.name as project_name,
        r.spider_name,
        r.status,
        r.error,
        r.item_count,
        r.started_at,
        r.finished_at,
        r.trigger_type,
        d.git_branch,
        d.git_commit,
        c.id as crawler_id,
        r.notified_events
      FROM crawl_runs r
      JOIN projects p ON p.id = r.project_id
      LEFT JOIN deployments d ON d.id = r.deployment_id
      LEFT JOIN crawlers c ON c.project_id = r.project_id AND c.spider_name = r.spider_name
      WHERE r.id = ${runId}::uuid
      LIMIT 1
    `

    if (rows.length === 0) return
    const r = rows[0]

    // Idempotency check: skip if this event was already sent
    const alreadyNotified = Array.isArray(r.notified_events) && r.notified_events.includes(event)
    if (alreadyNotified) return

    const context: NotificationContext = {
      entityType: "run",
      projectName: r.project_name,
      spiderName: r.spider_name,
      statusLabel: r.status,
      error: r.error,
      itemCount: r.item_count,
      duration: formatDuration(r.started_at, r.finished_at),
      triggerType: r.trigger_type,
      timestamp: r.finished_at || r.started_at || new Date().toISOString(),
      url: `/runs/${r.id}`,
      runId: r.id,
      startedAt: r.started_at,
      finishedAt: r.finished_at,
    }

    await dispatchNotification(r.project_id, event, context, r.crawler_id)

    // Mark event as notified
    await db.sql`
      UPDATE crawl_runs
      SET notified_events = (
        CASE
          WHEN jsonb_typeof(notified_events) = 'array' THEN notified_events
          ELSE '[]'::jsonb
        END
      ) || ${JSON.stringify([event])}::jsonb
      WHERE id = ${runId}::uuid
    `
  } catch (err) {
    console.error(`[Notification] notifyRunEvent error for run ${runId}:`, err)
  }
}

/**
 * Trigger a notification for a deployment build status change.
 */
export async function notifyDeploymentEvent(
  deploymentId: string,
  event: NotificationEvent
): Promise<void> {
  try {
    const rows = await db.sql<{
      id: string
      project_id: string
      project_name: string
      status: string
      error: string | null
      git_branch: string | null
      git_commit: string | null
      created_at: string
      build_finished_at: string | null
      crawler_id: string | null
      spider_name: string | null
    }>`
      SELECT
        d.id,
        d.project_id,
        p.name as project_name,
        d.status,
        d.error,
        d.git_branch,
        d.git_commit,
        d.created_at,
        d.build_finished_at,
        c.id as crawler_id,
        c.spider_name
      FROM deployments d
      JOIN projects p ON p.id = d.project_id
      LEFT JOIN crawlers c ON c.id = d.crawler_id
      WHERE d.id = ${deploymentId}::uuid
      LIMIT 1
    `

    if (rows.length === 0) return
    const d = rows[0]

    const context: NotificationContext = {
      entityType: "deployment",
      projectName: d.project_name,
      spiderName: d.spider_name,
      statusLabel: d.status,
      branch: d.git_branch,
      commit: d.git_commit ? d.git_commit.slice(0, 7) : null,
      error: d.error,
      duration: formatDuration(d.created_at, d.build_finished_at),
      timestamp: d.build_finished_at || d.created_at || new Date().toISOString(),
      url: `/projects/${d.project_id}/deployments/${d.id}`,
    }

    await dispatchNotification(d.project_id, event, context, d.crawler_id)
  } catch (err) {
    console.error(`[Notification] notifyDeploymentEvent error for deployment ${deploymentId}:`, err)
  }
}

/**
 * Trigger a notification for a QA validation result.
 */
export async function notifyQaEvent(
  runId: string,
  qaStats: {
    status: string
    checked: number
    passed: number
    failed: number
    warnings: number
    failureRate: number
  }
): Promise<void> {
  try {
    const event: NotificationEvent =
      qaStats.status === "FAILED" || qaStats.status === "ERROR"
        ? "qa_failed"
        : qaStats.status === "PASSED_WITH_WARNINGS"
        ? "qa_warning"
        : "qa_passed"

    const rows = await db.sql<{
      id: string
      project_id: string
      project_name: string
      spider_name: string
      status: string
      item_count: number
      crawler_id: string | null
    }>`
      SELECT
        r.id,
        r.project_id,
        p.name as project_name,
        r.spider_name,
        r.status,
        r.item_count,
        c.id as crawler_id
      FROM crawl_runs r
      JOIN projects p ON p.id = r.project_id
      LEFT JOIN crawlers c ON c.project_id = r.project_id AND c.spider_name = r.spider_name
      WHERE r.id = ${runId}::uuid
      LIMIT 1
    `

    if (rows.length === 0) return
    const r = rows[0]

    const context: NotificationContext = {
      entityType: "qa",
      projectName: r.project_name,
      spiderName: r.spider_name,
      statusLabel: qaStats.status,
      itemCount: r.item_count,
      timestamp: new Date().toISOString(),
      url: `/runs/${r.id}?tab=qa`,
      runId: r.id,
      qaChecked: qaStats.checked,
      qaPassed: qaStats.passed,
      qaFailed: qaStats.failed,
      qaWarnings: qaStats.warnings,
      qaFailureRate: `${qaStats.failureRate.toFixed(1)}%`,
    }

    await dispatchNotification(r.project_id, event, context, r.crawler_id)
  } catch (err) {
    console.error(`[Notification] notifyQaEvent error for run ${runId}:`, err)
  }
}
