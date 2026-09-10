import type { NotificationEvent } from "./types"
import type { NotificationContext } from "./formatters"

// ---------------------------------------------------------------------------
// Template variable definitions – single source of truth for the backend and
// the frontend variable picker.
// ---------------------------------------------------------------------------

export interface TemplateVariable {
  key: string
  label: string
  group: string
  example: string
}

export const TEMPLATE_VARIABLES: TemplateVariable[] = [
  // Run
  { key: "run.id", label: "Run ID", group: "Run", example: "a1b2c3d4-e5f6-7890-abcd-ef1234567890" },
  { key: "run.status", label: "Status", group: "Run", example: "COMPLETED" },
  { key: "run.duration", label: "Duration", group: "Run", example: "5m 20s" },
  { key: "run.started_at", label: "Started At", group: "Run", example: "2026-01-15 14:30:00 UTC" },
  { key: "run.finished_at", label: "Finished At", group: "Run", example: "2026-01-15 14:35:20 UTC" },
  { key: "run.trigger", label: "Trigger Type", group: "Run", example: "MANUAL" },
  { key: "run.branch", label: "Branch", group: "Run", example: "main (a1b2c3d)" },
  { key: "run.items", label: "Items Scraped", group: "Run", example: "1,250" },
  // Spider
  { key: "spider.name", label: "Name", group: "Spider", example: "example_spider" },
  // Project
  { key: "project.name", label: "Name", group: "Project", example: "My Crawler Project" },
  // Error
  { key: "error.message", label: "Message", group: "Error", example: "Connection timed out" },
  // Deployment
  { key: "deployment.status", label: "Status", group: "Deployment", example: "READY" },
  { key: "deployment.duration", label: "Duration", group: "Deployment", example: "2m 10s" },
  // QA
  { key: "qa.status", label: "QA Status", group: "QA", example: "PASSED" },
  { key: "qa.checked", label: "Items Checked", group: "QA", example: "1,250" },
  { key: "qa.passed", label: "Items Passed", group: "QA", example: "1,200" },
  { key: "qa.failed", label: "Items Failed", group: "QA", example: "50" },
  { key: "qa.warnings", label: "Warnings", group: "QA", example: "12" },
  { key: "qa.failure_rate", label: "Failure Rate", group: "QA", example: "4.0%" },
  // Link
  { key: "link.url", label: "Link URL", group: "Link", example: "https://platform.example.com/runs/abc123" },
]

/**
 * Returns the variables relevant for a given event type.
 */
export function getVariablesForEvent(event: NotificationEvent): TemplateVariable[] {
  const runEvents = ["run_started", "run_finished", "run_failed", "run_timeout", "run_cancelled"]
  const deployEvents = ["deployment_queued", "deployment_started", "deployment_finished", "deployment_failed"]
  const qaEvents = ["qa_passed", "qa_failed", "qa_warning"]

  const always = TEMPLATE_VARIABLES.filter((v) =>
    ["project.name", "spider.name", "link.url"].includes(v.key)
  )

  if (runEvents.includes(event)) {
    const runVars = TEMPLATE_VARIABLES.filter((v) => v.group === "Run")
    const errorVars = event === "run_failed" || event === "run_timeout"
      ? TEMPLATE_VARIABLES.filter((v) => v.group === "Error")
      : []
    return [...runVars, ...errorVars, ...always]
  }

  if (deployEvents.includes(event)) {
    const deployVars = TEMPLATE_VARIABLES.filter((v) => v.group === "Deployment")
    const errorVars = event === "deployment_failed"
      ? TEMPLATE_VARIABLES.filter((v) => v.group === "Error")
      : []
    return [...deployVars, ...errorVars, ...always]
  }

  if (qaEvents.includes(event)) {
    const qaVars = TEMPLATE_VARIABLES.filter((v) => v.group === "QA")
    const runVars = TEMPLATE_VARIABLES.filter((v) => ["run.id", "run.items"].includes(v.key))
    return [...qaVars, ...runVars, ...always]
  }

  return always
}

// ---------------------------------------------------------------------------
// Template context – flat map of variable key → value for rendering.
// ---------------------------------------------------------------------------

