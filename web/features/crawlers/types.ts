import type { Deployment } from "../deployments/types"

export interface Crawler {
  id: string
  projectId: string
  name: string
  spiderName: string
  path: string
  enabled: boolean
  createdAt: string
  updatedAt: string
  latestDeployment?: Deployment | null
  runsCount?: number
}

export interface CreateCrawlerInput {
  projectId: string
  name: string
  spiderName: string
  path: string
  enabled?: boolean
}

export interface UpdateCrawlerInput {
  name?: string
  spiderName?: string
  path?: string
  enabled?: boolean
}
