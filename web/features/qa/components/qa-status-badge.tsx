"use client"

import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"
import type { QaRunStatus } from "../types"

const QA_STATUS_CONFIG: Record<QaRunStatus, { label: string; className: string }> = {
  PENDING: { label: "Pending", className: "bg-muted text-muted-foreground border-border" },
  RUNNING: { label: "Running", className: "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950 dark:text-blue-300 dark:border-blue-800" },
  PASSED: { label: "Passed", className: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950 dark:text-emerald-300 dark:border-emerald-800" },
  PASSED_WITH_WARNINGS: { label: "Passed (Warnings)", className: "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950 dark:text-amber-300 dark:border-amber-800" },
  FAILED: { label: "Failed", className: "bg-red-50 text-red-700 border-red-200 dark:bg-red-950 dark:text-red-300 dark:border-red-800" },
  ERROR: { label: "Error", className: "bg-red-50 text-red-700 border-red-200 dark:bg-red-950 dark:text-red-300 dark:border-red-800" },
}

interface QaStatusBadgeProps {
  status: QaRunStatus | null | undefined
  size?: "sm" | "default"
}

export function QaStatusBadge({ status, size = "default" }: QaStatusBadgeProps) {
  if (!status) return <span className="text-xs text-muted-foreground">—</span>
  const config = QA_STATUS_CONFIG[status] || QA_STATUS_CONFIG.PENDING
  return (
    <Badge
      variant="outline"
      className={cn(
        "text-xs font-medium capitalize",
        size === "sm" && "px-1.5 py-0 text-[10px]",
        config.className
      )}
    >
      {config.label}
    </Badge>
  )
}
