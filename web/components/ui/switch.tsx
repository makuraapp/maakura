"use client"

import * as React from "react"
import { cn } from "@/lib/utils"

export interface SwitchProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "onChange"> {
  checked?: boolean
  onCheckedChange?: (checked: boolean) => void
  size?: "sm" | "default" | "lg"
}

export const Switch = React.forwardRef<HTMLButtonElement, SwitchProps>(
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
    const isChecked = Boolean(checked)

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
        role="switch"
        aria-checked={isChecked}
        disabled={disabled}
        ref={ref}
        onClick={handleClick}
        onKeyDown={handleKeyDown}
        className={cn(
          "peer inline-flex shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50",
          size === "sm" && "h-4 w-7",
          size === "default" && "h-5 w-9",
          size === "lg" && "h-6 w-11",
          isChecked ? "bg-primary" : "bg-muted-foreground/30 hover:bg-muted-foreground/40",
          className
        )}
        {...props}
      >
        <span
          className={cn(
            "pointer-events-none block rounded-full bg-background shadow-xs ring-0 transition-transform duration-200 ease-in-out",
            size === "sm" && "size-3",
            size === "default" && "size-4",
            size === "lg" && "size-5",
            size === "sm" && (isChecked ? "translate-x-3" : "translate-x-0"),
            size === "default" && (isChecked ? "translate-x-4" : "translate-x-0"),
            size === "lg" && (isChecked ? "translate-x-5" : "translate-x-0")
          )}
        />
      </button>
    )
  }
)

Switch.displayName = "Switch"
