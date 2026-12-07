"use client"

import { useState, useEffect, useMemo } from "react"
import {
  Calendar,
  Clock,
  Globe,
  Loader2,
  Sliders,
  Plus,
  Trash2,
  Bug,
  Shield,
  Server,
} from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Badge } from "@/components/ui/badge"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { CustomDatePicker } from "@/components/ui/custom-date-picker"
import { CustomTimePicker } from "@/components/ui/custom-time-picker"
import { toast } from "sonner"
import {
  createScheduleAction,
  updateScheduleAction,
  previewScheduleAction,
} from "../actions/schedule-actions"
import type { CrawlSchedule, ScheduleInput, MisfirePolicy } from "../types"

interface ScheduleDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  projectId: string
  spiderName?: string
  crawlers?: Array<{
    spiderName: string
    name: string
    defaultProxyProfileId?: string | null
    defaultProxyProfileName?: string | null
    defaultComputeTargetId?: string | null
    defaultComputeTargetName?: string | null
  }>
  scheduleToEdit?: CrawlSchedule | null
  onSuccess?: () => void
}

const COMMON_TIMEZONES = [
  "UTC",
  "Asia/Kathmandu",
  "Asia/Kolkata",
  "Asia/Dubai",
  "Asia/Singapore",
  "Asia/Tokyo",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "Europe/London",
  "Europe/Paris",
  "Europe/Berlin",
  "Australia/Sydney",
]

type FrequencyType =
  | "once"
  | "every_5_min"
  | "every_15_min"
  | "every_30_min"
  | "every_hour"
  | "every_2_hours"
  | "every_6_hours"
  | "every_12_hours"
  | "daily"
  | "weekly"
  | "custom"

const getTodayDateString = (d: Date = new Date()) => {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, "0")
  const day = String(d.getDate()).padStart(2, "0")
  return `${y}-${m}-${day}`
}

const getTodayTimeString = (d: Date = new Date()) => {
  const h = String(d.getHours()).padStart(2, "0")
  const m = String(d.getMinutes()).padStart(2, "0")
  return `${h}:${m}`
}