function formatTs(ts?: string | null): string {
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

export function buildTemplateContext(ctx: NotificationContext): Record<string, string> {
  const num = (n?: number | null): string => {
    if (n === undefined || n === null) return "0"
    return n.toLocaleString("en-US")
  }

  const branchStr = ctx.branch
    ? ctx.branch + (ctx.commit ? ` (${ctx.commit})` : "")
    : ""

  return {
    "run.id": ctx.runId || "",
    "run.status": ctx.statusLabel || "",
    "run.duration": ctx.duration || "",
    "run.started_at": formatTs(ctx.startedAt),
    "run.finished_at": formatTs(ctx.finishedAt),
    "run.trigger": ctx.triggerType || "",
    "run.branch": branchStr,
    "run.items": num(ctx.itemCount),
    "spider.name": ctx.spiderName || "",
    "project.name": ctx.projectName || "",
    "error.message": ctx.error || "",
    "deployment.status": ctx.statusLabel || "",
    "deployment.duration": ctx.duration || "",
    "qa.status": ctx.statusLabel || "",
    "qa.checked": num(ctx.qaChecked),
    "qa.passed": num(ctx.qaPassed),
    "qa.failed": num(ctx.qaFailed),
    "qa.warnings": num(ctx.qaWarnings),
    "qa.failure_rate": ctx.qaFailureRate ? String(ctx.qaFailureRate) : "0%",
    "link.url": ctx.url || "",
  }
}

// ---------------------------------------------------------------------------
// Safe template renderer – replaces {{ variable }} placeholders.
// Unknown variables are left as-is. Values are HTML-escaped for safety.
// ---------------------------------------------------------------------------

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;")
}

export function renderTemplate(
  template: string,
  context: Record<string, string>,
): string {
  return template.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_match, rawKey: string) => {
    const key = rawKey.trim()
    const value = context[key]
    if (value === undefined || value === null) {
      // Unknown variable – leave as-is so the user notices
      return `{{ ${key} }}`
    }
    return escapeHtml(String(value))
  })
}

// ---------------------------------------------------------------------------
// Template validation
// ---------------------------------------------------------------------------

export interface TemplateValidationResult {
  valid: boolean
  errors: string[]
  unknownVars: string[]
}

const VALID_KEYS = new Set(TEMPLATE_VARIABLES.map((v) => v.key))

export function validateTemplate(template: string): TemplateValidationResult {
  const errors: string[] = []
  const unknownVars: string[] = []

  if (!template.trim()) {
    return { valid: true, errors: [], unknownVars: [] }
  }

  // Check for malformed syntax
  const openCount = (template.match(/\{\{/g) || []).length
  const closeCount = (template.match(/\}\}/g) || []).length
  if (openCount !== closeCount) {
    errors.push("Mismatched template braces: every {{ must have a matching }}")
  }

  // Find all variables and validate
  const varRegex = /\{\{\s*([^}]+?)\s*\}\}/g
  let match: RegExpExecArray | null
  while ((match = varRegex.exec(template)) !== null) {
    const key = match[1].trim()
    if (!VALID_KEYS.has(key)) {
      unknownVars.push(key)
    }
  }

  if (unknownVars.length > 0) {
    const available = TEMPLATE_VARIABLES.map((v) => `  ${v.key}`).join("\n")
    errors.push(
      `Unknown variable${unknownVars.length > 1 ? "s" : ""}: ${unknownVars.join(", ")}\n\nAvailable variables:\n${available}`
    )
  }

  return { valid: errors.length === 0, errors, unknownVars }
}

// ---------------------------------------------------------------------------
// Sample context for previews / test notifications
// ---------------------------------------------------------------------------

export function buildSampleContext(): NotificationContext {
  return {
    entityType: "run",
    projectName: "My Crawler Project",
    spiderName: "example_spider",
    statusLabel: "COMPLETED",
    branch: "main",
    commit: "a1b2c3d",
    error: null,
    itemCount: 1250,
    duration: "5m 20s",
    triggerType: "MANUAL",
    timestamp: new Date().toISOString(),
    url: "/runs/sample-run-id",
    qaChecked: 1250,
    qaPassed: 1200,
    qaFailed: 50,
    qaWarnings: 12,
    qaFailureRate: "4.0%",
  }
}
