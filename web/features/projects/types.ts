export interface Project {
  id: string
  name: string
  description: string | null
  githubRepositoryId: string | null
  githubRepositoryFullName?: string | null
  provider?: string
  zyteProjectId?: string | null
  branch: string
  autoDeploy: boolean
  repositoryUrl: string | null
  repositoryProvider: string | null
  repositoryOwner: string | null
  repositoryName: string | null
  hasDeployToken?: boolean
  deployTokenPrefix: string | null
  deployTokenCreatedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface ProjectWithCounts extends Project {
  deploymentsCount: number
  crawlersCount?: number
  runsCount: number
  activeRunsCount: number
  lastRunAt: string | null
  lastRunStatus?: string | null
  createdById?: string | null
  createdByName?: string | null
}

export interface CreateProjectInput {
  name: string
  description?: string
  githubRepositoryId?: string
  provider?: string
  zyteProjectId?: string | null
  branch?: string
  autoDeploy?: boolean
  repositoryUrl?: string
}

export interface UpdateProjectInput {
  name?: string
  description?: string
  githubRepositoryId?: string | null
  provider?: string
  zyteProjectId?: string | null
  branch?: string
  autoDeploy?: boolean
  repositoryUrl?: string | null
  repositoryOwner?: string | null
  repositoryName?: string | null
}
