"use server"

import { Permissions } from "@/lib/rbac/permissions"
import { requireActionPermission } from "@/lib/action-auth"
import {
  createQaConfig,
  getQaConfigBySpider,
  getQaConfigById,
  toggleQaConfig,
  incrementQaConfigVersion,
  getQaRules,
  createQaRule,
  updateQaRule,
  deleteQaRule,
  getQaRunByCrawlRun,
  getQaRunById,
  getQaRuleResults,
  getQaRunsBySpider,
  createQaRun,
  updateQaRunStatus,
  updateCrawlRunQaStatus,
  createQaRuleResult,
  getCrawlItems,
  getCrawlItemCount,
} from "../queries/qa-queries"
import { evaluateRule, computeOverallStatus } from "../engine/rule-engine"
import type { CreateQaRuleInput, UpdateQaRuleInput, QaFailureSample, QaRuleStatus } from "../types"

export async function getQaConfigForSpiderAction(spiderId: string) {
  const auth = await requireActionPermission(Permissions.QA_VIEW)
  if (auth.error) return { success: false, error: auth.error }

  const config = await getQaConfigBySpider(spiderId)
  if (!config) return { success: true, data: null }

  const rules = await getQaRules(config.id)
  return { success: true, data: { ...config, rules } }
}

export async function createQaConfigAction(spiderId: string) {
  const auth = await requireActionPermission(Permissions.QA_CREATE)
  if (auth.error) return { success: false, error: auth.error }

  const config = await createQaConfig(spiderId)
  return { success: true, data: config }
}

export async function toggleQaConfigAction(id: string, enabled: boolean) {
  const auth = await requireActionPermission(Permissions.QA_UPDATE)
  if (auth.error) return { success: false, error: auth.error }

  await toggleQaConfig(id, enabled)
  return { success: true }
}

export async function addQaRuleAction(input: CreateQaRuleInput) {
  const auth = await requireActionPermission(Permissions.QA_UPDATE)
  if (auth.error) return { success: false, error: auth.error }

  const rule = await createQaRule(input)
  return { success: true, data: rule }
}

export async function updateQaRuleAction(input: UpdateQaRuleInput) {
  const auth = await requireActionPermission(Permissions.QA_UPDATE)
  if (auth.error) return { success: false, error: auth.error }

  const rule = await updateQaRule(input)
  return { success: true, data: rule }
}

export async function deleteQaRuleAction(id: string) {
  const auth = await requireActionPermission(Permissions.QA_DELETE)
  if (auth.error) return { success: false, error: auth.error }

  await deleteQaRule(id)
  return { success: true }
}

export async function getQaRunForCrawlRunAction(runId: string) {
  const auth = await requireActionPermission(Permissions.QA_VIEW)
  if (auth.error) return { success: false, error: auth.error }

  const qaRun = await getQaRunByCrawlRun(runId)
  if (!qaRun) return { success: true, data: null }

  const ruleResults = await getQaRuleResults(qaRun.id)
  return { success: true, data: { ...qaRun, ruleResults } }
}

export async function getQaRunDetailsAction(qaRunId: string) {
  const auth = await requireActionPermission(Permissions.QA_VIEW)
  if (auth.error) return { success: false, error: auth.error }

  const qaRun = await getQaRunById(qaRunId)
  if (!qaRun) return { success: false, error: "QA run not found" }

  const ruleResults = await getQaRuleResults(qaRun.id)
  return { success: true, data: { ...qaRun, ruleResults } }
}

export async function getQaRunHistoryAction(spiderId: string) {
  const auth = await requireActionPermission(Permissions.QA_VIEW)
  if (auth.error) return { success: false, error: auth.error }

  const runs = await getQaRunsBySpider(spiderId)
  return { success: true, data: runs }
}

