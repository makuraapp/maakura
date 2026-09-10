"use client"

import * as React from "react"
import { Clock, ChevronDown, Check } from "lucide-react"
import { cn } from "@/lib/utils"

interface TimePickerProps {
  value: string // "HH:mm" (24-hour format)
  onChange: (timeStr: string) => void
  placeholder?: string
  className?: string
  id?: string
  disabled?: boolean
}

// Generate 15-minute time intervals across 24 hours
const TIME_SLOTS: string[] = []
for (let h = 0; h < 24; h++) {
  for (let m = 0; m < 60; m += 15) {
    const hh = String(h).padStart(2, "0")
    const mm = String(m).padStart(2, "0")
    TIME_SLOTS.push(`${hh}:${mm}`)
  }
}

// Format "HH:mm" to 12-hour friendly text e.g. "09:00 AM"
function formatTo12Hour(time24: string): string {
  if (!time24) return ""
  const [hStr, mStr] = time24.split(":")
  const h = parseInt(hStr, 10)
  if (isNaN(h)) return time24
  const period = h >= 12 ? "PM" : "AM"
  const h12 = h % 12 === 0 ? 12 : h % 12
  return `${String(h12).padStart(2, "0")}:${mStr || "00"} ${period}`
}

export function CustomTimePicker({
  value,
  onChange,
  placeholder = "Select time",
  className,
  id,
  disabled = false,
}: TimePickerProps) {
  const [isOpen, setIsOpen] = React.useState(false)
  const [customInput, setCustomInput] = React.useState(value || "09:00")
  const containerRef = React.useRef<HTMLDivElement>(null)
  const listRef = React.useRef<HTMLDivElement>(null)

  React.useEffect(() => {
    if (value) setCustomInput(value)
  }, [value])

  // Close when clicking outside
  React.useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false)
      }
    }
    if (isOpen) {
      document.addEventListener("mousedown", handleClickOutside)
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside)
    }
  }, [isOpen])

  // Auto-scroll to selected time slot when opening
  React.useEffect(() => {
    if (isOpen && listRef.current) {
      const selectedEl = listRef.current.querySelector('[data-selected="true"]')
      if (selectedEl) {
        selectedEl.scrollIntoView({ block: "center" })
      }
    }
  }, [isOpen])

  const handleSelectSlot = (slot: string) => {
    onChange(slot)
    setCustomInput(slot)
    setIsOpen(false)
  }

  const handleCustomInputApply = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault()
      if (customInput.match(/^([01]?[0-9]|2[0-3]):[0-5][0-9]$/)) {
        onChange(customInput)
        setIsOpen(false)
      }
    }
  }

  const displayText = value ? `${formatTo12Hour(value)} (${value})` : placeholder

  return (
    <div ref={containerRef} className={cn("relative w-full", className)}>
      {/* Trigger Button */}
      <button
        type="button"
        id={id}
        disabled={disabled}
        onClick={() => setIsOpen(!isOpen)}
        className={cn(
          "flex h-9 w-full items-center justify-between gap-2 rounded-md border border-input bg-card px-3 py-1.5 text-xs text-foreground shadow-2xs transition-colors cursor-pointer outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:border-ring disabled:cursor-not-allowed disabled:opacity-50 hover:bg-muted/30",
          !value && "text-muted-foreground",
          isOpen && "border-ring ring-1 ring-ring"
        )}
      >
        <div className="flex items-center gap-2 truncate">
          <Clock className="size-3.5 text-primary shrink-0" />
          <span className="font-mono font-medium truncate">{displayText}</span>
        </div>
        <ChevronDown
          className={cn(
            "size-3.5 text-muted-foreground shrink-0 transition-transform duration-200",
            isOpen && "rotate-180"
          )}
        />
      </button>

      {/* Popover Dropdown */}
      {isOpen && (
        <div className="absolute top-full right-0 z-[100] mt-1 w-48 rounded-md border border-border bg-popover/95 backdrop-blur-sm p-1.5 text-popover-foreground shadow-xl ring-1 ring-border/50 outline-none animate-in fade-in-0 zoom-in-95">
          {/* Quick Manual Input */}
          <div className="p-1 pb-1.5 border-b border-border/60 mb-1">
            <input
              type="time"
              value={customInput}
              onChange={(e) => {
                setCustomInput(e.target.value)
                if (e.target.value) onChange(e.target.value)
              }}
              onKeyDown={handleCustomInputApply}
              className="w-full h-7 px-2 rounded-sm border border-input bg-card text-foreground font-mono text-xs focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </div>

          {/* Preset Time Slots List */}
          <div
            ref={listRef}
            className="max-h-52 overflow-y-auto space-y-0.5 scrollbar-thin pr-0.5"
          >
            {TIME_SLOTS.map((slot) => {
              const selected = value === slot
              return (
                <button
                  key={slot}
                  type="button"
                  data-selected={selected}
                  onClick={() => handleSelectSlot(slot)}
                  className={cn(
                    "w-full flex items-center justify-between px-2 py-1.5 rounded-sm text-xs transition-colors cursor-pointer text-left font-mono",
                    selected
                      ? "bg-primary text-primary-foreground font-semibold"
                      : "text-foreground hover:bg-muted"
                  )}
                >
                  <span className="truncate">{formatTo12Hour(slot)}</span>
                  <span
                    className={cn(
                      "text-xs",
                      selected ? "text-primary-foreground/80" : "text-muted-foreground"
                    )}
                  >
                    {slot}
                  </span>
                  {selected && <Check className="size-3 shrink-0 ml-1" />}
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
