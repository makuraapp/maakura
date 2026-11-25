import type { Deployment } from "../deployments/types"
import type { CrawlSchedule } from "../schedules/types"
import type { CrawlRun } from "../runs/types"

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
}

export interface UpdateSpiderInput {
  name?: string
  spiderName?: string
  path?: string
  description?: string
  enabled?: boolean
  defaultExportFormat?: string
  spiderArgs?: Record<string, any>
}
