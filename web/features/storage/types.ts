export type StorageType = "postgres" | "filesystem" | "s3"

export type OutputFormat = "JSONL" | "JSON" | "CSV"

export interface StorageConfig {
  bucket?: string
  region?: string
  endpoint?: string
  prefix?: string
  basePath?: string
  format?: OutputFormat
  [key: string]: any
}

export interface StorageCredentials {
  accessKeyId?: string
  secretAccessKey?: string
  sessionToken?: string
  hasCredentials?: boolean
  hasSecretKey?: boolean
  hasSessionToken?: boolean
}

export interface Storage {
  id: string
  projectId: string
  name: string
  type: StorageType
  config: StorageConfig
  credentials?: StorageCredentials | null
  enabled: boolean
  isDefault: boolean
  createdAt: string
  updatedAt: string
  runsCount?: number
}
