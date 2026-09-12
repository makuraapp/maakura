"use client"

import * as React from "react"
import { Popover } from "@base-ui/react/popover"
import { Clock, ChevronDown } from "lucide-react"
import { cn } from "@/lib/utils"

interface TimePickerProps {
  value: string // "HH:mm" (24-hour format)
  onChange: (timeStr: string) => void
  placeholder?: string
  className?: string
  id?: string
  disabled?: boolean
}

function parse24HourTime(timeStr: string) {
  const [hStr, mStr] = (timeStr || "09:00").split(":")
  const h24 = parseInt(hStr, 10) || 0
  const m = parseInt(mStr, 10) || 0
  const period: "AM" | "PM" = h24 >= 12 ? "PM" : "AM"
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12
  return { h12, m, period }
}

function formatTo24HourTime(h12: number, m: number, period: "AM" | "PM"): string {
  let h24: number
  if (period === "PM") {
    h24 = h12 === 12 ? 12 : h12 + 12
  } else {
    h24 = h12 === 12 ? 0 : h12
  }
  const hh = String(h24).padStart(2, "0")
  const mm = String(m).padStart(2, "0")
  return `${hh}:${mm}`
}

function formatToDisplay(h12: number, m: number, period: "AM" | "PM"): string {
  const hh = String(h12).padStart(2, "0")
  const mm = String(m).padStart(2, "0")
  return `${hh}:${mm} ${period}`
}

function parseUserInput(text: string): { h12: number; m: number; period: "AM" | "PM" } | null {
  if (!text) return null
  const trimmed = text.trim().toLowerCase()

  // 12-hour or 24-hour format: "7:30 pm", "07:30pm", "7:30 am", "14:30", "7:30"
  const matchTime = trimmed.match(/^(\d{1,2}):(\d{2})\s*(am|pm)?$/)
  if (matchTime) {
    let h = parseInt(matchTime[1], 10)
    const m = parseInt(matchTime[2], 10)
    const pStr = matchTime[3]
    if (m >= 0 && m <= 59) {
      if (pStr) {
        if (h >= 1 && h <= 12) {
          return { h12: h, m, period: pStr.toUpperCase() as "AM" | "PM" }
        }
      } else {
        if (h >= 0 && h <= 23) {
          const period: "AM" | "PM" = h >= 12 ? "PM" : "AM"
          const h12 = h % 12 === 0 ? 12 : h % 12
          return { h12, m, period }
        }
      }
    }
  }

  // Hour with AM/PM: "7pm", "7 pm", "9am"
  const matchHour = trimmed.match(/^(\d{1,2})\s*(am|pm)$/)
  if (matchHour) {
    const h = parseInt(matchHour[1], 10)
    const pStr = matchHour[2]
    if (h >= 1 && h <= 12) {
      return { h12: h, m: 0, period: pStr.toUpperCase() as "AM" | "PM" }
    }
  }

  return null
}

const HOURS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]
const MINUTES_5 = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55]
const PERIODS: ("AM" | "PM")[] = ["AM", "PM"]

