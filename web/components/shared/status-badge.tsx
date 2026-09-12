"use client"

import { cn } from "@/lib/utils"
import { STATUS_CONFIG, type RunStatus } from "@/lib/status"
import {
  CheckCircle2,
  XCircle,
  Clock,
  Play,
  RotateCw,
  AlertTriangle,
  Ban,
  HelpCircle,
} from "lucide-react"

interface StatusBadgeProps {
  status: string
  className?: string
  showIcon?: boolean
  size?: "sm" | "default" | "lg"
}

export function StatusBadge({
  status,
  className,
  showIcon = false,
  size = "default",
}: StatusBadgeProps) {
  const config = STATUS_CONFIG[status as RunStatus] || {
    label: status || "Unknown",
    variant: "neutral" as const,
    bgClass: "bg-zinc-600",
    textClass: "text-white",
    borderClass: "border-zinc-600",
    dotClass: "",
    isTerminal: true,
    description: "Unknown status",
  }

  const sizeClasses = {
    sm: "text-xs px-2 py-0.5 gap-1",
    default: "text-xs px-2.5 py-0.5 gap-1.5",
    lg: "text-sm px-3 py-1 gap-2",
  }

  const getStatusIcon = () => {
    const iconProps = { className: "size-3 shrink-0" }
    switch (status as RunStatus) {
      case "SUCCEEDED":
        return <CheckCircle2 {...iconProps} className="size-3 shrink-0 text-emerald-500" />
      case "FAILED":
        return <XCircle {...iconProps} className="size-3 shrink-0 text-rose-500" />
      case "RUNNING":
        return <RotateCw {...iconProps} className="size-3 shrink-0 animate-spin text-blue-500" />
      case "STARTING":
        return <RotateCw {...iconProps} className="size-3 shrink-0 animate-spin text-amber-500" />
      case "QUEUED":
        return <Clock {...iconProps} className="size-3 shrink-0 text-zinc-500" />
      case "TIMEOUT":
        return <AlertTriangle {...iconProps} className="size-3 shrink-0 text-orange-500" />
      case "CANCELLED":
        return <Ban {...iconProps} className="size-3 shrink-0 text-zinc-500" />
      case "LOST":
        return <HelpCircle {...iconProps} className="size-3 shrink-0 text-purple-500" />
      default:
        return null
    }
  }

  return (
    <span
      className={cn(
        "inline-flex items-center font-medium rounded-sm border transition-colors select-none",
        config.bgClass,
        config.textClass,
        config.borderClass,
        sizeClasses[size],
        className
      )}
      title={config.description}
    >
      {showIcon && getStatusIcon()}
      <span className="tracking-tight font-medium">{config.label}</span>
    </span>
  )
}
