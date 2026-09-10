"use client"

import { useRef, useState, useCallback } from "react"
import { cn } from "@/lib/utils"

interface OTPInputProps {
  length?: number
  value: string
  onChange: (value: string) => void
  disabled?: boolean
  autoFocus?: string
  className?: string
}

export function OTPInput({
  length = 6,
  value,
  onChange,
  disabled = false,
  className,
}: OTPInputProps) {
  const inputRefs = useRef<(HTMLInputElement | null)[]>([])
  const [focusedIndex, setFocusedIndex] = useState<number | null>(null)

  const digits = value.split("")

  const handleChange = useCallback(
    (index: number, digit: string) => {
      if (disabled) return
      const clean = digit.replace(/\D/g, "").slice(0, 1)
      const newDigits = [...digits]

      if (clean) {
        newDigits[index] = clean
        const newValue = newDigits.join("")
        onChange(newValue)

        // Auto-advance to next input
        if (index < length - 1) {
          inputRefs.current[index + 1]?.focus()
        }
      } else {
        newDigits[index] = ""
        onChange(newDigits.join(""))
      }
    },
    [digits, onChange, length, disabled]
  )

  const handleKeyDown = useCallback(
    (index: number, e: React.KeyboardEvent) => {
      if (disabled) return

      if (e.key === "Backspace") {
        e.preventDefault()
        const newDigits = [...digits]
        if (digits[index]) {
          newDigits[index] = ""
          onChange(newDigits.join(""))
        } else if (index > 0) {
          newDigits[index - 1] = ""
          onChange(newDigits.join(""))
          inputRefs.current[index - 1]?.focus()
        }
      } else if (e.key === "ArrowLeft" && index > 0) {
        e.preventDefault()
        inputRefs.current[index - 1]?.focus()
      } else if (e.key === "ArrowRight" && index < length - 1) {
        e.preventDefault()
        inputRefs.current[index + 1]?.focus()
      }
    },
    [digits, onChange, length, disabled]
  )

  const handlePaste = useCallback(
    (e: React.ClipboardEvent) => {
      if (disabled) return
      e.preventDefault()
      const pasted = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, length)
      onChange(pasted)
      if (pasted.length > 0) {
        const focusIndex = Math.min(pasted.length, length - 1)
        inputRefs.current[focusIndex]?.focus()
      }
    },
    [onChange, length, disabled]
  )

  return (
    <div className={cn("flex items-center gap-2", className)}>
      {Array.from({ length }, (_, i) => (
        <input
          key={i}
          ref={(el) => { inputRefs.current[i] = el }}
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={1}
          value={digits[i] || ""}
          disabled={disabled}
          onChange={(e) => handleChange(i, e.target.value)}
          onKeyDown={(e) => handleKeyDown(i, e)}
          onPaste={handlePaste}
          onFocus={() => setFocusedIndex(i)}
          onBlur={() => setFocusedIndex(null)}
          className={cn(
            "h-12 w-full flex-1 text-center font-mono text-base font-semibold rounded-md border bg-card text-foreground outline-none transition-all",
            "focus:ring-2 focus:ring-ring focus:border-ring",
            "disabled:cursor-not-allowed disabled:opacity-50",
            focusedIndex === i
              ? "border-ring ring-2 ring-ring"
              : digits[i]
                ? "border-primary/50"
                : "border-input",
            "[appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
          )}
        />
      ))}
    </div>
  )
}
