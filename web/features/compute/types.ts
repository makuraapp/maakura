export type ComputeTargetType = "aws_ecs" | "gcp_cloud_run"

export interface AwsEcsConfig {
  region: string
  cluster: string
  taskDefinition: string
  containerName: string
  subnets: string[]
  securityGroups: string[]
  assignPublicIp: boolean
  launchType: "FARGATE" | "FARGATE_SPOT"
  logGroup?: string
  ingestBaseUrl?: string
}

export interface GcpCloudRunConfig {
  projectId: string
  region: string
  jobName: string
  containerName?: string
  ingestBaseUrl?: string
}

export type ComputeTargetConfig = AwsEcsConfig | GcpCloudRunConfig

export interface ComputeTarget {
  id: string
  name: string
  description: string | null
  type: ComputeTargetType
  config: Record<string, any>
  hasCredentials: boolean
  credentialsPreview?: string | null
  enabled: boolean
  assignedSpidersCount?: number
  createdAt: string
  updatedAt: string
}

export interface ComputeTargetSummary {
  id: string
  name: string
  type: ComputeTargetType
  region: string
  enabled: boolean
}

export interface ComputeTargetInput {
  name: string
  description?: string | null
  type: ComputeTargetType
  config: Record<string, any>
  credentials?: Record<string, any> | null
  enabled?: boolean
}
