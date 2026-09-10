import { NextResponse } from "next/server"
import { auth } from "@/auth"
import { db } from "@/lib/prisma"

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await auth()
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const { id: runId } = await params

  try {
    // Get latest QA run for this crawl run
    const qaRunRows = await db.sql<{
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
    }>`
      SELECT * FROM qa_runs WHERE run_id = ${runId} ORDER BY created_at DESC LIMIT 1
    `

    if (!qaRunRows[0]) {
      return NextResponse.json({ data: null })
    }

    const qaRun = qaRunRows[0]

    // Get rule results
    const ruleResultRows = await db.sql<{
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
    }>`
      SELECT * FROM qa_rule_results WHERE qa_run_id = ${qaRun.id} ORDER BY created_at ASC
    `

    function normalizeSamples(raw: any) {
      const parsed = typeof raw === "string" ? (() => { try { return JSON.parse(raw) } catch { return [] } })() : (raw || [])
      if (!Array.isArray(parsed)) return []
      return parsed.map((s: any) => ({
        itemId: Number(s.itemId ?? s.item_id ?? 0),
        fieldPath: typeof s.fieldPath === "string" ? s.fieldPath : typeof s.field_path === "string" ? s.field_path : "",
        message: String(s.message || ""),
      }))
    }

    const ruleResults = ruleResultRows.map((r) => ({
      id: r.id,
      qaRunId: r.qa_run_id,
      ruleId: r.rule_id,
      ruleName: r.rule_name,
      ruleOperator: r.rule_operator,
      ruleSeverity: r.rule_severity,
      status: r.status,
      checkedCount: Number(r.checked_count),
      passedCount: Number(r.passed_count),
      failedCount: Number(r.failed_count),
      failureSamples: normalizeSamples(r.failure_samples),
      createdAt: r.created_at,
    }))

    return NextResponse.json({
      data: {
        qaRun: {
          id: String(qaRun.id),
          runId: String(qaRun.run_id),
          configId: qaRun.config_id ? String(qaRun.config_id) : null,
          configVersion: Number(qaRun.config_version) || 0,
          status: String(qaRun.status),
          checkedCount: Number(qaRun.checked_count) || 0,
          passedCount: Number(qaRun.passed_count) || 0,
          failedCount: Number(qaRun.failed_count) || 0,
          warningCount: Number(qaRun.warning_count) || 0,
          infoCount: Number(qaRun.info_count) || 0,
          failureRate: Number(qaRun.failure_rate) || 0,
          failureSamples: normalizeSamples(qaRun.failure_samples),
          errorMessage: qaRun.error_message ? String(qaRun.error_message) : null,
          startedAt: qaRun.started_at ? String(qaRun.started_at) : null,
          finishedAt: qaRun.finished_at ? String(qaRun.finished_at) : null,
          createdAt: String(qaRun.created_at),
          ruleResults,
        },
      },
    })
  } catch (error) {
    console.error("Error fetching QA data:", error)
    return NextResponse.json({ data: null })
  }
}
