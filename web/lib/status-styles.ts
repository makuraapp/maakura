import { STATUS_CONFIG, type RunStatus } from "@/lib/status"

export type BuildStatus =
  | "QUEUED"
  | "CLONING"
  | "BUILDING"
  | "STORING"
  | "VALIDATING"
  | "READY"
  | "FAILED"
  | "VALIDATION_FAILED"
  | "CANCELLED"

interface StatusStyle {
  bgClass: string
  textClass: string
  borderClass: string
  dotClass: string
  isAnimated?: boolean
}

/**
 * Single source of truth for the colored pill styling used to represent
 * build/deployment and spider statuses across the app.
 */
export function getDeploymentStatusStyle(status: string): StatusStyle {
  switch (status) {
    case "READY":
      return {
        bgClass: "bg-emerald-500/10 dark:bg-emerald-500/15",
        textClass: "text-emerald-600 dark:text-emerald-400",
        borderClass: "border-emerald-500/25",
        dotClass: "bg-emerald-500",
      }
    case "BUILDING":
    case "CLONING":
    case "STORING":
    case "VALIDATING":
      return {
        bgClass: "bg-amber-500/10 dark:bg-amber-500/15",
        textClass: "text-amber-600 dark:text-amber-400",
        borderClass: "border-amber-500/25",
        dotClass: "bg-amber-500",
        isAnimated: true,
      }
    case "FAILED":
    case "VALIDATION_FAILED":
      return {
        bgClass: "bg-rose-500/10 dark:bg-rose-500/15",
        textClass: "text-rose-600 dark:text-rose-400",
        borderClass: "border-rose-500/25",
        dotClass: "bg-rose-500",
      }
    case "CANCELLED":
    case "QUEUED":
      return {
        bgClass: "bg-zinc-500/10 dark:bg-zinc-500/15",
        textClass: "text-zinc-600 dark:text-zinc-400",
        borderClass: "border-zinc-500/25",
        dotClass: "bg-zinc-500",
      }
    default:
      return {
        bgClass: "bg-muted/40",
        textClass: "text-muted-foreground",
        borderClass: "border-border",
        dotClass: "bg-muted-foreground",
      }
  }
}

/**
 * Resolve pill styling for any build status, falling back to the run-status
 * config (which shares the same vocabulary) when applicable.
 */
export function getStatusPillStyle(status: string): StatusStyle {
  const runConfig = STATUS_CONFIG[status as RunStatus]
  if (runConfig) {
    return {
      bgClass: runConfig.bgClass,
      textClass: runConfig.textClass,
      borderClass: runConfig.borderClass,
      dotClass: runConfig.dotClass,
      isAnimated: runConfig.isAnimated,
    }
  }
  return getDeploymentStatusStyle(status)
}

