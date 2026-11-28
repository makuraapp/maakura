"use client"

import { useMemo, useState, useEffect } from "react"
import {
  CheckCircle2,
  XCircle,
  Clock,
  RotateCw,
  Server,
  Activity,
  ShieldCheck,
  Flag,
  ArrowRight,
  Terminal,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { CopyButton } from "@/components/shared/copy-button"
import { cn, formatDuration, truncateId } from "@/lib/utils"
import type { CrawlRun, CrawlStat } from "../types"
import type { QaRun, QaRuleResult } from "@/features/qa/types"

export type StepState = "completed" | "running" | "failed" | "pending"

export interface TimelineStep {
  id: string
  title: string
  label: string
  description: string
  detail?: string
  state: StepState
  icon: React.ComponentType<{ className?: string }>
  targetTab?: string
}

interface RunLifecycleTimelineProps {
  run: CrawlRun
  stats?: CrawlStat | null
  qaData?: { qaRun: QaRun & { ruleResults: QaRuleResult[] } } | null
  runningQa?: boolean
  itemsCount?: number
  onSelectTab?: (tab: string) => void
  variant?: "full" | "compact"
  className?: string
}

export function RunLifecycleTimeline({
  run,
  stats,
  qaData,
  runningQa = false,
  itemsCount = 0,
  onSelectTab,
  variant = "full",
  className,
}: RunLifecycleTimelineProps) {
  // Live timer for active runs
  const [now, setNow] = useState<number>(Date.now())
  const isCrawlRunning = run.status === "RUNNING"
  const isStarting = run.status === "STARTING"
  const isQueued = run.status === "QUEUED"
  const isTerminal = ["SUCCEEDED", "FAILED", "TIMEOUT", "CANCELLED", "LOST", "STARTUP_FAILED"].includes(run.status)
  const isRunFailed = ["FAILED", "TIMEOUT", "LOST", "STARTUP_FAILED"].includes(run.status)
  const isSucceeded = run.status === "SUCCEEDED"

  useEffect(() => {
    if (isTerminal) return
    const interval = setInterval(() => {
      setNow(Date.now())
    }, 1000)
    return () => clearInterval(interval)
  }, [isTerminal])

  // QA metrics
  const qaRun = qaData?.qaRun
  const isQaRunning = Boolean(runningQa || run.qaStatus === "RUNNING")
  const isQaFailed = Boolean(run.qaStatus === "FAILED" || qaRun?.status === "FAILED")
  const isQaPassed = Boolean(
    run.qaStatus === "PASSED" ||
    (run.qaStatus as string) === "WARNING" ||
    (run.qaStatus as string) === "PASSED_WITH_WARNINGS" ||
    qaRun?.status === "PASSED"
  )
  const qaChecked = qaRun?.checkedCount ?? 0
  const qaPassed = qaRun?.passedCount ?? 0

  const failedRules =
    qaRun?.ruleResults?.filter((r) => r.status === "FAILED" || r.status === "ERROR") || []
  const qaFailureReason =
    failedRules.length > 0
      ? failedRules
          .map((r) =>
            r.ruleName
              ? `${r.ruleName}${r.failedCount ? ` (${r.failedCount} items)` : ""}`
              : "Rule failed"
          )
          .join(", ")
      : qaRun?.errorMessage || (qaRun?.failedCount ? `${qaRun.failedCount} items failed` : null)

  const s = stats?.stats || {}
  const finishReason = s["finish_reason"] ? String(s["finish_reason"]) : null
  const totalItems = Math.max(
    itemsCount,
    run.itemsCount ?? 0,
    run.itemCount ?? 0,
    Number(s["item_scraped_count"] ?? s["item_count"] ?? 0)
  )

  // Step states calculation
  const queuedState: StepState =
    isRunFailed && !run.startedAt && isQueued
      ? "failed"
      : isQueued
      ? "running"
      : "completed"

  const startingState: StepState = isQueued
    ? "pending"
    : isStarting
    ? run.status === "STARTUP_FAILED"
      ? "failed"
      : "running"
    : run.status === "STARTUP_FAILED"
    ? "failed"
    : "completed"

  const runningState: StepState =
    isQueued || isStarting
      ? "pending"
      : isCrawlRunning
      ? "running"
      : isRunFailed && !isQaFailed && !run.startedAt
      ? "failed"
      : isRunFailed && !isQaFailed
      ? "failed"
      : "completed"

  const qaState: StepState =
    isQueued || isStarting || isCrawlRunning
      ? "pending"
      : isQaRunning
      ? "running"
      : isQaFailed
      ? "failed"
      : isQaPassed || isSucceeded
      ? "completed"
      : isRunFailed
      ? "pending"
      : "completed"

  const completionState: StepState =
    isRunFailed || isQaFailed
      ? "failed"
      : isSucceeded && !isQaRunning
      ? "completed"
      : "pending"

  // Live crawl duration
  const activeDurationStr = run.startedAt
    ? formatDuration(run.startedAt, run.finishedAt || now)
    : "Pending"

  const steps: TimelineStep[] = useMemo(
    () => [
      {
        id: "QUEUED",
        title: "Queued",
        label: "Job Queued",
        description: isQueued
          ? "Waiting in job queue"
          : run.createdAt
          ? "Submitted to queue"
          : "Awaiting worker",
        detail: run.createdAt ? undefined : undefined,
        state: queuedState,
        icon: Clock,
        targetTab: "overview",
      },
      {
        id: "STARTING",
        title: "Starting",
        label: "Worker Init",
        description: run.status === "STARTUP_FAILED"
          ? "Startup failed"
          : isStarting
          ? "Launching container..."
          : run.containerId
          ? `Container ${truncateId(run.containerId, 10)}`
          : "Container launched",
        state: startingState,
        icon: Server,
        targetTab: "overview",
      },
      {
        id: "RUNNING",
        title: "Running",
        label: "Spider Crawling",
        description: isCrawlRunning
          ? totalItems > 0
            ? `${totalItems.toLocaleString()} items scraped`
            : "Spider actively crawling"
          : isTerminal
          ? totalItems > 0
            ? `${totalItems.toLocaleString()} items extracted`
            : "Crawl completed"
          : "Spider execution",
        detail: isCrawlRunning ? activeDurationStr : undefined,
        state: runningState,
        icon: Activity,
        targetTab: "requests",
      },
      {
        id: "QA_CHECK",
        title: "QA Checking",
        label: "QA Validation",
        description: isQaRunning
          ? "Evaluating QA rules..."
          : isQaFailed
          ? qaFailureReason || "Validation checks failed"
          : qaChecked > 0
          ? `${qaPassed}/${qaChecked} rules passed`
          : isQaPassed
          ? "Quality verified"
          : isTerminal
          ? "Validation complete"
          : "Quality validation",
        state: qaState,
        icon: ShieldCheck,
        targetTab: "qa",
      },
      {
        id: "COMPLETION",
        title:
          isSucceeded && !isQaFailed
            ? "Completed"
            : isRunFailed || isQaFailed
            ? run.status === "TIMEOUT"
              ? "Timed Out"
              : run.status === "CANCELLED"
              ? "Cancelled"
              : "Failed"
            : "Completed",
        label: "Terminal Status",
        description:
          isSucceeded && !isQaFailed
            ? finishReason
              ? `Reason: ${finishReason}`
              : "Finished cleanly"
            : isRunFailed || isQaFailed
            ? run.error || (isQaFailed ? "QA validation failed" : "Execution error")
            : "Awaiting completion",
        detail: run.exitCode !== null ? `Exit code ${run.exitCode}` : undefined,
        state: completionState,
        icon: isRunFailed || isQaFailed ? XCircle : CheckCircle2,
        targetTab: "overview",
      },
    ],
    [
      isQueued,
      isStarting,
      isCrawlRunning,
      isTerminal,
      isRunFailed,
      isSucceeded,
      isQaRunning,
      isQaFailed,
      isQaPassed,
      run.createdAt,
      run.containerId,
      run.status,
      run.error,
      run.exitCode,
      totalItems,
      activeDurationStr,
      qaChecked,
      qaPassed,
      qaFailureReason,
      finishReason,
      queuedState,
      startingState,
      runningState,
      qaState,
      completionState,
    ]
  )

  const isCompact = variant === "compact"

  return (
    <div
      role="region"
      aria-label="Execution Lifecycle Timeline"
      className={cn(
        "rounded-md border border-border bg-card/75 backdrop-blur-xs transition-all",
        isCompact ? "p-3 sm:p-3.5 space-y-2.5" : "p-4 sm:p-5 space-y-4",
        className
      )}
    >
      {/* Timeline Header Strip */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-border/70">
        <div className="flex items-center gap-2">
          <Activity className="size-4 shrink-0 text-primary" />
          <span className="font-semibold text-xs text-foreground tracking-tight">
            Execution Lifecycle
          </span>
          <span className="text-[11px] text-muted-foreground hidden sm:inline">
            — Pipeline status timeline
          </span>
        </div>

        {/* Runtime Diagnostics Pill Chips */}
        <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-muted-foreground">
          {run.containerId && (
            <div className="flex items-center gap-1 bg-muted/40 px-2 py-0.5 rounded border border-border/60">
              <span className="text-muted-foreground font-sans text-[11px]">Container:</span>
              <span className="text-foreground font-semibold text-[11px]">
                {truncateId(run.containerId, 10)}
              </span>
              <CopyButton value={run.containerId} size="icon-xs" />
            </div>
          )}
          {run.workerId && (
            <div className="flex items-center gap-1 bg-muted/40 px-2 py-0.5 rounded border border-border/60">
              <span className="text-muted-foreground font-sans text-[11px]">Worker:</span>
              <span className="text-foreground text-[11px]">{run.workerId}</span>
            </div>
          )}
          {run.exitCode !== null && (
            <div className="flex items-center gap-1 bg-muted/40 px-2 py-0.5 rounded border border-border/60">
              <span className="text-muted-foreground font-sans text-[11px]">Exit:</span>
              <span
                className={cn(
                  "font-bold text-[11px]",
                  run.exitCode === 0
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-rose-600 dark:text-rose-400"
                )}
              >
                {run.exitCode}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* ── Visual Timeline Track (Nodes + Connecting Lines) ── */}
      <div className="relative pt-1 pb-1">
        <ol className="grid grid-cols-1 sm:grid-cols-5 gap-3 sm:gap-2 relative">
          {steps.map((step, idx) => {
            const isDone = step.state === "completed"
            const isActive = step.state === "running"
            const isError = step.state === "failed"
            const isPending = step.state === "pending"
            const Icon = step.icon

            const hasNext = idx < steps.length - 1
            const nextStep = hasNext ? steps[idx + 1] : null
            const isConnectorActive = isDone && nextStep && (nextStep.state === "completed" || nextStep.state === "running")
            const isConnectorFailed = isError || (nextStep && nextStep.state === "failed")

            return (
              <li
                key={step.id}
                onClick={() => {
                  if (step.targetTab && onSelectTab) {
                    onSelectTab(step.targetTab)
                  }
                }}
                className={cn(
                  "relative flex flex-col justify-between rounded-md p-3 transition-all cursor-pointer group",
                  "border text-xs select-none",
                  isDone
                    ? "border-emerald-500/25 bg-emerald-500/5 hover:bg-emerald-500/10 text-emerald-950 dark:text-emerald-200"
                    : isActive
                    ? "border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/15 text-amber-950 dark:text-amber-200 ring-1 ring-amber-500/30"
                    : isError
                    ? "border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/15 text-rose-950 dark:text-rose-200"
                    : "border-border/60 bg-muted/20 hover:bg-muted/30 text-muted-foreground"
                )}
              >
                {/* Connector line for desktop (runs behind from node to node) */}
                {hasNext && (
                  <div
                    aria-hidden="true"
                    className="hidden sm:block absolute top-[21px] left-[calc(100%-8px)] w-[16px] z-10 pointer-events-none"
                  >
                    <div
                      className={cn(
                        "h-[2px] w-full transition-colors",
                        isConnectorActive
                          ? "bg-emerald-500 dark:bg-emerald-400"
                          : isConnectorFailed
                          ? "bg-rose-500/60 dark:bg-rose-400/60"
                          : isActive
                          ? "bg-amber-500/60 dark:bg-amber-400/60"
                          : "bg-border/60"
                      )}
                    />
                  </div>
                )}

                {/* Node Row: Circle indicator + Title + State Icon */}
                <div className="flex items-center justify-between gap-1.5 mb-1.5">
                  <div className="flex items-center gap-2 min-w-0">
                    {/* Circle Node Indicator */}
                    <span
                      className={cn(
                        "size-5 rounded-full flex items-center justify-center text-[10px] font-mono font-bold shrink-0 transition-transform group-hover:scale-105",
                        isDone
                          ? "bg-emerald-600 text-white shadow-xs"
                          : isActive
                          ? "bg-amber-500 text-amber-950 ring-2 ring-amber-500/30 animate-pulse font-extrabold"
                          : isError
                          ? "bg-rose-600 text-white shadow-xs"
                          : "bg-muted text-muted-foreground/70 border border-border"
                      )}
                    >
                      {idx + 1}
                    </span>

                    <span className="font-semibold text-xs tracking-tight truncate">
                      {step.title}
                    </span>
                  </div>

                  {/* Right Status Icon */}
                  <div className="shrink-0 flex items-center">
                    {isDone ? (
                      <CheckCircle2 className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                    ) : isActive ? (
                      <RotateCw className="size-3.5 text-amber-600 dark:text-amber-400 animate-spin" />
                    ) : isError ? (
                      <XCircle className="size-3.5 text-rose-600 dark:text-rose-400" />
                    ) : (
                      <Clock className="size-3.5 text-muted-foreground/40" />
                    )}
                  </div>
                </div>

                {/* Description & Timing Details */}
                <div className="space-y-0.5 mt-auto">
                  <p
                    className={cn(
                      "text-[11px] leading-tight line-clamp-2 transition-colors",
                      isDone
                        ? "text-emerald-800/80 dark:text-emerald-300/80"
                        : isActive
                        ? "text-amber-800/90 dark:text-amber-300/90"
                        : isError
                        ? "text-rose-800/90 dark:text-rose-300/90"
                        : "text-muted-foreground"
                    )}
                  >
                    {step.description}
                  </p>
                  {step.detail && (
                    <span className="text-[10px] font-mono opacity-80 block truncate">
                      {step.detail}
                    </span>
                  )}
                </div>
              </li>
            )
          })}
        </ol>
      </div>
    </div>
  )
}
