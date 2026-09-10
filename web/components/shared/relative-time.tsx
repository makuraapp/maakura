"use client"

import { useEffect, useState } from "react"
import { formatDate, formatRelativeTime } from "@/lib/utils"

interface RelativeTimeProps {
  date: string | Date | number | null | undefined
  className?: string
  fallback?: string
}

export function RelativeTime({ date, className, fallback = "—" }: RelativeTimeProps) {
  const [relativeText, setRelativeText] = useState<string | null>(null)

  useEffect(() => {
    const update = () => {
      const d =
        typeof date === "string" || typeof date === "number" || !date
          ? date
            ? new Date(date)
            : null
          : date
      setRelativeText(d && !isNaN(d.getTime()) ? formatRelativeTime(d) : null)
    }
    update()
    const timer = setInterval(update, 30000)
    return () => clearInterval(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date])

  if (!date) return <span className={className}>{fallback}</span>

  const dateObj = typeof date === "string" || typeof date === "number" ? new Date(date) : date
  if (isNaN(dateObj.getTime())) return <span className={className}>{fallback}</span>

  return (
    <span
      title={formatDate(dateObj)}
      className={className}
      suppressHydrationWarning
    >
      {relativeText ?? formatDate(dateObj)}
    </span>
  )
}
