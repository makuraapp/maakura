export type ExportFormat = "csv" | "json" | "jsonl"
export type ExportStatus = "QUEUED" | "PROCESSING" | "READY" | "FAILED" | "EXPIRED"

export interface Export {
  id: string
  runId: string
  projectId: string
  format: ExportFormat
  status: ExportStatus
  filePath: string | null
  fileSize: number | null
  itemCount: number | null
  errorMessage: string | null
  workerId: string | null
  isAuto: boolean
  createdBy: string | null
  createdAt: string
  startedAt: string | null
  completedAt: string | null
  expiresAt: string | null
  shareToken?: string | null
  shareUrl?: string | null
}

export type ExportJob = Export

export interface ExportLink {
  id: string
  exportJobId: string
  token: string
  createdBy: string | null
  maxDownloads: number | null
  downloadCount: number
  createdAt: string
  expiresAt: string | null
  revokedAt: string | null
}

export interface CreateExportInput {
  runId: string
  format: ExportFormat
}

export interface CreateLinkInput {
  exportJobId: string
  maxDownloads?: number
  expiresInHours?: number
}

export const EXPORT_FORMATS: { value: ExportFormat; label: string; mime: string; ext: string }[] = [
  { value: "csv", label: "CSV", mime: "text/csv", ext: "csv" },
  { value: "json", label: "JSON", mime: "application/json", ext: "json" },
  { value: "jsonl", label: "JSONL", mime: "application/x-ndjson", ext: "jsonl" },
]

export const EXPORT_BATCH_SIZE = 1000
export const EXPORT_DEFAULT_EXPIRY_HOURS = 24
export const EXPORT_LINK_DEFAULT_EXPIRY_HOURS = 72
