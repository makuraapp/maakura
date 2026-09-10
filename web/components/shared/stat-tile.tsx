import type { ReactNode } from "react"
import { statTile, statTileLabel, statTileValue } from "@/lib/ui-classes"
import { cn } from "@/lib/utils"

interface StatTileProps {
  label: string
  value: ReactNode
  icon?: React.ComponentType<{ className?: string }>
  className?: string
  valueClassName?: string
}

export function StatTile({
  label,
  value,
  icon: Icon,
  className,
  valueClassName,
}: StatTileProps) {
  return (
    <div className={cn(statTile, className)}>
      <span className={statTileLabel}>
        {Icon && <Icon className="size-3 mr-1 inline-block -mt-0.5" />}
        {label}
      </span>
      <div className={cn(statTileValue, valueClassName)}>{value}</div>
    </div>
  )
}
