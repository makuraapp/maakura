import type { RunStatus } from "@/lib/status"

export type RunTriggerType = "MANUAL" | "SCHEDULE" | "API" | "WEBHOOK" | "DEPENDENCY"

export interface CrawlRun {
  id: string
  projectId: string
  projectName?: string
  deploymentId: string
  deploymentImage?: string
  storageId?: string | null
  storageName?: string | null
  storageType?: string | null
  scheduleId?: string | null
  triggerType?: RunTriggerType
  provider?: string
  externalJobId?: string | null
  storage?: {
    id: string
    name: string
    type: string
    config?: Record<string, any>
  } | null
  spiderName: string
  status: RunStatus
  containerId: string | null
  workerId: string | null
  startedAt: string | null
  finishedAt: string | null
  exitCode: number | null
  error: string | null
  retryCount: number
  maxRetries: number
  timeoutSeconds: number | null
  outputFormat?: string | null
  outputLocation?: string | null
  outputSizeBytes?: number | null
  itemCount?: number
  itemsCount?: number
  resourceLimits: {
    cpu?: number | null
    memory?: string | null
    pids?: number | null
  }
  proxyProfileId?: string | null
  computeTargetId?: string | null
  proxyConfig: {
    enabled?: boolean
    profileId?: string
    profileName?: string
    url?: string
    proxies?: string[]
    rotationStrategy?: "round_robin" | "random" | "sticky"
    bypassDomains?: string[]
    rotateOnStatus?: number[]
  } | null
  spiderArgs: Record<string, any>
  qaStatus?: string | null
  hasExport?: boolean
  exportsCount?: number
  exported?: boolean
  createdAt: string
  updatedAt: string
}

export interface CrawlItem {
  id: number
  runId: string
  item: Record<string, any>
  createdAt: string
}

export interface CrawlStat {
  id: string
  runId: string
  stats: Record<string, any>
  createdAt: string
  updatedAt: string
}

export interface CrawlLog {
  id: number
  runId: string
  stream: string
  message: string
  timestamp: string
}

export interface CrawlRequest {
  id: number
  runId: string
  url: string
  method: string
  status: number | null
  statusText?: string | null
  durationMs?: number | null
  requestHeaders?: Record<string, string> | null
  requestParams?: Record<string, any> | null
  requestPayload?: string | null
  requestCookies?: Record<string, any> | null
  responseHeaders?: Record<string, string> | null
  responseSize?: number | null
  responsePreview?: string | null
  error?: string | null
  createdAt: string
}

export interface CreateRunInput {
  projectId: string
  deploymentId?: string
  spiderName: string
  provider?: string
  externalJobId?: string | null
  storageId?: string | null
  scheduleId?: string | null
  triggerType?: RunTriggerType
  outputFormat?: string | null
  spiderArgs?: Record<string, any>
  maxRetries?: number
  cpuLimit?: number
  memoryLimit?: string
  timeoutSeconds?: number | null
  proxyProfileId?: string | null
  computeTargetId?: string | null
  skipDefaultCompute?: boolean
  proxyUrl?: string
  proxyUrls?: string[]
  proxyRotationStrategy?: "round_robin" | "random" | "sticky"
  skipDefaultProxy?: boolean
  workflowId?: string
  skipWorkflow?: boolean
  resourceLimits?: {
    cpu?: number | null
    memory?: string | null
    pids?: number | null
  }
  proxyConfig?: {
    enabled?: boolean
    profileId?: string
    profileName?: string
    url?: string
    proxies?: string[]
    rotationStrategy?: "round_robin" | "random" | "sticky"
    bypassDomains?: string[]
    rotateOnStatus?: number[]
  } | null
}

export interface RunFilters {
  projectId?: string
  deploymentId?: string
  status?: string
  spiderName?: string
  limit?: number
  offset?: number
}
