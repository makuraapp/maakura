import type { NotificationEvent } from "./types"

export interface NotificationContext {
  entityType: "run" | "deployment" | "qa"
  projectName?: string | null
  spiderName?: string | null
  statusLabel?: string | null
  branch?: string | null
  commit?: string | null
  error?: string | null
  itemCount?: number | null
  duration?: string | null
  triggerType?: string | null
  url?: string | null
  timestamp?: string | null
  runId?: string | null
  startedAt?: string | null
  finishedAt?: string | null
  // QA details
  qaChecked?: number | null
  qaPassed?: number | null
  qaFailed?: number | null
  qaWarnings?: number | null
  qaFailureRate?: string | number | null
}

interface EventMeta {
  title: string
  emoji: string
  emailColor: string
  summary: string
}

const EVENT_META: Record<NotificationEvent, EventMeta> = {
  deployment_queued: {
    title: "Deployment Queued",
    emoji: "📦",
    emailColor: "#8b5cf6",
    summary: "A new crawler image build has been queued.",
  },
  deployment_started: {
    title: "Deployment Started",
    emoji: "🚀",
    emailColor: "#2563eb",
    summary: "A new crawler image build has started.",
  },
  deployment_finished: {
    title: "Deployment Succeeded",
    emoji: "✅",
    emailColor: "#16a34a",
    summary: "The crawler image build completed successfully.",
  },
  deployment_failed: {
    title: "Deployment Failed",
    emoji: "❌",
    emailColor: "#dc2626",
    summary: "The crawler image build failed.",
  },
  run_started: {
    title: "Crawl Run Started",
    emoji: "🚀",
    emailColor: "#2563eb",
    summary: "A spider run has started executing.",
  },
  run_finished: {
    title: "Crawl Run Succeeded",
    emoji: "✅",
    emailColor: "#16a34a",
    summary: "The spider run completed successfully.",
  },
  run_failed: {
    title: "Crawl Run Failed",
    emoji: "❌",
    emailColor: "#dc2626",
    summary: "The spider run failed with errors.",
  },
  run_timeout: {
    title: "Crawl Run Timed Out",
    emoji: "⏱️",
    emailColor: "#d97706",
    summary: "The spider run exceeded its configured timeout.",
  },
  run_cancelled: {
    title: "Crawl Run Cancelled",
    emoji: "🚫",
    emailColor: "#6b7280",
    summary: "The spider run was cancelled.",
  },
  qa_passed: {
    title: "QA Validation Passed",
    emoji: "🛡️",
    emailColor: "#16a34a",
    summary: "The crawler dataset passed all quality assurance validation rules.",
  },
  qa_failed: {
    title: "QA Validation Failed",
    emoji: "❌",
    emailColor: "#dc2626",
    summary: "The crawler dataset failed quality assurance validation rules.",
  },
  qa_warning: {
    title: "QA Validation Warning",
    emoji: "⚠️",
    emailColor: "#d97706",
    summary: "The crawler dataset passed validation with non-critical warnings.",
  },
}

export function eventMeta(event: NotificationEvent): EventMeta {
  return (
    EVENT_META[event] || {
      title: event.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
      emoji: "🔔",
      emailColor: "#2563eb",
      summary: "A notification event occurred.",
    }
  )
}

function escapeHtml(text: any): string {
  if (text === null || text === undefined) return ""
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;")
}

function tgEscape(text: any): string {
  if (text === null || text === undefined) return ""
  return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
}

function truncateError(error: string | null | undefined, maxLines = 8): string {
  if (!error) return ""
  const lines = error.trim().split("\n")
  if (lines.length > maxLines) {
    return lines.slice(-maxLines).join("\n").trim()
  }
  return lines.join("\n").trim()
}

function formatTimestamp(ts?: string | null): string {
  if (!ts) return ""
  const d = new Date(ts)
  if (isNaN(d.getTime())) return ""
  return d.toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    timeZoneName: "short",
  })
}

