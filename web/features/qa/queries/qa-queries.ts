import { db } from "@/lib/prisma"
import type {
  QaConfig,
  QaRule,
  QaRun,
  QaRuleResult,
  QaFailureSample,
  QaScope,
  QaSeverity,
  QaOperator,
  QaRunStatus,
  QaRuleStatus,
  QaRuleConfig,
  CreateQaRuleInput,
  UpdateQaRuleInput,
} from "../types"

interface QaConfigRow {
  id: string
  spider_id: string
  version: number
  enabled: boolean
  created_at: string
  updated_at: string
}

interface QaRuleRow {
  id: string
  config_id: string
  name: string
  scope: string
  field_path: string | null
  operator: string
  configuration: any
  severity: string
  enabled: boolean
  sort_order: number
  created_at: string
  updated_at: string
}

interface QaRunRow {
  id: string
  run_id: string
  config_id: string | null
  config_version: number
  status: string
  checked_count: number
  passed_count: number
  failed_count: number
  warning_count: number
  info_count: number
  failure_rate: number
  failure_samples: any
  error_message: string | null
  started_at: string | null
  finished_at: string | null
  created_at: string
}

interface QaRuleResultRow {
  id: string
  qa_run_id: string
  rule_id: string
  rule_name: string
  rule_operator: string
  rule_severity: string
  status: string
  checked_count: number
  passed_count: number
  failed_count: number
  failure_samples: any
  created_at: string
}

