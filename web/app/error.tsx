"use client"

import { AlertTriangle, RotateCw } from "lucide-react"
import { Button } from "@/components/ui/button"

interface ErrorStateProps {
  error?: Error & { digest?: string }
  reset?: () => void
  title?: string
  description?: string
}

/**
 * Shared route-level error boundary. Keeps the failure calm and actionable
 * instead of showing a raw stack trace to end users.
 */
export default function ErrorState({
  error,
  reset,
  title = "Something went wrong",
  description = "We couldn't load this page. Please try again.",
}: ErrorStateProps) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 p-10 text-center min-h-64">
      <div className="flex size-10 items-center justify-center rounded-md bg-destructive/10 text-destructive">
        <AlertTriangle className="size-5" />
      </div>
      <h2 className="text-base font-semibold text-foreground tracking-tight">{title}</h2>
      <p className="text-sm text-muted-foreground max-w-md leading-relaxed">{description}</p>
      {reset && (
        <Button
          variant="outline"
          size="sm"
          onClick={reset}
          className="gap-1.5 cursor-pointer mt-1"
        >
          <RotateCw className="size-3.5" />
          <span>Try again</span>
        </Button>
      )}
      {error?.digest && (
        <p className="text-xs text-muted-foreground/70 font-mono">Error ID: {error.digest}</p>
      )}
    </div>
  )
}