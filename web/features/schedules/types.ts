export type MisfirePolicy = "RUN_ONCE" | "SKIP_MISSED"

export interface CrawlSchedule {
  id: string
  projectId: string
  spiderName: string
  name: string
  cron: string
  timezone: string
  spiderArgs: Record<string, any>
  maxRetries: number
  timeoutSeconds?: number | null
  misfirePolicy: MisfirePolicy
  enabled: boolean
  proxyProfileId?: string | null
  proxyProfileName?: string | null
  computeTargetId?: string | null
  computeTargetName?: string | null
  lastRunAt?: string | null
  nextRunAt: string
  createdAt: string
  updatedAt: string
  runsCount?: number
  lastRunStatus?: string | null
}

export interface ScheduleInput {
  spiderName: string
  name: string
  cron: string
  timezone?: string
  spiderArgs?: Record<string, any>
  maxRetries?: number
  timeoutSeconds?: number | null
  misfirePolicy?: MisfirePolicy
  enabled?: boolean
  proxyProfileId?: string | null
  computeTargetId?: string | null
  /** Optional absolute first-run anchor (ISO). If set, the first execution starts at this time. */
  nextRunAt?: string
}

export interface SchedulePreviewResult {
  cron: string
  timezone: string
  humanDescription?: string
  nextRuns: string[]
}
