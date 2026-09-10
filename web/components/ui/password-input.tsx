"use client"

import * as React from "react"
import { useState } from "react"
import { Eye, EyeOff } from "lucide-react"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"

export interface PasswordInputProps
  extends Omit<React.ComponentProps<typeof Input>, "type"> {
  onValueChange?: (value: string) => void
  showToggle?: boolean
  visible?: boolean
  onVisibleChange?: (visible: boolean) => void
  actionSlot?: React.ReactNode
}

export const PasswordInput = React.forwardRef<HTMLInputElement, PasswordInputProps>(
  (
    {
      className,
      showToggle = true,
      visible: visibleProp,
      onVisibleChange,
      onValueChange,
      onChange,
      disabled,
      actionSlot,
      ...props
    },
    ref
  ) => {
    const [uncontrolledVisible, setUncontrolledVisible] = useState(false)
    const isControlled = visibleProp !== undefined
    const visible = isControlled ? visibleProp : uncontrolledVisible

    const handleToggle = () => {
      const next = !visible
      if (!isControlled) {
        setUncontrolledVisible(next)
      }
      onVisibleChange?.(next)
    }

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      onChange?.(e)
      onValueChange?.(e.target.value)
    }

    return (
      <div className="flex gap-1.5 w-full">
        <div className="relative flex-1">
          <Input
            ref={ref}
            type={visible ? "text" : "password"}
            disabled={disabled}
            onChange={handleChange}
            className={cn("pr-10 font-mono", className)}
            {...props}
          />
          {showToggle && (
            <button
              type="button"
              tabIndex={-1}
              onClick={handleToggle}
              disabled={disabled}
              className="absolute right-0 top-0 h-full w-10 flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors cursor-pointer disabled:pointer-events-none disabled:opacity-50"
              title={visible ? "Hide password" : "Show password"}
              aria-label={visible ? "Hide text" : "Show text"}
            >
              {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          )}
        </div>
        {actionSlot}
      </div>
    )
  }
)
PasswordInput.displayName = "PasswordInput"
