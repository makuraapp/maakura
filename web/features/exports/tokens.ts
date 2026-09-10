import { randomBytes } from "crypto"

export function generateExportToken(): string {
  return randomBytes(32).toString("hex")
}

export function getExportDownloadUrl(exportId: string, token: string): string {
  const base = process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || ""
  return `${base}/share/${token}`
}
