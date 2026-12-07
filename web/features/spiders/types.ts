import type { Deployment } from "../deployments/types"
import type { CrawlSchedule } from "../schedules/types"
import type { CrawlRun } from "../runs/types"

export type TelemetryMode = "inherit" | "full" | "errors_only" | "summary" | "disabled"

export interface SpiderTelemetryConfig {
  mode?: TelemetryMode
  maxRequests?: number | null
  redactHeaders?: boolean
  retentionDays?: number | null
}

export interface Spider {
  id: string
  projectId: string
  name: string
  spiderName: string
  path: string
  description?: string | null
  enabled: boolean
  defaultExportFormat?: string | null
  spiderArgs?: Record<string, any> | null
  telemetryConfig?: SpiderTelemetryConfig | null
  defaultProxyProfileId?: string | null
  defaultProxyProfileName?: string | null
  defaultComputeTargetId?: string | null
  defaultComputeTargetName?: string | null
  createdAt: string
  updatedAt: string
  latestDeployment?: Deployment | null
  schedule?: CrawlSchedule | null
  runsCount?: number
  itemsCount?: number
  lastRun?: CrawlRun | null
  successRate?: number | null
  createdById?: string | null
  createdByName?: string | null
}

export interface CreateSpiderInput {
  projectId: string
  name: string
  spiderName: string
  path: string
  description?: string
  enabled?: boolean
  defaultExportFormat?: string
  spiderArgs?: Record<string, any>
  telemetryConfig?: SpiderTelemetryConfig
  defaultProxyProfileId?: string | null
  defaultComputeTargetId?: string | null
}

export interface UpdateSpiderInput {
  name?: string
  spiderName?: string
  path?: string
  description?: string
  enabled?: boolean
  defaultExportFormat?: string
  spiderArgs?: Record<string, any>
  telemetryConfig?: SpiderTelemetryConfig
  defaultProxyProfileId?: string | null
  defaultComputeTargetId?: string | null
}