export async function rerunQaAction(runId: string) {
  const auth = await requireActionPermission(Permissions.QA_RUN)
  if (auth.error) return { success: false, error: auth.error }

  // Find the spider for this run
  const { db } = await import("@/lib/prisma")
  const runRows = await db.sql<{ spider_name: string; project_id: string; status: string }>`
    SELECT spider_name, project_id, status FROM crawl_runs WHERE id = ${runId}
  `
  if (!runRows[0]) return { success: false, error: "Run not found" }
  if (runRows[0].status !== "SUCCEEDED" && runRows[0].status !== "FAILED") {
    return { success: false, error: "Only completed runs can be re-validated" }
  }

  // Check items exist
  const itemCount = await getCrawlItemCount(runId)
  if (itemCount === 0) return { success: false, error: "Run has no items to validate" }

  // Find spider and QA config
  const crawlerRows = await db.sql<{ id: string }>`
    SELECT id FROM crawlers WHERE project_id = ${runRows[0].project_id} AND spider_name = ${runRows[0].spider_name}
  `
  if (!crawlerRows[0]) return { success: false, error: "Spider not found" }

  const config = await getQaConfigBySpider(crawlerRows[0].id)
  if (!config) return { success: false, error: "No QA configuration found for this spider" }

  const rules = await getQaRules(config.id)
  const enabledRules = rules.filter((r) => r.enabled)
  if (enabledRules.length === 0) return { success: false, error: "No enabled QA rules" }

  // Set qa_status to RUNNING immediately
  await updateCrawlRunQaStatus(runId, "RUNNING")

  // Create QA run
  const qaRun = await createQaRun(runId, config.id, config.version)

  // Evaluate rules in batches
  const BATCH = 500
  let offset = 0
  const ruleAccumulators: Record<string, { checked: number; passed: number; failed: number; samples: QaFailureSample[] }> = {}
  for (const rule of enabledRules) {
    ruleAccumulators[rule.id] = { checked: 0, passed: 0, failed: 0, samples: [] }
  }

  while (true) {
    const items = await getCrawlItems(runId, offset, BATCH)
    if (items.length === 0) break

    const itemData = items.map((i) => ({ ...i.item, _id: i.id }))

    for (const rule of enabledRules) {
      const result = evaluateRule(rule.operator, rule.configuration, rule.fieldPath || "", itemData)
      const acc = ruleAccumulators[rule.id]
      acc.checked += result.checkedCount
      acc.passed += result.passedCount
      acc.failed += result.failedCount
      acc.samples.push(...result.failureSamples)
    }

    offset += BATCH
    if (items.length < BATCH) break
  }

  // Store rule results and compute overall status
  const ruleResults: { status: QaRuleStatus; ruleSeverity: string }[] = []
  let totalChecked = 0
  let totalPassed = 0
  let totalFailed = 0
  let totalWarnings = 0
  let totalInfo = 0
  const allSamples: QaFailureSample[] = []

  for (const rule of enabledRules) {
    const acc = ruleAccumulators[rule.id]
    const ruleFailed = acc.failed > 0
    const status = ruleFailed ? "FAILED" : "PASSED"

    ruleResults.push({ status: status as QaRuleStatus, ruleSeverity: rule.severity })
    totalChecked += acc.checked
    totalPassed += acc.passed
    totalFailed += acc.failed
    if (ruleFailed && rule.severity === "warning") totalWarnings += acc.failed
    if (ruleFailed && rule.severity === "info") totalInfo += acc.failed
    allSamples.push(...acc.samples.slice(0, 10))

    await createQaRuleResult({
      qaRunId: qaRun.id,
      ruleId: rule.id,
      ruleName: rule.name,
      ruleOperator: rule.operator,
      ruleSeverity: rule.severity,
      status: status as any,
      checkedCount: acc.checked,
      passedCount: acc.passed,
      failedCount: acc.failed,
      failureSamples: acc.samples.slice(0, 10),
    })
  }

  const overallStatus = computeOverallStatus(ruleResults)
  const failureRate = totalChecked > 0 ? (totalFailed / totalChecked) * 100 : 0

  await updateQaRunStatus(qaRun.id, overallStatus as any, {
    checkedCount: totalChecked,
    passedCount: totalPassed,
    failedCount: totalFailed,
    warningCount: totalWarnings,
    infoCount: totalInfo,
    failureRate,
    failureSamples: allSamples.slice(0, 10),
  })

  await updateCrawlRunQaStatus(runId, overallStatus)

  // Dispatch QA completion notification asynchronously
  const { notifyQaEvent } = await import("@/lib/notifications/dispatcher")
  notifyQaEvent(runId, {
    status: overallStatus,
    checked: totalChecked,
    passed: totalPassed,
    failed: totalFailed,
    warnings: totalWarnings,
    failureRate,
  }).catch((err) => console.error("[QA] Failed to send QA notification:", err))

  return { success: true, data: { qaRunId: qaRun.id, status: overallStatus } }
}