export function CustomTimePicker({
  value,
  onChange,
  placeholder = "Select time",
  className,
  id,
  disabled = false,
}: TimePickerProps) {
  const [isOpen, setIsOpen] = React.useState(false)

  const parsed = React.useMemo(() => parse24HourTime(value), [value])
  const [inputText, setInputText] = React.useState(() =>
    value ? formatToDisplay(parsed.h12, parsed.m, parsed.period) : ""
  )

  const containerRef = React.useRef<HTMLDivElement>(null)
  const hoursRef = React.useRef<HTMLDivElement>(null)
  const minutesRef = React.useRef<HTMLDivElement>(null)

  // Sync displayed text when value prop changes externally
  React.useEffect(() => {
    if (value) {
      setInputText(formatToDisplay(parsed.h12, parsed.m, parsed.period))
    } else {
      setInputText("")
    }
  }, [value, parsed.h12, parsed.m, parsed.period])

  // Include custom minute in the list if not a multiple of 5
  const minutesList = React.useMemo(() => {
    if (MINUTES_5.includes(parsed.m)) return MINUTES_5
    return [...MINUTES_5, parsed.m].sort((a, b) => a - b)
  }, [parsed.m])

  // Auto-scroll selected hour and minute into view when popover opens
  React.useEffect(() => {
    if (isOpen) {
      const timer = setTimeout(() => {
        if (hoursRef.current) {
          const sel = hoursRef.current.querySelector('[data-selected="true"]')
          if (sel) sel.scrollIntoView({ block: "center", behavior: "smooth" })
        }
        if (minutesRef.current) {
          const sel = minutesRef.current.querySelector('[data-selected="true"]')
          if (sel) sel.scrollIntoView({ block: "center", behavior: "smooth" })
        }
      }, 50)
      return () => clearTimeout(timer)
    }
  }, [isOpen])

  const update = (h12: number, m: number, period: "AM" | "PM") => {
    const formatted = formatTo24HourTime(h12, m, period)
    onChange(formatted)
    setInputText(formatToDisplay(h12, m, period))
  }

  const handleSelectHour = (h: number) => {
    update(h, parsed.m, parsed.period)
  }

  const handleSelectMinute = (m: number) => {
    update(parsed.h12, m, parsed.period)
  }

  const handleSelectPeriod = (p: "AM" | "PM") => {
    update(parsed.h12, parsed.m, p)
  }

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const text = e.target.value
    setInputText(text)
    const result = parseUserInput(text)
    if (result) {
      onChange(formatTo24HourTime(result.h12, result.m, result.period))
    }
  }

  const handleBlur = () => {
    const result = parseUserInput(inputText)
    if (result) {
      update(result.h12, result.m, result.period)
    } else if (value) {
      setInputText(formatToDisplay(parsed.h12, parsed.m, parsed.period))
    } else {
      setInputText("")
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault()
      const result = parseUserInput(inputText)
      if (result) {
        update(result.h12, result.m, result.period)
        setIsOpen(false)
      }
    } else if (e.key === "ArrowDown" && !isOpen) {
      e.preventDefault()
      setIsOpen(true)
    }
  }

  return (
    <Popover.Root open={isOpen} onOpenChange={setIsOpen}>
      <div
        ref={containerRef}
        className={cn(
          "flex h-9 w-full items-center rounded-md border border-input bg-card px-2.5 py-1.5 text-xs text-foreground shadow-2xs transition-colors focus-within:border-ring focus-within:ring-1 focus-within:ring-ring",
          disabled && "opacity-50 cursor-not-allowed",
          className
        )}
      >
        <Clock className="size-3.5 text-primary shrink-0 mr-2" />
        <input
          id={id}
          type="text"
          disabled={disabled}
          value={inputText}
          onChange={handleInputChange}
          onClick={() => !disabled && setIsOpen(true)}
          onFocus={() => !disabled && setIsOpen(true)}
          onBlur={handleBlur}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          className="flex-1 min-w-0 bg-transparent text-xs font-mono outline-none text-foreground placeholder:text-muted-foreground"
        />
        <Popover.Trigger
          render={
            <button
              type="button"
              tabIndex={-1}
              disabled={disabled}
              aria-label="Toggle time picker dropdown"
              className="p-1 rounded text-muted-foreground hover:text-foreground cursor-pointer outline-none shrink-0"
            />
          }
        >
          <ChevronDown
            className={cn(
              "size-3.5 transition-transform duration-200",
              isOpen && "rotate-180"
            )}
          />
        </Popover.Trigger>
      </div>

      <Popover.Portal>
        <Popover.Positioner
          anchor={containerRef}
          side="bottom"
          align="start"
          sideOffset={4}
          className="z-[150]"
        >
          <Popover.Popup
            initialFocus={false}
            finalFocus={false}
            className="z-[150] w-56 rounded-md border border-border bg-popover/98 backdrop-blur-md p-2 text-popover-foreground shadow-xl ring-1 ring-border/50 outline-none"
          >
            {/* 3 Clean Columns: Hr | Min | AM/PM */}
            <div className="grid grid-cols-3 divide-x divide-border/50 text-center">
              {/* Hours Column */}
              <div className="px-1">
                <div className="text-[10px] font-semibold text-muted-foreground uppercase pb-1 tracking-wider">
                  Hr
                </div>
                <div
                  ref={hoursRef}
                  className="h-44 overflow-y-auto space-y-0.5 scrollbar-none py-0.5"
                >
                  {HOURS.map((h) => {
                    const isSelected = parsed.h12 === h
                    return (
                      <button
                        key={h}
                        type="button"
                        data-selected={isSelected}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => handleSelectHour(h)}
                        className={cn(
                          "w-full h-6.5 flex items-center justify-center rounded-sm text-xs font-mono transition-colors cursor-pointer select-none",
                          isSelected
                            ? "bg-primary text-primary-foreground font-semibold shadow-xs"
                            : "text-foreground hover:bg-muted"
                        )}
                      >
                        {String(h).padStart(2, "0")}
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Minutes Column */}
              <div className="px-1">
                <div className="text-[10px] font-semibold text-muted-foreground uppercase pb-1 tracking-wider">
                  Min
                </div>
                <div
                  ref={minutesRef}
                  className="h-44 overflow-y-auto space-y-0.5 scrollbar-none py-0.5"
                >
                  {minutesList.map((m) => {
                    const isSelected = parsed.m === m
                    return (
                      <button
                        key={m}
                        type="button"
                        data-selected={isSelected}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => handleSelectMinute(m)}
                        className={cn(
                          "w-full h-6.5 flex items-center justify-center rounded-sm text-xs font-mono transition-colors cursor-pointer select-none",
                          isSelected
                            ? "bg-primary text-primary-foreground font-semibold shadow-xs"
                            : "text-foreground hover:bg-muted"
                        )}
                      >
                        {String(m).padStart(2, "0")}
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* AM / PM Column */}
              <div className="px-1">
                <div className="text-[10px] font-semibold text-muted-foreground uppercase pb-1 tracking-wider">
                  Period
                </div>
                <div className="h-44 space-y-1 py-0.5">
                  {PERIODS.map((p) => {
                    const isSelected = parsed.period === p
                    return (
                      <button
                        key={p}
                        type="button"
                        data-selected={isSelected}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => handleSelectPeriod(p)}
                        className={cn(
                          "w-full h-8 flex items-center justify-center rounded-sm text-xs font-semibold transition-colors cursor-pointer select-none",
                          isSelected
                            ? "bg-primary text-primary-foreground font-semibold shadow-xs"
                            : "text-foreground hover:bg-muted"
                        )}
                      >
                        {p}
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}
