"use client"

import * as React from "react"
import { Popover } from "@base-ui/react/popover"
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, ChevronDown } from "lucide-react"
import { cn } from "@/lib/utils"

interface DatePickerProps {
  value: string // "YYYY-MM-DD"
  onChange: (dateStr: string) => void
  placeholder?: string
  className?: string
  id?: string
  disabled?: boolean
}

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
]

const DAYS_OF_WEEK = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"]

export function CustomDatePicker({
  value,
  onChange,
  placeholder = "Select date",
  className,
  id,
  disabled = false,
}: DatePickerProps) {
  const [isOpen, setIsOpen] = React.useState(false)

  // Parse initial selected date or fallback to today
  const selectedDate = React.useMemo(() => {
    if (!value) return null
    const [y, m, d] = value.split("-").map((v) => parseInt(v, 10))
    if (!y || !m || !d) return null
    return new Date(y, m - 1, d)
  }, [value])

  // View state for navigating months
  const [viewDate, setViewDate] = React.useState<Date>(() => {
    return selectedDate ? new Date(selectedDate) : new Date()
  })

  // Sync viewDate if value changes externally
  React.useEffect(() => {
    if (selectedDate) {
      setViewDate(new Date(selectedDate))
    }
  }, [selectedDate])

  // Helpers for calendar calculation
  const year = viewDate.getFullYear()
  const month = viewDate.getMonth()

  const firstDayOfMonth = new Date(year, month, 1).getDay()
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  const daysInPrevMonth = new Date(year, month, 0).getDate()

  const prevMonthDays = React.useMemo(() => {
    const days: number[] = []
    for (let i = firstDayOfMonth - 1; i >= 0; i--) {
      days.push(daysInPrevMonth - i)
    }
    return days
  }, [firstDayOfMonth, daysInPrevMonth])

  const currentMonthDays = React.useMemo(() => {
    const days: number[] = []
    for (let i = 1; i <= daysInMonth; i++) {
      days.push(i)
    }
    return days
  }, [daysInMonth])

  const nextMonthDays = React.useMemo(() => {
    const totalSlots = prevMonthDays.length + currentMonthDays.length
    const remainder = totalSlots % 7
    if (remainder === 0) return []
    const toFill = 7 - remainder
    const days: number[] = []
    for (let i = 1; i <= toFill; i++) {
      days.push(i)
    }
    return days
  }, [prevMonthDays, currentMonthDays])

  const handlePrevMonth = (e: React.MouseEvent) => {
    e.stopPropagation()
    setViewDate(new Date(year, month - 1, 1))
  }

  const handleNextMonth = (e: React.MouseEvent) => {
    e.stopPropagation()
    setViewDate(new Date(year, month + 1, 1))
  }

  const handleSelectDay = (day: number) => {
    const mStr = String(month + 1).padStart(2, "0")
    const dStr = String(day).padStart(2, "0")
    const dateStr = `${year}-${mStr}-${dStr}`
    onChange(dateStr)
    setIsOpen(false)
  }

  const handleSelectToday = (e: React.MouseEvent) => {
    e.stopPropagation()
    const now = new Date()
    const yStr = now.getFullYear()
    const mStr = String(now.getMonth() + 1).padStart(2, "0")
    const dStr = String(now.getDate()).padStart(2, "0")
    onChange(`${yStr}-${mStr}-${dStr}`)
    setViewDate(new Date(now.getFullYear(), now.getMonth(), 1))
    setIsOpen(false)
  }

  const isToday = (day: number) => {
    const today = new Date()
    return (
      today.getFullYear() === year &&
      today.getMonth() === month &&
      today.getDate() === day
    )
  }

  const isSelected = (day: number) => {
    if (!selectedDate) return false
    return (
      selectedDate.getFullYear() === year &&
      selectedDate.getMonth() === month &&
      selectedDate.getDate() === day
    )
  }

  // Display text formatted nicely
  const displayText = React.useMemo(() => {
    if (!selectedDate) return placeholder
    return selectedDate.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    })
  }, [selectedDate, placeholder])

  return (
    <Popover.Root open={isOpen} onOpenChange={setIsOpen}>
      <Popover.Trigger
        render={
          <button
            type="button"
            id={id}
            disabled={disabled}
            className={cn(
              "flex h-9 w-full items-center justify-between gap-2 rounded-md border border-input bg-card px-3 py-1.5 text-xs text-foreground shadow-2xs transition-colors cursor-pointer outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:border-ring disabled:cursor-not-allowed disabled:opacity-50 hover:bg-muted/30",
              !value && "text-muted-foreground",
              isOpen && "border-ring ring-1 ring-ring",
              className
            )}
          />
        }
      >
        <div className="flex items-center gap-2 truncate">
          <CalendarIcon className="size-3.5 text-primary shrink-0" />
          <span className="font-medium truncate">{displayText}</span>
        </div>
        <ChevronDown
          className={cn(
            "size-3.5 text-muted-foreground shrink-0 transition-transform duration-200",
            isOpen && "rotate-180"
          )}
        />
      </Popover.Trigger>

      <Popover.Portal>
        <Popover.Positioner side="bottom" align="start" sideOffset={4} className="z-[150]">
          <Popover.Popup className="z-[150] w-64 rounded-md border border-border bg-popover/95 backdrop-blur-sm p-3 text-popover-foreground shadow-xl ring-1 ring-border/50 outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95">
            {/* Month & Year Navigation Header */}
            <div className="flex items-center justify-between pb-2 mb-2 border-b border-border/60">
              <span className="text-xs font-semibold text-foreground">
                {MONTH_NAMES[month]} {year}
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={handlePrevMonth}
                  className="size-6 flex items-center justify-center rounded-sm hover:bg-muted text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                  title="Previous Month"
                >
                  <ChevronLeft className="size-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleNextMonth}
                  className="size-6 flex items-center justify-center rounded-sm hover:bg-muted text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                  title="Next Month"
                >
                  <ChevronRight className="size-3.5" />
                </button>
              </div>
            </div>

            {/* Days of Week Header */}
            <div className="grid grid-cols-7 gap-1 text-center mb-1">
              {DAYS_OF_WEEK.map((d) => (
                <span
                  key={d}
                  className="text-xs font-semibold text-muted-foreground/80 select-none"
                >
                  {d}
                </span>
              ))}
            </div>

            {/* Calendar Day Grid */}
            <div className="grid grid-cols-7 gap-1 text-center">
              {/* Previous Month Days */}
              {prevMonthDays.map((d, i) => (
                <span
                  key={`prev-${i}`}
                  className="h-7 w-7 flex items-center justify-center text-xs text-muted-foreground/40 select-none mx-auto"
                >
                  {d}
                </span>
              ))}

              {/* Current Month Days */}
              {currentMonthDays.map((d) => {
                const selected = isSelected(d)
                const today = isToday(d)
                return (
                  <button
                    key={`day-${d}`}
                    type="button"
                    onClick={() => handleSelectDay(d)}
                    className={cn(
                      "h-7 w-7 flex items-center justify-center text-xs rounded-sm mx-auto transition-colors cursor-pointer select-none",
                      selected
                        ? "bg-primary text-primary-foreground font-semibold shadow-xs"
                        : today
                        ? "border border-primary/50 font-semibold text-foreground hover:bg-muted"
                        : "text-foreground hover:bg-muted/80"
                    )}
                  >
                    {d}
                  </button>
                )
              })}

              {/* Next Month Days */}
              {nextMonthDays.map((d, i) => (
                <span
                  key={`next-${i}`}
                  className="h-7 w-7 flex items-center justify-center text-xs text-muted-foreground/40 select-none mx-auto"
                >
                  {d}
                </span>
              ))}
            </div>

            {/* Quick Footer */}
            <div className="flex items-center justify-between pt-2 mt-2 border-t border-border/50 text-xs">
              <button
                type="button"
                onClick={handleSelectToday}
                className="text-primary hover:underline font-medium cursor-pointer"
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="text-muted-foreground hover:text-foreground cursor-pointer"
              >
                Close
              </button>
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}
