"use client"

import { Check, X, AlertTriangle, Info, Clock } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"
import { RelativeTime } from "@/components/shared/relative-time"
import type { QaRun, QaRuleResult } from "../types"
import { QaStatusBadge } from "./qa-status-badge"

interface QaResultsViewProps {
  qaRun: QaRun & { ruleResults: QaRuleResult[] }
}

export function QaResultsView({ qaRun }: QaResultsViewProps) {
  const hasResults = qaRun.ruleResults && qaRun.ruleResults.length > 0

  return (
    <div className="space-y-4">
      {/* Summary */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <div className="rounded-md border border-border p-3 text-center">
          <div className="text-lg font-bold text-foreground">{qaRun.checkedCount}</div>
          <div className="text-[10px] text-muted-foreground">Checked</div>
        </div>
        <div className="rounded-md border border-emerald-200 bg-emerald-50 dark:bg-emerald-950 dark:border-emerald-800 p-3 text-center">
          <div className="text-lg font-bold text-emerald-700 dark:text-emerald-300">{qaRun.passedCount}</div>
          <div className="text-[10px] text-emerald-600 dark:text-emerald-400">Passed</div>
        </div>
        <div className="rounded-md border border-red-200 bg-red-50 dark:bg-red-950 dark:border-red-800 p-3 text-center">
          <div className="text-lg font-bold text-red-700 dark:text-red-300">{qaRun.failedCount}</div>
          <div className="text-[10px] text-red-600 dark:text-red-400">Failed</div>
        </div>
        <div className="rounded-md border border-amber-200 bg-amber-50 dark:bg-amber-950 dark:border-amber-800 p-3 text-center">
          <div className="text-lg font-bold text-amber-700 dark:text-amber-300">{qaRun.warningCount}</div>
          <div className="text-[10px] text-amber-600 dark:text-amber-400">Warnings</div>
        </div>
        <div className="rounded-md border border-border p-3 text-center">
          <div className="text-lg font-bold text-foreground">{qaRun.failureRate.toFixed(1)}%</div>
          <div className="text-[10px] text-muted-foreground">Failure Rate</div>
        </div>
      </div>

      {/* Timing */}
      <div className="flex items-center gap-4 text-xs text-muted-foreground">
        <div className="flex items-center gap-1">
          <Clock className="size-3" />
          <span>Started <RelativeTime date={qaRun.startedAt} fallback="—" /></span>
        </div>
        {qaRun.finishedAt && (
          <div className="flex items-center gap-1">
            <span>Finished <RelativeTime date={qaRun.finishedAt} fallback="—" /></span>
          </div>
        )}
        <Badge variant="outline" className="text-[10px] font-mono">
          Config v{qaRun.configVersion}
        </Badge>
      </div>

      {/* Error */}
      {qaRun.errorMessage && (
        <div className="p-3 rounded-md bg-destructive/10 text-destructive text-xs border border-destructive/20">
          {qaRun.errorMessage}
        </div>
      )}

      {/* Rule Results */}
      {hasResults ? (
        <div className="space-y-1.5">
          {qaRun.ruleResults.map((result) => (
            <RuleResultRow key={result.id} result={result} />
          ))}
        </div>
      ) : (
        <div className="text-xs text-muted-foreground text-center py-4">
          No rule results available
        </div>
      )}

      {/* Failure Samples */}
      {qaRun.failureSamples && qaRun.failureSamples.length > 0 && (
        <div className="space-y-2">
          <h4 className="text-xs font-semibold text-foreground">Failure Samples</h4>
          <div className="max-h-48 overflow-y-auto space-y-1">
            {qaRun.failureSamples.map((sample, i) => (
              <div key={i} className="text-xs p-2 rounded bg-muted/30 border border-border/50 font-mono">
                <span className="text-muted-foreground">Item #{sample.itemId}</span>
                {sample.fieldPath && <span className="text-muted-foreground"> · {sample.fieldPath}</span>}
                <span className="text-foreground"> — {sample.message}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function RuleResultRow({ result }: { result: QaRuleResult }) {
  const isPassed = result.status === "PASSED"
  const isFailed = result.status === "FAILED"
  const isWarning = isFailed && result.ruleSeverity === "warning"
  const isInfo = isFailed && result.ruleSeverity === "info"

  return (
    <div
      className={cn(
        "flex items-center gap-3 px-3 py-2 rounded-md border text-xs",
        isPassed && "bg-emerald-50/50 border-emerald-200 dark:bg-emerald-950/30 dark:border-emerald-800",
        isWarning && "bg-amber-50/50 border-amber-200 dark:bg-amber-950/30 dark:border-amber-800",
        isInfo && "bg-blue-50/50 border-blue-200 dark:bg-blue-950/30 dark:border-blue-800",
        isFailed && !isWarning && !isInfo && "bg-red-50/50 border-red-200 dark:bg-red-950/30 dark:border-red-800",
      )}
    >
      {isPassed ? (
        <Check className="size-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
      ) : isWarning ? (
        <AlertTriangle className="size-4 text-amber-600 dark:text-amber-400 shrink-0" />
      ) : isInfo ? (
        <Info className="size-4 text-blue-600 dark:text-blue-400 shrink-0" />
      ) : (
        <X className="size-4 text-red-600 dark:text-red-400 shrink-0" />
      )}
      <span className="font-medium text-foreground flex-1">{result.ruleName}</span>
      <Badge variant="outline" className="text-[10px] px-1 py-0 font-mono">
        {result.ruleOperator}
      </Badge>
      <span className="text-muted-foreground tabular-nums">
        {result.passedCount}/{result.checkedCount}
      </span>
    </div>
  )
}
