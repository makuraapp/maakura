"use client"

import { useState } from "react"
import Link from "next/link"
import {
  Layers,
  Box,
  Hash,
  GitCommit,
  GitBranch,
  Clock,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  FileCode,
  User,
  Bug,
  Play,
  ArrowRight,
  Database,
  Timer,
  Terminal,
  RotateCw,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { CopyButton } from "@/components/shared/copy-button"
import { StatTile } from "@/components/shared/stat-tile"
import { RelativeTime } from "@/components/shared/relative-time"
import { StatusBadge } from "@/components/shared/status-badge"
import {
  cardPanel,
  sectionHeader,
  statTileLabel,
  statTileValue,
} from "@/lib/ui-classes"
import { cn, formatDuration, truncateId } from "@/lib/utils"
import type { Deployment } from "../types"
import type { CrawlRun } from "@/features/runs/types"

interface DeploymentOverviewProps {
  deployment: Deployment
  projectId: string
  runs?: CrawlRun[]
  onSelectTab?: (tab: string) => void
}

// 5 Structured stages for the build lifecycle
const BUILD_STAGES = [
  { key: "QUEUED", label: "Queued" },
  { key: "CLONING", label: "Cloning Git" },
  { key: "BUILDING", label: "Building Image" },
  { key: "STORING", label: "Storing Artifacts" },
  { key: "READY", label: "Ready" },
] as const

const STAGE_ORDER: Record<string, number> = {
  QUEUED: 0,
  CLONING: 1,
  BUILDING: 2,
  STORING: 3,
  VALIDATING: 3,
  READY: 4,
}

export function DeploymentOverview({
  deployment,
  projectId,
  runs = [],
  onSelectTab,
}: DeploymentOverviewProps) {
  const isReady = deployment.status === "READY"
  const isFailed = deployment.status === "FAILED" || deployment.status === "CANCELLED"
  const isBuilding = ["QUEUED", "CLONING", "BUILDING", "STORING", "VALIDATING"].includes(deployment.status)

  const currentStepIndex = isReady
    ? 4
    : isFailed
    ? Math.min(STAGE_ORDER[deployment.status] ?? 2, 4)
    : STAGE_ORDER[deployment.status] ?? 0

  const changedFiles: string[] = (deployment.metadata?.changedFiles as string[]) || []
  const commitMessage: string = (deployment.metadata?.commitMessage as string) || ""
  const pusher: string = (deployment.metadata?.pusher as string) || ""

  const durationStr = formatDuration(
    deployment.buildStartedAt || deployment.createdAt,
    deployment.buildFinishedAt
  )

  return (
    <div className="space-y-6 w-full">
      {/* 1. Build Lifecycle Stepper */}
      <div className={cn(cardPanel, "p-5")}>
        <div className="flex items-center justify-between mb-4">
          <h3 className={sectionHeader}>
            <Layers className="size-4 text-primary shrink-0" />
            <span>Build Lifecycle</span>
          </h3>
          <span className="text-xs font-mono text-muted-foreground">
            Duration: <span className="text-foreground font-semibold">{durationStr}</span>
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
          {BUILD_STAGES.map((stage, idx) => {
            const isCompleted = isReady || idx < currentStepIndex
            const isCurrent = idx === currentStepIndex && !isReady
            const isFailedStage = isFailed && idx === currentStepIndex

            return (
              <div
                key={stage.key}
                className={cn(
                  "flex flex-col p-3 rounded-md border text-xs transition-colors",
                  isFailedStage
                    ? "border-rose-500/50 bg-rose-500/10 text-rose-950 dark:text-rose-200"
                    : isCurrent
                    ? "border-amber-500/50 bg-amber-500/10 text-amber-950 dark:text-amber-200"
                    : isCompleted
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-950 dark:text-emerald-200"
                    : "border-border/60 bg-muted/10 text-muted-foreground"
                )}
              >
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[10px] font-mono uppercase tracking-wider font-semibold opacity-70">
                    Step {idx + 1}
                  </span>
                  {isFailedStage ? (
                    <XCircle className="size-3.5 text-rose-500 shrink-0" />
                  ) : isCompleted ? (
                    <CheckCircle2 className="size-3.5 text-emerald-500 shrink-0" />
                  ) : isCurrent ? (
                    <RotateCw className="size-3.5 text-amber-500 shrink-0 animate-spin" />
                  ) : (
                    <span className="size-2 rounded-full bg-muted-foreground/30 shrink-0" />
                  )}
                </div>
                <span className="font-semibold text-xs truncate">
                  {stage.key === "READY" && isFailed ? "Failed" : stage.label}
                </span>
                <span className="text-[10px] opacity-75 mt-0.5">
                  {isFailedStage
                    ? "Build failed"
                    : isCompleted
                    ? "Completed"
                    : isCurrent
                    ? "In progress"
                    : "Pending"}
                </span>
              </div>
            )
          })}
        </div>
      </div>

      {/* 2. Top Metric Tiles */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatTile
          label="Build Duration"
          value={durationStr}
          description="Total compile and build time"
          icon={Timer}
          iconClassName="text-amber-500"
        />
        <StatTile
          label="Crawl Runs Used"
          value={deployment.runsCount ?? 0}
          description="Executions with this image"
          icon={Play}
          iconClassName="text-emerald-500"
        />
        <StatTile
          label="Git Branch"
          value={
            <span className="text-sm font-semibold truncate block">
              {deployment.gitBranch || "main"}
            </span>
          }
          description="Source commit reference"
          icon={GitBranch}
          iconClassName="text-blue-500"
        />
        <StatTile
          label="Docker Image"
          value={
            <span className="text-sm font-semibold truncate block">
              {deployment.version || "v1"}
            </span>
          }
          description="Container registry tag"
          icon={Box}
          iconClassName="text-indigo-500"
        />
      </div>

      {/* 3. Build Failure Diagnostics Banner */}
      {deployment.error && (
        <div className="p-4 rounded-md border border-destructive/30 bg-destructive/10 text-destructive text-xs space-y-2">
          <div className="flex items-center gap-2 font-semibold text-sm">
            <AlertTriangle className="size-4 text-destructive shrink-0" />
            <span>Build Failure Diagnostics</span>
          </div>
          <pre className="font-mono text-xs whitespace-pre-wrap leading-relaxed opacity-95 bg-destructive/5 p-3 rounded border border-destructive/20 select-text overflow-x-auto">
            {deployment.error}
          </pre>
          {onSelectTab && (
            <div className="pt-1">
              <Button
                variant="outline"
                size="xs"
                onClick={() => onSelectTab("logs")}
                className="gap-1.5 text-xs cursor-pointer border-destructive/30 hover:bg-destructive/15 text-destructive"
              >
                <Terminal className="size-3" />
                <span>Inspect Full Build Logs →</span>
              </Button>
            </div>
          )}
        </div>
      )}

      {/* 4. Two-Column Detailed Specs Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Column 1: Image & Runtime Specs */}
        <div className={cn(cardPanel, "p-5 space-y-4")}>
          <h3 className={sectionHeader}>
            <Box className="size-4 text-primary shrink-0" />
            <span>Deployment Specs</span>
          </h3>

          <div className="space-y-3 text-xs">
            <div>
              <span className="text-muted-foreground block mb-0.5">Docker Image</span>
              <div className="flex items-center gap-1 font-mono text-foreground font-semibold break-all bg-muted/30 p-1.5 rounded border border-border">
                <span className="truncate">{deployment.image}</span>
                <CopyButton value={deployment.image} label="Image copied" />
              </div>
            </div>

            {deployment.imageDigest && (
              <div>
                <span className="text-muted-foreground block mb-0.5">Image Digest</span>
                <div className="flex items-center gap-1 font-mono text-muted-foreground break-all bg-muted/20 p-1.5 rounded border border-border">
                  <Hash className="size-3 text-primary shrink-0" />
                  <span className="truncate">{truncateId(deployment.imageDigest, 32)}</span>
                  <CopyButton value={deployment.imageDigest} label="Digest copied" />
                </div>
              </div>
            )}

            {deployment.spiderName && (
              <div className="flex items-center justify-between pt-1">
                <span className="text-muted-foreground flex items-center gap-1.5">
                  <Bug className="size-3.5 text-primary" />
                  <span>Associated Spider</span>
                </span>
                <Link
                  href={`/projects/${projectId}/spiders/${deployment.crawlerId || deployment.spiderName}`}
                  className="font-semibold text-primary hover:underline"
                >
                  {deployment.spiderName} →
                </Link>
              </div>
            )}

            {pusher && (
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground flex items-center gap-1.5">
                  <User className="size-3.5 text-primary" />
                  <span>Triggered By</span>
                </span>
                <span className="font-medium text-foreground">{pusher}</span>
              </div>
            )}

            <div className="pt-2 border-t border-border/60 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Triggered</span>
                <RelativeTime date={deployment.createdAt} className="text-muted-foreground font-mono" />
              </div>

              {deployment.buildStartedAt && (
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Build Started</span>
                  <span className="font-mono text-muted-foreground">
                    {new Date(deployment.buildStartedAt).toLocaleTimeString()}
                  </span>
                </div>
              )}

              {deployment.buildFinishedAt && (
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Build Finished</span>
                  <span className="font-mono text-muted-foreground">
                    {new Date(deployment.buildFinishedAt).toLocaleTimeString()}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Column 2: Git & Source Control */}
        <div className={cn(cardPanel, "p-5 space-y-4")}>
          <h3 className={sectionHeader}>
            <GitCommit className="size-4 text-primary shrink-0" />
            <span>Git & Source Control</span>
          </h3>

          <div className="space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground flex items-center gap-1.5">
                <GitBranch className="size-3.5 text-primary" />
                <span>Branch</span>
              </span>
              <Badge variant="outline" className="font-mono text-xs">
                {deployment.gitBranch || "main"}
              </Badge>
            </div>

            <div>
              <span className="text-muted-foreground block mb-0.5">Commit SHA</span>
              {deployment.gitCommit ? (
                <div className="flex items-center gap-1.5 font-mono text-foreground font-semibold bg-muted/30 p-1.5 rounded border border-border">
                  <GitCommit className="size-3.5 text-primary shrink-0" />
                  <span className="truncate">{deployment.gitCommit}</span>
                  <CopyButton value={deployment.gitCommit} label="Commit SHA copied" />
                </div>
              ) : (
                <span className="text-muted-foreground italic">Manual build (no git commit)</span>
              )}
            </div>

            {commitMessage && (
              <div>
                <span className="text-muted-foreground block mb-1">Commit Message</span>
                <p className="text-foreground italic bg-muted/20 p-2.5 rounded border border-border/80 leading-relaxed">
                  "{commitMessage}"
                </p>
              </div>
            )}

            {changedFiles.length > 0 && (
              <div className="pt-2 border-t border-border/60">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-muted-foreground flex items-center gap-1.5">
                    <FileCode className="size-3.5 text-primary" />
                    <span>Changed Files</span>
                  </span>
                  <Badge variant="outline" className="text-[10px]">
                    {changedFiles.length} files
                  </Badge>
                </div>
                <div className="max-h-28 overflow-y-auto space-y-1 font-mono text-[11px] rounded bg-muted/30 p-2 border border-border">
                  {changedFiles.slice(0, 8).map((file, idx) => (
                    <div key={idx} className="text-muted-foreground truncate">
                      • {file}
                    </div>
                  ))}
                  {changedFiles.length > 8 && (
                    <div className="text-[10px] text-muted-foreground italic pt-0.5">
                      + {changedFiles.length - 8} more files
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 5. Recent Crawl Runs on this Deployment */}
      {runs.length > 0 && (
        <div className={cn(cardPanel, "p-5 space-y-3.5")}>
          <div className="flex items-center justify-between">
            <h3 className={sectionHeader}>
              <Play className="size-4 text-primary shrink-0" />
              <span>Recent Executions on this Deployment ({runs.length})</span>
            </h3>
            <Link
              href={`/projects/${projectId}?tab=runs`}
              className="text-xs text-primary hover:underline font-semibold"
            >
              All Project Runs →
            </Link>
          </div>

          <div className="divide-y divide-border/60 rounded-md border border-border overflow-hidden">
            {runs.slice(0, 5).map((run) => (
              <div
                key={run.id}
                className="flex items-center justify-between p-3 text-xs bg-card hover:bg-muted/30 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <StatusBadge status={run.status as any} />
                  <div className="min-w-0">
                    <Link
                      href={`/runs/${run.id}`}
                      className="font-semibold text-foreground hover:underline truncate block"
                    >
                      {run.spiderName}
                    </Link>
                    <span className="text-[10px] font-mono text-muted-foreground">
                      ID: {run.id.slice(0, 8)}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-4 text-muted-foreground font-mono text-[11px] shrink-0">
                  <span className="flex items-center gap-1">
                    <Database className="size-3 text-primary" />
                    <span className="font-semibold text-foreground">
                      {run.itemsCount ?? run.itemCount ?? 0}
                    </span>{" "}
                    items
                  </span>
                  <span>{formatDuration(run.startedAt, run.finishedAt)}</span>
                  <RelativeTime date={run.createdAt} className="hidden sm:inline" />
                  <Link
                    href={`/runs/${run.id}`}
                    className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground"
                    title="View Run Details"
                  >
                    <ArrowRight className="size-3.5" />
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