function mapConfig(row: QaConfigRow): QaConfig {
  return {
    id: row.id,
    spiderId: row.spider_id,
    version: row.version,
    enabled: row.enabled,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function mapRule(row: QaRuleRow): QaRule {
  return {
    id: row.id,
    configId: row.config_id,
    name: row.name,
    scope: row.scope as QaScope,
    fieldPath: row.field_path,
    operator: row.operator as QaOperator,
    configuration: typeof row.configuration === "string" ? JSON.parse(row.configuration) : row.configuration || {},
    severity: row.severity as QaSeverity,
    enabled: row.enabled,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function normalizeFailureSamples(raw: any): QaFailureSample[] {
  const parsed = typeof raw === "string" ? (() => { try { return JSON.parse(raw) } catch { return [] } })() : (raw || [])
  if (!Array.isArray(parsed)) return []
  return parsed.map((s: any) => ({
    itemId: Number(s.itemId ?? s.item_id ?? 0),
    fieldPath: typeof s.fieldPath === "string" ? s.fieldPath : typeof s.field_path === "string" ? s.field_path : "",
    message: String(s.message || ""),
  }))
}

function mapRun(row: QaRunRow): QaRun {
  return {
    id: row.id,
    runId: row.run_id,
    configId: row.config_id,
    configVersion: row.config_version,
    status: row.status as QaRunStatus,
    checkedCount: row.checked_count,
    passedCount: row.passed_count,
    failedCount: row.failed_count,
    warningCount: row.warning_count,
    infoCount: row.info_count,
    failureRate: Number(row.failure_rate),
    failureSamples: normalizeFailureSamples(row.failure_samples),
    errorMessage: row.error_message,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    createdAt: row.created_at,
  }
}

function mapRuleResult(row: QaRuleResultRow): QaRuleResult {
  return {
    id: row.id,
    qaRunId: row.qa_run_id,
    ruleId: row.rule_id,
    ruleName: row.rule_name,
    ruleOperator: row.rule_operator,
    ruleSeverity: row.rule_severity,
    status: row.status as QaRuleStatus,
    checkedCount: row.checked_count,
    passedCount: row.passed_count,
    failedCount: row.failed_count,
    failureSamples: normalizeFailureSamples(row.failure_samples),
    createdAt: row.created_at,
  }
}

// ── Config Queries ──

export async function getQaConfigBySpider(spiderId: string): Promise<QaConfig | null> {
  const rows = await db.sql<QaConfigRow>`
    SELECT * FROM qa_configs WHERE spider_id = ${spiderId} ORDER BY version DESC LIMIT 1
  `
  return rows[0] ? mapConfig(rows[0]) : null
}

export async function getQaConfigById(id: string): Promise<QaConfig | null> {
  const rows = await db.sql<QaConfigRow>`SELECT * FROM qa_configs WHERE id = ${id}`
  return rows[0] ? mapConfig(rows[0]) : null
}

export async function createQaConfig(spiderId: string): Promise<QaConfig> {
  const existing = await getQaConfigBySpider(spiderId)
  const version = existing ? existing.version + 1 : 1

  const rows = await db.sql<QaConfigRow>`
    INSERT INTO qa_configs (spider_id, version)
    VALUES (${spiderId}, ${version})
    RETURNING *
  `
  return mapConfig(rows[0])
}

export async function incrementQaConfigVersion(configId: string): Promise<QaConfig> {
  const rows = await db.sql<QaConfigRow>`
    UPDATE qa_configs
    SET version = version + 1, updated_at = NOW()
    WHERE id = ${configId}
    RETURNING *
  `
  return mapConfig(rows[0])
}

export async function toggleQaConfig(id: string, enabled: boolean): Promise<void> {
  await db.sql`UPDATE qa_configs SET enabled = ${enabled}, updated_at = NOW() WHERE id = ${id}`
}

// ── Rule Queries ──

export async function getQaRules(configId: string): Promise<QaRule[]> {
  const rows = await db.sql<QaRuleRow>`
    SELECT * FROM qa_rules WHERE config_id = ${configId} ORDER BY sort_order ASC, created_at ASC
  `
  return rows.map(mapRule)
}

export async function getQaRuleById(id: string): Promise<QaRule | null> {
  const rows = await db.sql<QaRuleRow>`SELECT * FROM qa_rules WHERE id = ${id}`
  return rows[0] ? mapRule(rows[0]) : null
}

export async function createQaRule(input: CreateQaRuleInput): Promise<QaRule> {
  const rows = await db.sql<QaRuleRow>`
    INSERT INTO qa_rules (config_id, name, scope, field_path, operator, configuration, severity, enabled, sort_order)
    VALUES (
      ${input.configId},
      ${input.name},
      ${input.scope},
      ${input.fieldPath ?? null},
      ${input.operator},
      ${JSON.stringify(input.configuration)},
      ${input.severity},
      ${input.enabled ?? true},
      ${input.sortOrder ?? 0}
    )
    RETURNING *
  `
  return mapRule(rows[0])
}

export async function updateQaRule(input: UpdateQaRuleInput): Promise<QaRule> {
  const sets: string[] = []
  const vals: any[] = []
  let idx = 1

  if (input.name !== undefined) { sets.push(`name = $${idx++}`); vals.push(input.name) }
  if (input.scope !== undefined) { sets.push(`scope = $${idx++}`); vals.push(input.scope) }
  if (input.fieldPath !== undefined) { sets.push(`field_path = $${idx++}`); vals.push(input.fieldPath) }
  if (input.operator !== undefined) { sets.push(`operator = $${idx++}`); vals.push(input.operator) }
  if (input.configuration !== undefined) { sets.push(`configuration = $${idx++}`); vals.push(JSON.stringify(input.configuration)) }
  if (input.severity !== undefined) { sets.push(`severity = $${idx++}`); vals.push(input.severity) }
  if (input.enabled !== undefined) { sets.push(`enabled = $${idx++}`); vals.push(input.enabled) }
  if (input.sortOrder !== undefined) { sets.push(`sort_order = $${idx++}`); vals.push(input.sortOrder) }

  if (sets.length === 0) return (await getQaRuleById(input.id))!

  sets.push("updated_at = NOW()")
  vals.push(input.id)

  const result = await db.pool.query(
    `UPDATE qa_rules SET ${sets.join(", ")} WHERE id = $${idx} RETURNING *`,
    vals
  )
  return mapRule(result.rows[0])
}

export async function deleteQaRule(id: string): Promise<void> {
  await db.sql`DELETE FROM qa_rules WHERE id = ${id}`
}

// ── Run Queries ──

export async function createQaRun(runId: string, configId: string, configVersion: number): Promise<QaRun> {
  const rows = await db.sql<QaRunRow>`
    INSERT INTO qa_runs (run_id, config_id, config_version, status, started_at)
    VALUES (${runId}, ${configId}, ${configVersion}, 'RUNNING', NOW())
    RETURNING *
  `
  return mapRun(rows[0])
}

export async function updateQaRunStatus(
  id: string,
  status: QaRunStatus,
  data: {
    checkedCount?: number
    passedCount?: number
    failedCount?: number
    warningCount?: number
    infoCount?: number
    failureRate?: number
    failureSamples?: QaFailureSample[]
    errorMessage?: string
  } = {}
): Promise<void> {
  await db.sql`
    UPDATE qa_runs SET
      status = ${status},
      checked_count = ${data.checkedCount ?? 0},
      passed_count = ${data.passedCount ?? 0},
      failed_count = ${data.failedCount ?? 0},
      warning_count = ${data.warningCount ?? 0},
      info_count = ${data.infoCount ?? 0},
      failure_rate = ${data.failureRate ?? 0},
      failure_samples = ${JSON.stringify(data.failureSamples ?? [])},
      error_message = ${data.errorMessage ?? null},
      finished_at = NOW()
    WHERE id = ${id}
  `
}

export async function updateCrawlRunQaStatus(runId: string, qaStatus: string): Promise<void> {
  await db.sql`UPDATE crawl_runs SET qa_status = ${qaStatus}, updated_at = NOW() WHERE id = ${runId}`
}

export async function getQaRunByCrawlRun(runId: string): Promise<QaRun | null> {
  const rows = await db.sql<QaRunRow>`
    SELECT * FROM qa_runs WHERE run_id = ${runId} ORDER BY created_at DESC LIMIT 1
  `
  return rows[0] ? mapRun(rows[0]) : null
}

export async function getQaRunsBySpider(spiderId: string, limit = 20): Promise<QaRun[]> {
  const rows = await db.sql<QaRunRow>`
    SELECT qr.* FROM qa_runs qr
    JOIN crawl_runs cr ON cr.id = qr.run_id
    WHERE cr.spider_name = (SELECT spider_name FROM crawlers WHERE id = ${spiderId})
    ORDER BY qr.created_at DESC
    LIMIT ${limit}
  `
  return rows.map(mapRun)
}

export async function getQaRunById(id: string): Promise<QaRun | null> {
  const rows = await db.sql<QaRunRow>`SELECT * FROM qa_runs WHERE id = ${id}`
  return rows[0] ? mapRun(rows[0]) : null
}

// ── Rule Result Queries ──

export async function createQaRuleResult(data: {
  qaRunId: string
  ruleId: string
  ruleName: string
  ruleOperator: string
  ruleSeverity: string
  status: QaRuleStatus
  checkedCount: number
  passedCount: number
  failedCount: number
  failureSamples: QaFailureSample[]
}): Promise<QaRuleResult> {
  const rows = await db.sql<QaRuleResultRow>`
    INSERT INTO qa_rule_results (qa_run_id, rule_id, rule_name, rule_operator, rule_severity, status, checked_count, passed_count, failed_count, failure_samples)
    VALUES (
      ${data.qaRunId}, ${data.ruleId}, ${data.ruleName}, ${data.ruleOperator}, ${data.ruleSeverity},
      ${data.status}, ${data.checkedCount}, ${data.passedCount}, ${data.failedCount},
      ${JSON.stringify(data.failureSamples)}
    )
    RETURNING *
  `
  return mapRuleResult(rows[0])
}

export async function getQaRuleResults(qaRunId: string): Promise<QaRuleResult[]> {
  const rows = await db.sql<QaRuleResultRow>`
    SELECT * FROM qa_rule_results WHERE qa_run_id = ${qaRunId} ORDER BY created_at ASC
  `
  return rows.map(mapRuleResult)
}

// ── Dataset Queries (for reading items) ──

export async function getCrawlItems(runId: string, offset = 0, limit = 500): Promise<{ id: number; item: Record<string, any> }[]> {
  const rows = await db.sql<{ id: number; item: any }>`
    SELECT id, item FROM crawl_items WHERE run_id = ${runId} ORDER BY id ASC OFFSET ${offset} LIMIT ${limit}
  `
  return rows.map((r) => ({
    id: Number(r.id),
    item: typeof r.item === "string" ? JSON.parse(r.item) : r.item,
  }))
}

export async function getCrawlItemCount(runId: string): Promise<number> {
  const rows = await db.sql<{ count: string | number }>`
    SELECT COUNT(*) as count FROM crawl_items WHERE run_id = ${runId}
  `
  return Number(rows[0]?.count ?? 0)
}

// ── Dataset-level aggregation queries ──

export async function getDatasetStats(runId: string, fieldPath: string): Promise<{
  totalCount: number
  missingCount: number
  uniqueCount: number
  duplicateCount: number
}> {
  const total = await getCrawlItemCount(runId)

  const missingRows = await db.sql<{ count: string | number }>`
    SELECT COUNT(*) as count FROM crawl_items
    WHERE run_id = ${runId}
    AND NOT (item @> ${JSON.stringify({ [fieldPath.split(".")[0]]: null })}::jsonb)
  `

  const uniqueRows = await db.sql<{ count: string | number }>`
    SELECT COUNT(DISTINCT (item->>${fieldPath})) as count FROM crawl_items WHERE run_id = ${runId}
  `

  const missing = Number(missingRows[0]?.count ?? 0)
  const unique = Number(uniqueRows[0]?.count ?? 0)
  const duplicate = total - unique

  return { totalCount: total, missingCount: missing, uniqueCount: unique, duplicateCount: duplicate }
}
