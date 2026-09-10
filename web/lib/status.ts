export type RunStatus =
  | "QUEUED"
  | "STARTING"
  | "RUNNING"
  | "SUCCEEDED"
  | "FAILED"
  | "CANCELLED"
  | "TIMEOUT"
  | "LOST"
  | "STARTUP_FAILED"

export interface StatusConfig {
  label: string
  variant: "neutral" | "warning" | "active" | "success" | "destructive" | "muted"
  bgClass: string
  textClass: string
  borderClass: string
  dotClass: string
  isTerminal: boolean
  isAnimated?: boolean
  description: string
}

export const STATUS_CONFIG: Record<RunStatus, StatusConfig> = {
  QUEUED: {
    label: "Queued",
    variant: "neutral",
    bgClass: "bg-zinc-500/10 dark:bg-zinc-500/15",
    textClass: "text-zinc-600 dark:text-zinc-400",
    borderClass: "border-zinc-500/20",
    dotClass: "bg-zinc-500",
    isTerminal: false,
    description: "Run is waiting in queue to be claimed by a worker",
  },
  STARTING: {
    label: "Starting",
    variant: "warning",
    bgClass: "bg-amber-500/10 dark:bg-amber-500/15",
    textClass: "text-amber-600 dark:text-amber-400",
    borderClass: "border-amber-500/20",
    dotClass: "bg-amber-500",
    isTerminal: false,
    description: "Worker has claimed run and is creating the container",
  },
  RUNNING: {
    label: "Running",
    variant: "active",
    bgClass: "bg-blue-500/10 dark:bg-blue-500/15",
    textClass: "text-blue-600 dark:text-blue-400",
    borderClass: "border-blue-500/20",
    dotClass: "bg-blue-500",
    isTerminal: false,
    description: "Scrapy spider is actively executing inside the container",
  },
  SUCCEEDED: {
    label: "Succeeded",
    variant: "success",
    bgClass: "bg-emerald-500/10 dark:bg-emerald-500/15",
    textClass: "text-emerald-600 dark:text-emerald-400",
    borderClass: "border-emerald-500/20",
    dotClass: "bg-emerald-500",
    isTerminal: true,
    description: "Crawl completed successfully with exit code 0",
  },
  FAILED: {
    label: "Failed",
    variant: "destructive",
    bgClass: "bg-rose-500/10 dark:bg-rose-500/15",
    textClass: "text-rose-600 dark:text-rose-400",
    borderClass: "border-rose-500/20",
    dotClass: "bg-rose-500",
    isTerminal: true,
    description: "Scrapy process crashed or exited with non-zero code",
  },
  TIMEOUT: {
    label: "Timeout",
    variant: "destructive",
    bgClass: "bg-orange-500/10 dark:bg-orange-500/15",
    textClass: "text-orange-600 dark:text-orange-400",
    borderClass: "border-orange-500/20",
    dotClass: "bg-orange-500",
    isTerminal: true,
    description: "Execution exceeded configured maximum runtime timeout",
  },
  CANCELLED: {
    label: "Cancelled",
    variant: "muted",
    bgClass: "bg-zinc-500/10 dark:bg-zinc-500/15",
    textClass: "text-zinc-600 dark:text-zinc-400",
    borderClass: "border-zinc-500/20",
    dotClass: "bg-zinc-500",
    isTerminal: true,
    description: "Run was manually stopped by user",
  },
  LOST: {
    label: "Lost",
    variant: "destructive",
    bgClass: "bg-purple-500/10 dark:bg-purple-500/15",
    textClass: "text-purple-600 dark:text-purple-400",
    borderClass: "border-purple-500/20",
    dotClass: "bg-purple-500",
    isTerminal: true,
    description: "Container died unexpectedly without final exit reporting",
  },
  STARTUP_FAILED: {
    label: "Startup Failed",
    variant: "destructive",
    bgClass: "bg-orange-500/10 dark:bg-orange-500/15",
    textClass: "text-orange-600 dark:text-orange-400",
    borderClass: "border-orange-500/20",
    dotClass: "bg-orange-500",
    isTerminal: true,
    description: "Spider could not start because the runtime/dependencies are invalid",
  },
}

export function isTerminalStatus(status: string): boolean {
  return STATUS_CONFIG[status as RunStatus]?.isTerminal ?? true
}
