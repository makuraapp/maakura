import { AlertCircle, RotateCcw } from "lucide-react"
import { Button } from "@/components/ui/button"

interface ErrorStateProps {
  title?: string
  message?: string
  retry?: () => void
  className?: string
}

export function ErrorState({
  title = "Failed to load data",
  message = "An unexpected error occurred while communicating with the database.",
  retry,
  className,
}: ErrorStateProps) {
  return (
    <div
      className={`flex flex-col items-center justify-center p-8 text-center rounded-lg border border-destructive/20 bg-destructive/5 text-destructive ${className || ""}`}
    >
      <div className="flex size-10 items-center justify-center rounded-full bg-destructive/10 text-destructive mb-3">
        <AlertCircle className="size-5" />
      </div>
      <h3 className="text-base font-semibold tracking-tight">{title}</h3>
      <p className="text-sm text-muted-foreground max-w-sm mt-1 mb-4">{message}</p>
      {retry && (
        <Button variant="outline" size="sm" onClick={retry} className="gap-1.5">
          <RotateCcw className="size-3.5" />
          Try Again
        </Button>
      )}
    </div>
  )
}
