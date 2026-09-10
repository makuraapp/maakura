import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function parseToDate(date: any): Date | null {
  if (date === null || date === undefined || date === "") return null
  if (date instanceof Date) {
    return isNaN(date.getTime()) ? null : date
  }
  if (typeof date === "number") {
    const ms = date < 1e11 ? date * 1000 : date
    const d = new Date(ms)
    return isNaN(d.getTime()) ? null : d
  }
  if (typeof date === "string") {
    if (/^\d+(\.\d+)?$/.test(date.trim())) {
      const num = Number(date.trim())
      const ms = num < 1e11 ? num * 1000 : num
      const d = new Date(ms)
      return isNaN(d.getTime()) ? null : d
    }
    const d = new Date(date)
    return isNaN(d.getTime()) ? null : d
  }
  try {
    const d = new Date(date)
    return isNaN(d.getTime()) ? null : d
  } catch {
    return null
  }
}

export function formatDate(date: any): string {
  const d = parseToDate(date)
  if (!d) return "—"
  try {
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }).format(d)
  } catch {
    return "—"
  }
}

export function formatTime(date: any): string {
  const d = parseToDate(date)
  if (!d) return "—"
  try {
    return new Intl.DateTimeFormat("en-US", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }).format(d)
  } catch {
    return "—"
  }
}

export function formatRelativeTime(date: any): string {
  const d = parseToDate(date)
  if (!d) return "—"
  const now = new Date()
  const diffInSeconds = Math.floor((now.getTime() - d.getTime()) / 1000)

  if (diffInSeconds < 5) return "just now"
  if (diffInSeconds < 60) return `${diffInSeconds}s ago`
  const minutes = Math.floor(diffInSeconds / 60)
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  if (days < 30) return `${days}d ago`
  return formatDate(d)
}

export function formatDuration(
  startedAt: any,
  finishedAt: any
): string {
  const start = parseToDate(startedAt)
  if (!start) return "—"
  const end = parseToDate(finishedAt) || new Date()
  if (isNaN(end.getTime())) return "—"

  const diffMs = Math.max(0, end.getTime() - start.getTime())
  const totalSeconds = Math.floor(diffMs / 1000)

  if (totalSeconds < 60) {
    return `${totalSeconds}s`
  }
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  if (minutes < 60) {
    return `${minutes}m ${seconds}s`
  }
  const hours = Math.floor(minutes / 60)
  const remainingMinutes = minutes % 60
  return `${hours}h ${remainingMinutes}m`
}

export function formatBytes(bytes: number, decimals = 2): string {
  if (bytes === 0) return "0 B"
  const k = 1024
  const dm = decimals < 0 ? 0 : decimals
  const sizes = ["B", "KB", "MB", "GB", "TB"]
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(dm))} ${sizes[i]}`
}

export function truncateId(id: string, len = 8): string {
  if (!id) return ""
  return id.length > len ? id.slice(0, len) : id
}

export function maskProxyUrl(url: string | null | undefined): string {
  if (!url) return "None"
  try {
    const parsed = new URL(url)
    if (parsed.password) {
      parsed.password = "••••••••"
    }
    return parsed.toString()
  } catch {
    // If not a standard URL, mask basic password pattern
    return url.replace(/:([^:@]+)@/, ":••••••••@")
  }
}
