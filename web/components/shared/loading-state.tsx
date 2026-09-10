import { Loader2 } from "lucide-react"

interface LoadingStateProps {
  message?: string
  className?: string
}

export function LoadingState({ message = "Loading data...", className }: LoadingStateProps) {
  return (
    <div
      className={`flex flex-col items-center justify-center p-12 text-center text-muted-foreground ${className || ""}`}
    >
      <Loader2 className="size-6 animate-spin text-primary mb-3" />
      <p className="text-xs font-medium">{message}</p>
    </div>
  )
}