function isStartedEvent(event: NotificationEvent): boolean {
  return event === "run_started" || event === "deployment_started" || event === "deployment_queued"
}

function isFailureEvent(event: NotificationEvent): boolean {
  return (
    event === "run_failed" ||
    event === "run_timeout" ||
    event === "run_cancelled" ||
    event === "deployment_failed" ||
    event === "qa_failed"
  )
}

function buildRows(event: NotificationEvent, ctx: NotificationContext): [string, string][] {
  const rows: [string, string][] = []
  if (ctx.projectName) rows.push(["Project", ctx.projectName])
  if (ctx.spiderName) rows.push(["Spider", ctx.spiderName])

  if (!isStartedEvent(event) && ctx.statusLabel) {
    rows.push([event.startsWith("qa_") ? "QA Status" : "Status", ctx.statusLabel])
  }

  if (event.startsWith("qa_")) {
    if (ctx.qaChecked !== undefined && ctx.qaChecked !== null) rows.push(["Items checked", String(ctx.qaChecked)])
    if (ctx.qaPassed !== undefined && ctx.qaPassed !== null) rows.push(["Passed", String(ctx.qaPassed)])
    if (ctx.qaFailed !== undefined && ctx.qaFailed !== null) rows.push(["Failed", String(ctx.qaFailed)])
    if (ctx.qaWarnings !== undefined && ctx.qaWarnings !== null && ctx.qaWarnings > 0) rows.push(["Warnings", String(ctx.qaWarnings)])
    if (ctx.qaFailureRate !== undefined && ctx.qaFailureRate !== null) rows.push(["Failure rate", String(ctx.qaFailureRate)])
  }

  if (ctx.branch) {
    const value = ctx.branch + (ctx.commit ? ` (${ctx.commit})` : "")
    rows.push(["Version", value])
  }

  if (!isStartedEvent(event) && !event.startsWith("qa_")) {
    if (ctx.itemCount !== undefined && ctx.itemCount !== null) {
      rows.push(["Items scraped", String(ctx.itemCount)])
    }
    if (ctx.duration) rows.push(["Duration", ctx.duration])
  }

  if (ctx.triggerType) rows.push(["Trigger", ctx.triggerType])
  const time = formatTimestamp(ctx.timestamp)
  if (time) rows.push(["Time", time])
  return rows
}

export interface TelegramMessageResult {
  text: string
  buttonUrl: string | null
  buttonText: string
}

