export type DeploymentStatus =
  | "QUEUED"
  | "CLONING"
  | "BUILDING"
  | "STORING"
  | "VALIDATING"
  | "READY"
  | "FAILED"
  | "VALIDATION_FAILED"
  | "CANCELLED"
  | string

export interface Deployment {
  id: string
  projectId: string
  crawlerId?: string | null
  crawlerName?: string | null
  spiderName?: string | null
  image: string
  imageDigest: string | null
  gitCommit: string | null
  gitBranch: string | null
  status: DeploymentStatus
  buildLogs?: string | null
  error?: string | null
  metadata: Record<string, any>
  buildStartedAt?: string | null
  buildFinishedAt?: string | null
  createdAt: string
  updatedAt?: string
  runsCount?: number
  /** 1-indexed per-spider build sequence */
  versionSeq?: number
  /** Human-facing version label, e.g. v0.1, v0.2, v1.0 */
  version?: string
  /** True for the most recent deployment of its spider */
  isLatest?: boolean
}

export interface CreateDeploymentInput {
  projectId: string
  crawlerId?: string | null
  image: string
  imageDigest?: string | null
  gitCommit?: string | null
  gitBranch?: string | null
  status?: DeploymentStatus
  buildLogs?: string | null
  error?: string | null
  metadata?: Record<string, any>
}