export function ScheduleDialog({
  open,
  onOpenChange,
  projectId,
  spiderName: initialSpiderName,
  crawlers = [],
  scheduleToEdit,
  onSuccess,
}: ScheduleDialogProps) {
  const isEditing = Boolean(scheduleToEdit)

  const effectiveSpider =
    scheduleToEdit?.spiderName ||
    initialSpiderName ||
    crawlers[0]?.spiderName ||
    ""

  // Form State
  const [name, setName] = useState(scheduleToEdit?.name || "")
  const [frequency, setFrequency] = useState<FrequencyType>("every_30_min")
  const [startDate, setStartDate] = useState(getTodayDateString())
  const [startTime, setStartTime] = useState(getTodayTimeString())
  const [customCron, setCustomCron] = useState(scheduleToEdit?.cron || "*/30 * * * *")
  const [timezone, setTimezone] = useState(
    scheduleToEdit?.timezone ||
    Intl.DateTimeFormat().resolvedOptions().timeZone ||
    "UTC"
  )
  const [maxRetries, setMaxRetries] = useState(scheduleToEdit?.maxRetries ?? 0)
  const [timeoutSeconds, setTimeoutSeconds] = useState<number | string>(
    scheduleToEdit?.timeoutSeconds ?? ""
  )
  const [misfirePolicy, setMisfirePolicy] = useState<MisfirePolicy>(
    scheduleToEdit?.misfirePolicy || "RUN_ONCE"
  )
  const [enabled, setEnabled] = useState(scheduleToEdit?.enabled ?? true)

  // Selected target spider for this schedule
  const [selectedSpider, setSelectedSpider] = useState(effectiveSpider)

  // Proxy profile selection
  const [proxyProfiles, setProxyProfiles] = useState<
    Array<{
      id: string
      name: string
      rotationStrategy: string
      isDefault: boolean
      activeProxies: number
    }>
  >([])
  const [proxyProfileId, setProxyProfileId] = useState<string>(
    scheduleToEdit?.proxyProfileId || "__none__"
  )
  const [computeTargets, setComputeTargets] = useState<
    Array<{ id: string; name: string; type: string; region: string }>
  >([])
  const [computeTargetId, setComputeTargetId] = useState<string>(
    scheduleToEdit?.computeTargetId || "__none__"
  )

  // Spider arguments (KV & JSON modes)
  const [argsMode, setArgsMode] = useState<"kv" | "json">("kv")
  const [argPairs, setArgPairs] = useState<{ key: string; value: string }[]>([])
  const [rawArgsJson, setRawArgsJson] = useState("")

  // Preview State
  const [previewRuns, setPreviewRuns] = useState<string[]>([])
  const [previewLoading, setPreviewLoading] = useState(false)
  const [previewError, setPreviewError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  // Compute active cron string
  const activeCron = useMemo(() => {
    const [hStr, mStr] = (startTime || "09:00").split(":")
    const h = parseInt(hStr, 10) || 0
    const m = parseInt(mStr, 10) || 0

    // Compute day of week from startDate for weekly frequency (0=Sun, 1=Mon, ..., 6=Sat)
    let dow = 1
    if (startDate) {
      const [y, mon, d] = startDate.split("-").map((v) => parseInt(v, 10))
      if (y && mon && d) {
        dow = new Date(y, mon - 1, d).getDay()
      }
    }

    switch (frequency) {
      case "once": {
        if (!startDate || !startTime) return "@once"
        const d = new Date(`${startDate}T${startTime}`)
        if (isNaN(d.getTime())) return "@once"
        return `${d.getMinutes()} ${d.getHours()} ${d.getDate()} ${d.getMonth() + 1} *`
      }
      case "every_5_min":
        return "*/5 * * * *"
      case "every_15_min":
        return "*/15 * * * *"
      case "every_30_min":
        return "*/30 * * * *"
      case "every_hour":
        return "0 * * * *"
      case "every_2_hours":
        return "0 */2 * * *"
      case "every_6_hours":
        return "0 */6 * * *"
      case "every_12_hours":
        return "0 */12 * * *"
      case "daily":
        return `${m} ${h} * * *`
      case "weekly":
        return `${m} ${h} * * ${dow}`
      case "custom":
      default:
        return customCron.trim() || "*/30 * * * *"
    }
  }, [frequency, startDate, startTime, customCron])

  // Map a stored cron expression back to friendly builder controls
  const parseCronToState = (cron: string): FrequencyType => {
    if (cron === "@once") return "once"
    const parts = cron.trim().split(/\s+/)
    if (parts.length !== 5) return "custom"
    const [min, hour, dom, mon, dow] = parts
    const minuteIsEveryNN = /^\*\/(\d+)$/.exec(min)
    if (minuteIsEveryNN) {
      const n = Number(minuteIsEveryNN[1])
      if (n === 5) return "every_5_min"
      if (n === 15) return "every_15_min"
      if (n === 30) return "every_30_min"
    }
    if (min === "0" && hour === "*") return "every_hour"
    if (min === "0" && /^\*\/2$/.test(hour)) return "every_2_hours"
    if (min === "0" && /^\*\/6$/.test(hour)) return "every_6_hours"
    if (min === "0" && /^\*\/12$/.test(hour)) return "every_12_hours"
    if (dom === "*" && mon === "*" && dow === "*") return "daily"
    if (dom === "*" && mon === "*" && /^\d+$/.test(dow) && Number(dow) <= 7) return "weekly"
    if (dom !== "*" && mon !== "*" && dow === "*") return "once"
    return "custom"
  }

  // Initialize form state when opened
  useEffect(() => {
    if (!open) return

    const now = new Date()
    const defaultDate = getTodayDateString(now)
    const defaultTime = getTodayTimeString(now)

    if (scheduleToEdit) {
      setName(scheduleToEdit.name)
      setTimezone(scheduleToEdit.timezone)
      setCustomCron(scheduleToEdit.cron)
      setFrequency(parseCronToState(scheduleToEdit.cron))

      if (scheduleToEdit.nextRunAt) {
        const nextD = new Date(scheduleToEdit.nextRunAt)
        setStartDate(getTodayDateString(nextD))
        setStartTime(getTodayTimeString(nextD))
      } else {
        setStartDate(defaultDate)
        setStartTime(defaultTime)
      }

      setMaxRetries(scheduleToEdit.maxRetries)
      setTimeoutSeconds(scheduleToEdit.timeoutSeconds ?? "")
      setMisfirePolicy(scheduleToEdit.misfirePolicy)
      setEnabled(scheduleToEdit.enabled)
      setProxyProfileId(scheduleToEdit.proxyProfileId || "__none__")
      setComputeTargetId(scheduleToEdit.computeTargetId || "__none__")

      if (scheduleToEdit.spiderArgs && Object.keys(scheduleToEdit.spiderArgs).length > 0) {
        const pairs = Object.entries(scheduleToEdit.spiderArgs).map(([k, v]) => ({
          key: k,
          value: typeof v === "string" ? v : JSON.stringify(v),
        }))
        setArgPairs(pairs)
        setRawArgsJson(JSON.stringify(scheduleToEdit.spiderArgs, null, 2))
      } else {
        setArgPairs([])
        setRawArgsJson("")
      }
    } else {
      setName(effectiveSpider ? `${effectiveSpider} Schedule` : "Regular Schedule")
      setFrequency("every_30_min")
      setStartDate(defaultDate)
      setStartTime(defaultTime)
      setCustomCron("*/30 * * * *")
      setTimezone(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC")
      setMaxRetries(0)
      setTimeoutSeconds("")
      setMisfirePolicy("RUN_ONCE")
      setEnabled(true)
      setArgPairs([])
      setSelectedSpider(effectiveSpider)
      setProxyProfileId("__none__")
      setComputeTargetId("__none__")
    }
  }, [open, scheduleToEdit, effectiveSpider])

  // Load enabled proxy profiles & compute targets when dialog opens
  useEffect(() => {
    if (!open) return
    let active = true
    Promise.all([
      fetch("/api/proxies?enabledOnly=true").then((r) => r.json()).catch(() => null),
      fetch("/api/compute?enabledOnly=true").then((r) => r.json()).catch(() => null),
    ]).then(([proxyRes, computeRes]) => {
      if (!active) return
      if (proxyRes?.success && Array.isArray(proxyRes.data)) {
        setProxyProfiles(proxyRes.data)
      }
      if (computeRes?.success && Array.isArray(computeRes.data)) {
        setComputeTargets(computeRes.data)
      }
    })
    return () => {
      active = false
    }
  }, [open])

  const selectedCrawlerObj = crawlers.find(
    (c) => c.spiderName === (selectedSpider || effectiveSpider)
  )
  const spiderDefaultProfileName =
    selectedCrawlerObj?.defaultProxyProfileName ||
    proxyProfiles.find((p) => p.id === selectedCrawlerObj?.defaultProxyProfileId)?.name ||
    null
  const spiderDefaultComputeName =
    selectedCrawlerObj?.defaultComputeTargetName ||
    computeTargets.find((t) => t.id === selectedCrawlerObj?.defaultComputeTargetId)?.name ||
    null

  const addArgPair = () => setArgPairs([...argPairs, { key: "", value: "" }])
  const removeArgPair = (index: number) => setArgPairs(argPairs.filter((_, i) => i !== index))
  const updateArgPair = (index: number, field: "key" | "value", val: string) => {
    const next = [...argPairs]
    next[index][field] = val
    setArgPairs(next)
  }

  // Trigger preview fetch whenever cron, timezone, or start time changes
  useEffect(() => {
    if (!open) return

    let isMounted = true
    setPreviewLoading(true)
    setPreviewError(null)

    const timer = setTimeout(async () => {
      try {
        const combinedStr = `${startDate}T${startTime}`

        if (frequency === "once") {
          const runDate = new Date(combinedStr)
          if (isNaN(runDate.getTime())) {
            if (isMounted) setPreviewError("Invalid start date and time")
          } else {
            if (isMounted) {
              setPreviewRuns([runDate.toISOString()])
              setPreviewError(null)
            }
          }
          if (isMounted) setPreviewLoading(false)
          return
        }

        const res = await previewScheduleAction(activeCron, timezone, 2, combinedStr)
        if (!isMounted) return
        if (res.success && res.result?.nextRuns) {
          setPreviewRuns(res.result.nextRuns)
          setPreviewError(null)
        } else {
          setPreviewRuns([])
          setPreviewError(res.error || "Invalid cron expression")
        }
      } catch (err: any) {
        if (isMounted) {
          setPreviewRuns([])
          setPreviewError(err.message || "Failed to preview next executions")
        }
      } finally {
        if (isMounted) setPreviewLoading(false)
      }
    }, 250)

    return () => {
      isMounted = false
      clearTimeout(timer)
    }
  }, [activeCron, timezone, startDate, startTime, frequency, open])

  // Submit Handler
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    if (!name.trim()) {
      toast.error("Schedule name is required")
      return
    }
    if (previewError) {
      toast.error(previewError)
      return
    }

    // Build final arguments object
    let finalArgs: Record<string, any> = {}
    if (argsMode === "kv") {
      for (const pair of argPairs) {
        if (pair.key.trim()) {
          finalArgs[pair.key.trim()] = pair.value
        }
      }
    } else {
      if (rawArgsJson.trim()) {
        try {
          finalArgs = JSON.parse(rawArgsJson)
        } catch {
          toast.error("Invalid JSON format in Spider Arguments.")
          return
        }
      }
    }

    setSaving(true)
    try {
      const combined = new Date(`${startDate}T${startTime}`)
      const nextRunAnchor = !isNaN(combined.getTime()) ? combined.toISOString() : undefined

      const payload: ScheduleInput = {
        spiderName: effectiveSpider,
        name: name.trim(),
        cron: activeCron,
        timezone,
        spiderArgs: finalArgs,
        maxRetries: Number(maxRetries) || 0,
        timeoutSeconds: timeoutSeconds ? Number(timeoutSeconds) : null,
        misfirePolicy,
        enabled,
        proxyProfileId: proxyProfileId && proxyProfileId !== "__none__" ? proxyProfileId : null,
        computeTargetId: computeTargetId && computeTargetId !== "__none__" ? computeTargetId : null,
        nextRunAt: nextRunAnchor,
      }

      if (isEditing && scheduleToEdit) {
        const res = await updateScheduleAction(scheduleToEdit.id, projectId, payload)
        if (res.success) {
          toast.success("Schedule updated successfully")
          onOpenChange(false)
          onSuccess?.()
        } else {
          toast.error(res.error || "Failed to update schedule")
        }
      } else {
        const res = await createScheduleAction(projectId, payload)
        if (res.success) {
          toast.success("Crawl schedule created successfully")
          onOpenChange(false)
          onSuccess?.()
        } else {
          toast.error(res.error || "Failed to create schedule")
        }
      }
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setSaving(false)
    }
  }

  // Format date preview compactly
  const formatPreviewDate = (isoStr: string) => {
    try {
      const date = new Date(isoStr)
      return new Intl.DateTimeFormat("en-US", {
        timeZone: timezone,
        weekday: "short",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "numeric",
        hour12: true,
      }).format(date)
    } catch {
      return isoStr
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md p-5">
        <DialogHeader className="space-y-1 pb-0">
          <div className="flex items-center gap-2">
            <Calendar className="size-4 text-primary shrink-0" />
            <DialogTitle className="text-base font-semibold">
              {isEditing ? "Edit Crawl Schedule" : "Create Crawl Schedule"}
            </DialogTitle>
          </div>
          <DialogDescription className="text-xs">
            Configure automated Scrapy spider execution rules.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 pt-2">
          {/* 1. Name of the Schedule */}
          <div className="space-y-1.5">
            <Label htmlFor="schedule-name" className="text-xs font-semibold block">
              Schedule Name <span className="text-destructive">*</span>
            </Label>
            <Input
              id="schedule-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Daily Quotes Crawl"
              className="text-xs h-9"
              autoFocus
              required
            />
          </div>

          {/* 1b. Target Spider Selector */}
          <div className="space-y-1.5">
            <Label htmlFor="schedule-spider" className="text-xs font-semibold flex items-center gap-1.5">
              <Bug className="size-3 text-primary" />
              <span>Spider</span>
            </Label>
            {crawlers.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No spiders found in this project. Add spiders first to schedule runs.
              </p>
            ) : (
              <Select
                value={selectedSpider}
                onValueChange={(val: any) => val && setSelectedSpider(val)}
              >
                <SelectTrigger id="schedule-spider" className="h-9 font-mono text-xs">
                  <SelectValue placeholder="Select a spider" />
                </SelectTrigger>
                <SelectContent className="max-h-60">
                  {crawlers.map((c) => (
                    <SelectItem key={c.spiderName} value={c.spiderName} className="font-mono text-xs">
                      {c.name || c.spiderName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>

          {/* 2. Frequency Dropdown & Timezone */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5 min-w-0">
              <Label htmlFor="frequency" className="text-xs font-semibold flex items-center gap-1.5">
                <Clock className="size-3 text-primary" />
                <span>Frequency</span>
              </Label>
              <Select
                value={frequency}
                onValueChange={(val: any) => val && setFrequency(val as FrequencyType)}
              >
                <SelectTrigger id="frequency" className="h-9 font-sans text-xs">
                  <SelectValue placeholder="Select frequency" />
                </SelectTrigger>
                <SelectContent className="max-h-60">
                  <SelectItem value="once" className="text-xs">Run Once (Single Execution)</SelectItem>
                  <SelectItem value="every_5_min" className="text-xs">Every 5 minutes</SelectItem>
                  <SelectItem value="every_15_min" className="text-xs">Every 15 minutes</SelectItem>
                  <SelectItem value="every_30_min" className="text-xs">Every 30 minutes</SelectItem>
                  <SelectItem value="every_hour" className="text-xs">Every hour</SelectItem>
                  <SelectItem value="every_2_hours" className="text-xs">Every 2 hours</SelectItem>
                  <SelectItem value="every_6_hours" className="text-xs">Every 6 hours</SelectItem>
                  <SelectItem value="every_12_hours" className="text-xs">Every 12 hours</SelectItem>
                  <SelectItem value="daily" className="text-xs">Daily</SelectItem>
                  <SelectItem value="weekly" className="text-xs">Weekly</SelectItem>
                  <SelectItem value="custom" className="text-xs">Custom Cron Expression</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5 min-w-0">
              <Label htmlFor="timezone" className="text-xs font-semibold flex items-center gap-1.5">
                <Globe className="size-3 text-primary" />
                <span>Timezone</span>
              </Label>
              <Select
                value={timezone}
                onValueChange={(val: any) => val && setTimezone(val)}
              >
                <SelectTrigger id="timezone" className="h-9 font-mono text-xs">
                  <SelectValue placeholder="Select timezone" />
                </SelectTrigger>
                <SelectContent className="max-h-56">
                  {COMMON_TIMEZONES.map((tz) => (
                    <SelectItem key={tz} value={tz} className="font-mono text-xs">
                      {tz}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* 3. Separated Start Date & Start Time inputs with Custom Sleek Calendar & Time Picker */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-semibold flex items-center gap-1.5">
                <Calendar className="size-3 text-primary" />
                <span>{frequency === "once" ? "Execution Date & Time" : "Start Date & Time"}</span>
              </Label>
              <span className="text-xs text-muted-foreground">
                {frequency === "once" ? "Executes once at this time" : "Starts recurring from this time"}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="startDate" className="text-xs text-muted-foreground font-medium">
                  Date
                </Label>
                <CustomDatePicker
                  id="startDate"
                  value={startDate}
                  onChange={setStartDate}
                  placeholder="Select date"
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="startTime" className="text-xs text-muted-foreground font-medium">
                  Time
                </Label>
                <CustomTimePicker
                  id="startTime"
                  value={startTime}
                  onChange={setStartTime}
                  placeholder="Select time"
                />
              </div>
            </div>
          </div>

          {/* 4. Conditional Input for Custom Cron */}
          {frequency === "custom" && (
            <div className="space-y-1.5 p-2.5 rounded-md bg-muted/20 border border-border text-xs">
              <div className="flex items-center justify-between">
                <Label htmlFor="customCron" className="text-xs font-semibold">
                  Custom Cron Expression
                </Label>
                <span className="text-xs text-muted-foreground font-mono">
                  (min hour dom mon dow)
                </span>
              </div>
              <Input
                id="customCron"
                value={customCron}
                onChange={(e) => setCustomCron(e.target.value)}
                placeholder="e.g. 0 9 * * 1-5"
                className="h-9 font-mono text-xs"
                required
              />
            </div>
          )}

          {/* 5. Next Run Date Time Display */}
          <div className="flex items-center justify-between p-2.5 rounded-md bg-muted/30 border border-border/80 text-xs">
            <div className="flex items-center gap-2 font-mono min-w-0 pr-2">
              <Badge variant="outline" className="text-xs px-1.5 py-0 font-mono shrink-0">
                {frequency === "once" ? "RUN_ONCE" : activeCron}
              </Badge>
              {previewLoading ? (
                <span className="text-muted-foreground text-xs flex items-center gap-1 font-sans truncate">
                  <Loader2 className="size-3 animate-spin" /> Calculating next run...
                </span>
              ) : previewError ? (
                <span className="text-destructive text-xs font-sans truncate">{previewError}</span>
              ) : previewRuns[0] ? (
                <span className="text-muted-foreground text-xs font-sans truncate">
                  Next Run: <strong className="text-foreground">{formatPreviewDate(previewRuns[0])}</strong>
                  {frequency === "once" && " (Runs once)"}
                </span>
              ) : null}
            </div>
          </div>

          {/* 6. Advanced Settings with KV / JSON Spider Arguments */}
          <details className="group rounded-md border border-border/60 bg-muted/10 p-2.5 text-xs">
            <summary className="font-semibold text-foreground cursor-pointer flex items-center justify-between list-none select-none">
              <span className="flex items-center gap-1.5 text-xs text-muted-foreground group-open:text-foreground">
                <Sliders className="size-3.5" />
                <span>Advanced Crawl Settings & Spider Arguments</span>
              </span>
              <span className="text-muted-foreground text-xs group-open:rotate-180 transition-transform">
                ▼
              </span>
            </summary>

            <div className="space-y-3.5 pt-3 mt-2 border-t border-border/50">
              {/* Spider Arguments KV / JSON */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-semibold text-foreground">
                    Spider Arguments
                  </Label>
                  <div className="flex items-center gap-1 bg-muted/50 p-0.5 rounded border border-border text-xs">
                    <button
                      type="button"
                      onClick={() => setArgsMode("kv")}
                      className={`px-2 py-0.5 rounded cursor-pointer ${
                        argsMode === "kv" ? "bg-card font-semibold shadow-xs text-foreground" : "text-muted-foreground"
                      }`}
                    >
                      Key-Value
                    </button>
                    <button
                      type="button"
                      onClick={() => setArgsMode("json")}
                      className={`px-2 py-0.5 rounded cursor-pointer ${
                        argsMode === "json" ? "bg-card font-semibold shadow-xs text-foreground" : "text-muted-foreground"
                      }`}
                    >
                      JSON
                    </button>
                  </div>
                </div>

                {argsMode === "kv" ? (
                  <div className="space-y-2">
                    {argPairs.map((pair, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <Input
                          placeholder="key"
                          value={pair.key}
                          onChange={(e) => updateArgPair(idx, "key", e.target.value)}
                          className="font-mono text-xs flex-1 h-8"
                        />
                        <Input
                          placeholder="value"
                          value={pair.value}
                          onChange={(e) => updateArgPair(idx, "value", e.target.value)}
                          className="font-mono text-xs flex-1 h-8"
                        />
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          onClick={() => removeArgPair(idx)}
                          className="text-muted-foreground hover:text-destructive cursor-pointer h-8 w-8 shrink-0"
                        >
                          <Trash2 className="size-3" />
                        </Button>
                      </div>
                    ))}
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={addArgPair}
                      className="gap-1 text-xs text-muted-foreground cursor-pointer"
                    >
                      <Plus className="size-3" />
                      <span>Add Argument</span>
                    </Button>
                  </div>
                ) : (
                  <textarea
                    value={rawArgsJson}
                    onChange={(e) => setRawArgsJson(e.target.value)}
                    placeholder='{"category": "books", "start_page": 1}'
                    rows={3}
                    className="w-full p-2 text-xs font-mono rounded-md border border-border bg-card text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                  />
                )}
              </div>

              {/* Max Retries & Timeout */}
              <div className="grid grid-cols-2 gap-3 pt-1 border-t border-border/40">
                <div className="space-y-1">
                  <Label htmlFor="maxRetries" className="text-xs">
                    Max Retries
                  </Label>
                  <Input
                    id="maxRetries"
                    type="number"
                    min={0}
                    max={10}
                    value={maxRetries}
                    onChange={(e) => setMaxRetries(parseInt(e.target.value) || 0)}
                    className="h-8 text-xs font-mono"
                  />
                </div>

                <div className="space-y-1">
                  <Label htmlFor="timeoutSeconds" className="text-xs">
                    Timeout (seconds)
                  </Label>
                  <Input
                    id="timeoutSeconds"
                    type="number"
                    min={10}
                    value={timeoutSeconds}
                    onChange={(e) => setTimeoutSeconds(e.target.value)}
                    placeholder="e.g. 3600"
                    className="h-8 text-xs font-mono"
                  />
                </div>
              </div>

              {/* Misfire Policy (Consistent dropdown styling) */}
              <div className="space-y-1">
                <Label htmlFor="misfirePolicy" className="text-xs">
                  Misfire Policy (Worker Downtime)
                </Label>
                <Select
                  value={misfirePolicy}
                  onValueChange={(val: any) => val && setMisfirePolicy(val as MisfirePolicy)}
                >
                  <SelectTrigger id="misfirePolicy" className="h-9 font-sans text-xs">
                    <SelectValue placeholder="Select misfire policy" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="RUN_ONCE" className="text-xs">
                      RUN_ONCE (Run once on recovery)
                    </SelectItem>
                    <SelectItem value="RUN_ALL_MISSED" className="text-xs">
                      RUN_ALL_MISSED (Catch up all missed)
                    </SelectItem>
                    <SelectItem value="SKIP_MISSED" className="text-xs">
                      SKIP_MISSED (Skip missed executions)
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </details>

          {/* 6b. Proxy Profile Selector */}
          <div className="space-y-1.5">
            <Label htmlFor="schedule-proxy-profile" className="text-xs font-semibold flex items-center gap-1.5">
              <Shield className="size-3.5 text-muted-foreground" />
              <span>Proxy Profile</span>
            </Label>
            <Select
              value={proxyProfileId}
              onValueChange={(val: any) => setProxyProfileId(val || "__none__")}
            >
              <SelectTrigger id="schedule-proxy-profile" className="h-9 text-xs">
                <SelectValue placeholder="Use Spider Default">
                  {(value: any) => {
                    if (!value || value === "__none__") {
                      return spiderDefaultProfileName
                        ? `Use Spider Default (${spiderDefaultProfileName})`
                        : "Use Spider Default (No Proxy)"
                    }
                    const p = proxyProfiles.find((pr) => pr.id === value)
                    if (!p) return scheduleToEdit?.proxyProfileName || "Selected Proxy Profile"
                    const isSpiderDefault = selectedCrawlerObj?.defaultProxyProfileId === p.id
                    return `${p.name} (${p.activeProxies} ${p.activeProxies === 1 ? "proxy" : "proxies"})${isSpiderDefault ? " — Spider Default" : ""}`
                  }}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__" className="text-xs">
                  {spiderDefaultProfileName
                    ? `Use Spider Default (${spiderDefaultProfileName})`
                    : "Use Spider Default (No Proxy)"}
                </SelectItem>
                {proxyProfiles.map((p) => {
                  const isSpiderDefault = selectedCrawlerObj?.defaultProxyProfileId === p.id
                  return (
                    <SelectItem key={p.id} value={p.id} className="text-xs">
                      {p.name} ({p.activeProxies} {p.activeProxies === 1 ? "proxy" : "proxies"} · {p.rotationStrategy})
                      {isSpiderDefault ? " — Spider Default" : ""}
                    </SelectItem>
                  )
                })}
              </SelectContent>
            </Select>
          </div>

          {/* 6c. Compute Target Selector */}
          {computeTargets.length > 0 && (
            <div className="space-y-1.5">
              <Label htmlFor="schedule-compute-target" className="text-xs font-semibold flex items-center gap-1.5">
                <Server className="size-3.5 text-muted-foreground" />
                <span>Compute Target</span>
              </Label>
              <Select
                value={computeTargetId}
                onValueChange={(val: any) => setComputeTargetId(val || "__none__")}
              >
                <SelectTrigger id="schedule-compute-target" className="h-9 text-xs">
                  <SelectValue placeholder="Use Spider Default">
                    {(value: any) => {
                      if (!value || value === "__none__") {
                        return spiderDefaultComputeName
                          ? `Use Spider Default (${spiderDefaultComputeName})`
                          : "Use Spider Default (Local Docker)"
                      }
                      const ct = computeTargets.find((t) => t.id === value)
                      if (!ct) return scheduleToEdit?.computeTargetName || "Selected Compute Target"
                      const label = ct.type === "aws_ecs" ? "AWS ECS" : "GCP Cloud Run"
                      return `${ct.name} (${label}${ct.region ? ` · ${ct.region}` : ""})`
                    }}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__" className="text-xs">
                    {spiderDefaultComputeName
                      ? `Use Spider Default (${spiderDefaultComputeName})`
                      : "Use Spider Default (Local Docker)"}
                  </SelectItem>
                  {computeTargets.map((ct) => {
                    const label = ct.type === "aws_ecs" ? "AWS ECS" : "GCP Cloud Run"
                    return (
                      <SelectItem key={ct.id} value={ct.id} className="text-xs">
                        {ct.name} ({label}{ct.region ? ` · ${ct.region}` : ""})
                      </SelectItem>
                    )
                  })}
                </SelectContent>
              </Select>
            </div>
          )}

          {/* 7. Enable Spider Schedule Switch */}
          <div className="flex items-center justify-between pt-1">
            <Label htmlFor="enable-schedule-switch" className="text-xs font-semibold cursor-pointer">
              Enable Schedule
            </Label>
            <Switch
              id="enable-schedule-switch"
              checked={enabled}
              onCheckedChange={setEnabled}
              aria-label="Enable Schedule"
            />
          </div>

          {/* 8. Footer Buttons */}
          <DialogFooter className="pt-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenChange(false)}
              disabled={saving}
              className="cursor-pointer"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={saving || Boolean(previewError)}
              className="gap-1.5 font-medium cursor-pointer"
            >
              {saving && <Loader2 className="size-3.5 animate-spin" />}
              <span>{isEditing ? "Save Changes" : "Create Schedule"}</span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
