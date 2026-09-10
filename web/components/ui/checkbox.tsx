"use client"

import * as React from "react"
import { Check, Minus } from "lucide-react"
import { cn } from "@/lib/utils"

export interface CheckboxProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "onChange"> {
  checked?: boolean | "indeterminate"
  onCheckedChange?: (checked: boolean) => void
  size?: "sm" | "default"
}

export const Checkbox = React.forwardRef<HTMLButtonElement, CheckboxProps>(
  (
    {
      className,
      checked = false,
      onCheckedChange,
      disabled,
      size = "default",
      ...props
    },
    ref
  ) => {
    const isIndeterminate = checked === "indeterminate"
    const isChecked = checked === true

    const handleClick = () => {
      if (disabled) return
      onCheckedChange?.(!isChecked)
    }

    const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
      if (disabled) return
      if (e.key === " " || e.key === "Enter") {
        e.preventDefault()
        onCheckedChange?.(!isChecked)
      }
    }

    return (
      <button
        type="button"
        role="checkbox"
        aria-checked={isIndeterminate ? "mixed" : isChecked}
        disabled={disabled}
        ref={ref}
        onClick={handleClick}
        onKeyDown={handleKeyDown}
        className={cn(
          "peer shrink-0 rounded-sm border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50 inline-flex items-center justify-center cursor-pointer",
          size === "sm" ? "size-3.5 text-xs" : "size-4 text-xs",
          isChecked || isIndeterminate
            ? "bg-primary border-primary text-primary-foreground shadow-xs"
            : "border-input bg-card hover:bg-muted/60 hover:border-border",
          className
        )}
        {...props}
      >
        {isIndeterminate ? (
          <Minus className={cn(size === "sm" ? "size-2.5" : "size-3", "stroke-[3]")} />
        ) : isChecked ? (
          <Check className={cn(size === "sm" ? "size-2.5" : "size-3", "stroke-[3]")} />
        ) : null}
      </button>
    )
  }
)

Checkbox.displayName = "Checkbox"