export function isPublicTelegramUrl(url?: string | null): boolean {
  if (!url) return false
  const trimmed = url.trim()
  if (/^tg:\/\//i.test(trimmed)) return true
  if (!/^https?:\/\//i.test(trimmed)) return false
  try {
    const parsed = new URL(trimmed)
    const hostname = parsed.hostname.toLowerCase()
    if (!hostname || hostname === "localhost" || hostname === "127.0.0.1" || hostname === "0.0.0.0" || hostname === "::1") {
      return false
    }
    if (hostname.endsWith(".local") || hostname.endsWith(".internal") || hostname.endsWith(".localhost") || hostname.endsWith(".lan")) {
      return false
    }
    if (/^10\./.test(hostname) || /^192\.168\./.test(hostname) || /^169\.254\./.test(hostname)) {
      return false
    }
    const match172 = /^172\.(\d+)\./.exec(hostname)
    if (match172) {
      const octet = parseInt(match172[1], 10)
      if (octet >= 16 && octet <= 31) return false
    }
    return true
  } catch {
    return false
  }
}

export function buildTelegramMessage(
  event: NotificationEvent,
  ctx: NotificationContext
): TelegramMessageResult {
  const meta = eventMeta(event)
  const parts: string[] = [
    `${meta.emoji} <b>${tgEscape(meta.title)}</b>`,
    `<i>${tgEscape(meta.summary)}</i>`,
    "",
  ]

  for (const [label, value] of buildRows(event, ctx)) {
    parts.push(`<b>${tgEscape(label)}:</b> ${tgEscape(value)}`)
  }

  if (isFailureEvent(event)) {
    const error = truncateError(ctx.error)
    if (error) {
      parts.push("")
      parts.push("<b>Error:</b>")
      parts.push(`<pre>${tgEscape(error)}</pre>`)
    }
  }

  const entity = ctx.entityType === "run" ? "run" : "deployment"
  const rawUrl = ctx.url ? ctx.url.trim() : ""
  let buttonUrl: string | null = null
  let buttonText: string

  if (rawUrl && isPublicTelegramUrl(rawUrl)) {
    buttonUrl = rawUrl
    buttonText = `View ${entity}`
  } else {
    buttonUrl = "https://platform.com"
    buttonText = `View ${entity} (Url not set)`
  }

  return { text: parts.join("\n"), buttonUrl, buttonText }
}

export function buildEmailMessage(
  event: NotificationEvent,
  ctx: NotificationContext
): { subject: string; html: string } {
  const meta = eventMeta(event)
  const color = meta.emailColor
  const title = meta.title
  const projectName = escapeHtml(ctx.projectName || "MAAKURA")

  const subjectSpider = ctx.spiderName ? ` — ${ctx.spiderName}` : ""
  const subject = `${meta.emoji} [${projectName}] ${title}${subjectSpider}`

  let rowsHtml = ""
  for (const [label, value] of buildRows(event, ctx)) {
    rowsHtml += `
      <tr>
        <td style="padding:6px 16px 6px 0;color:#64748b;font-size:13px;white-space:nowrap;vertical-align:top;font-weight:500;">
          ${escapeHtml(label)}
        </td>
        <td style="padding:6px 0;color:#1e293b;font-size:13px;font-weight:600;">
          ${escapeHtml(value)}
        </td>
      </tr>`
  }

  let errorHtml = ""
  if (isFailureEvent(event)) {
    const error = truncateError(ctx.error)
    if (error) {
      errorHtml = `
        <div style="margin-top:18px;padding:12px 14px;background:#fef2f2;border:1px solid #fecaca;border-radius:8px;">
          <div style="font-size:12px;font-weight:700;color:#b91c1c;margin-bottom:6px;text-transform:uppercase;letter-spacing:0.04em;">Error Details</div>
          <pre style="margin:0;white-space:pre-wrap;word-break:break-word;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;line-height:1.5;color:#7f1d1d;">${escapeHtml(error)}</pre>
        </div>`
    }
  }

  let linkHtml = ""
  if (ctx.url && /^https?:\/\//i.test(ctx.url.trim())) {
    const entity = ctx.entityType === "run" ? "Run" : "Deployment"
    linkHtml = `
      <div style="margin-top:22px;">
        <a href="${escapeHtml(ctx.url)}" style="display:inline-block;background:${color};color:#ffffff;text-decoration:none;font-size:13px;font-weight:600;padding:10px 20px;border-radius:8px;">
          View ${entity} →
        </a>
      </div>`
  }

  const html = `<!DOCTYPE html>
<html>
<body style="margin:0;background:#f1f5f9;padding:28px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;box-shadow:0 1px 3px rgba(15,23,42,0.06);">
    <div style="height:4px;background:${color};"></div>
    <div style="padding:24px 26px;">
      <div style="display:flex;align-items:center;gap:10px;">
        <span style="font-size:22px;line-height:1;">${meta.emoji}</span>
        <span style="font-size:18px;font-weight:700;color:#1e293b;">${escapeHtml(title)}</span>
      </div>
      <div style="font-size:13px;color:#64748b;margin-top:6px;">${escapeHtml(meta.summary)}</div>
      <div style="font-size:12px;color:#94a3b8;margin-top:2px;">${projectName}</div>
      <table style="margin-top:18px;border-collapse:collapse;width:100%;">${rowsHtml}</table>
      ${errorHtml}
      ${linkHtml}
    </div>
    <div style="padding:14px 26px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:11px;color:#94a3b8;">
      MAAKURA — automated crawler &amp; deployment notifications
    </div>
  </div>
</body>
</html>`

  return { subject, html }
}
