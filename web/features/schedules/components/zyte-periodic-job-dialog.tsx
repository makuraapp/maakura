"use client"

import { useState, useEffect } from "react"
import {
  Calendar,
  Clock,
  Loader2,
  Sparkles,
  Sliders,
  CheckCircle2,
  AlertCircle,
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
import { toast } from "sonner"
import type { ZytePeriodicJob } from "@/lib/zyte/client"

interface ZytePeriodicJobDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  projectId: string
  crawlers?: Array<{ spiderName: string; name: string }>
  spiderName?: string
  jobToEdit?: ZytePeriodicJob | null
  onSuccess?: () => void
}

export function ZytePeriodicJobDialog({
  open,
  onOpenChange,
  projectId,
  crawlers = [],
  spiderName: initialSpiderName,
  jobToEdit,
  onSuccess,
}: ZytePeriodicJobDialogProps) {
  const isEditing = Boolean(jobToEdit)

  const [spider, setSpider] = useState(
    jobToEdit?.spiders?.[0]?.name || initialSpiderName || crawlers[0]?.spiderName || ""
  )
  const [description, setDescription] = useState(jobToEdit?.description || "")
  const [hour, setHour] = useState(jobToEdit?.hour || "*")
  const [minute, setMinute] = useState(jobToEdit?.minutes_shift || "0")
  const [day, setDay] = useState(jobToEdit?.day || "*")
  const [dayOfMonth, setDayOfMonth] = useState(jobToEdit?.dayofmonth || "*")
  const [month, setMonth] = useState(jobToEdit?.month || "*")
  const [priority, setPriority] = useState<number>(jobToEdit?.spiders?.[0]?.priority ?? 2)
  const [spiderArgsText, setSpiderArgsText] = useState(
    jobToEdit?.spiders?.[0]?.spider_args
      ? JSON.stringify(jobToEdit.spiders[0].spider_args, null, 2)
      : ""
  )
  const [disabled, setDisabled] = useState(jobToEdit?.disabled ?? false)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (jobToEdit) {
      setSpider(jobToEdit.spiders?.[0]?.name || "")
      setDescription(jobToEdit.description || "")
      setHour(jobToEdit.hour || "*")
      setMinute(jobToEdit.minutes_shift || "0")
      setDay(jobToEdit.day || "*")
      setDayOfMonth(jobToEdit.dayofmonth || "*")
      setMonth(jobToEdit.month || "*")
      setPriority(jobToEdit.spiders?.[0]?.priority ?? 2)
      setSpiderArgsText(
        jobToEdit.spiders?.[0]?.spider_args
          ? JSON.stringify(jobToEdit.spiders[0].spider_args, null, 2)
          : ""
      )
      setDisabled(jobToEdit.disabled ?? false)
    } else if (open) {
      setSpider(initialSpiderName || crawlers[0]?.spiderName || "")
      setDescription("")
      setHour("*")
      setMinute("0")
      setDay("*")
      setDayOfMonth("*")
      setMonth("*")
      setPriority(2)
      setSpiderArgsText("")
      setDisabled(false)
    }
  }, [jobToEdit, open, initialSpiderName, crawlers])

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!spider.trim()) {
      toast.error("Please select a spider name")
      return
    }

    let parsedArgs: Record<string, any> = {}
    if (spiderArgsText.trim()) {
      try {
        parsedArgs = JSON.parse(spiderArgsText)
      } catch {
        toast.error("Spider arguments must be valid JSON")
        return
      }
    }

    setSaving(true)
    try {
      const payload = {
        id: jobToEdit?.id || null,
        month: month.trim() || "*",
        day: day.trim() || "*",
        dayofmonth: dayOfMonth.trim() || "*",
        hour: hour.trim() || "*",
        minutes_shift: minute.trim() || "0",
        disabled,
        type: "spider",
        description: description.trim(),
        addtags: [],
        spiders: [
          {
            name: spider.trim(),
            priority,
            spider_args: parsedArgs,
            script_args: "",
            jobq_id: 2,
          },
        ],
      }

      const isEdit = Boolean(jobToEdit?.id)
      const url = isEdit
        ? `/api/projects/${projectId}/periodic-jobs/${jobToEdit!.id}`
        : `/api/projects/${projectId}/periodic-jobs`
      const method = isEdit ? "PUT" : "POST"

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      })

      const data = await res.json()
      if (res.ok && data.success) {
        toast.success(isEditing ? "Zyte periodic job updated!" : "Zyte periodic job created!")
        onOpenChange(false)
        if (onSuccess) onSuccess()
      } else {
        toast.error(data.error || "Failed to save Zyte periodic job")
      }
    } catch (err: any) {
      toast.error(err.message || "Error saving Zyte periodic job")
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[540px] max-h-[90vh] overflow-y-auto">
        <form onSubmit={handleSave} className="space-y-4">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Clock className="size-4 text-primary" />
              <span>{isEditing ? "Edit Zyte Periodic Schedule" : "Schedule Periodic Zyte Run"}</span>
            </DialogTitle>
            <DialogDescription className="text-xs">
              Manage recurring automated spider execution directly on Zyte Scrapy Cloud.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3.5">
            {/* Spider Selector */}
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Target Spider</Label>
              {crawlers.length > 0 ? (
                <Select value={spider} onValueChange={(val: any) => val && setSpider(val)}>
                  <SelectTrigger className="w-full h-9 font-mono text-xs">
                    <SelectValue placeholder="Select target spider" />
                  </SelectTrigger>
                  <SelectContent>
                    {crawlers.map((c) => (
                      <SelectItem key={c.spiderName} value={c.spiderName} className="font-mono text-xs">
                        {c.name} ({c.spiderName})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <Input
                  value={spider}
                  onChange={(e) => setSpider(e.target.value)}
                  placeholder="e.g. facebook_latest"
                  className="font-mono text-xs"
                />
              )}
            </div>

            {/* Timing Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 p-3 rounded-lg border border-border bg-muted/20">
              <div className="space-y-1">
                <Label className="text-xs font-medium text-muted-foreground">Hour (0-23 or *)</Label>
                <Input
                  value={hour}
                  onChange={(e) => setHour(e.target.value)}
                  placeholder="*"
                  className="font-mono text-xs text-center h-8"
                />
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-medium text-muted-foreground">Minute (0-59)</Label>
                <Input
                  value={minute}
                  onChange={(e) => setMinute(e.target.value)}
                  placeholder="0"
                  className="font-mono text-xs text-center h-8"
                />
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-medium text-muted-foreground">Day of Month</Label>
                <Input
                  value={dayOfMonth}
                  onChange={(e) => setDayOfMonth(e.target.value)}
                  placeholder="*"
                  className="font-mono text-xs text-center h-8"
                />
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-medium text-muted-foreground">Day of Week</Label>
                <Input
                  value={day}
                  onChange={(e) => setDay(e.target.value)}
                  placeholder="*"
                  className="font-mono text-xs text-center h-8"
                />
              </div>
            </div>

            {/* Priority & Description */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5 min-w-0">
                <Label className="text-xs font-semibold">Job Priority (1-4)</Label>
                <Select
                  value={String(priority)}
                  onValueChange={(val: any) => val && setPriority(parseInt(val, 10))}
                >
                  <SelectTrigger className="w-full h-9 text-xs">
                    <SelectValue placeholder="Select priority" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="1" className="text-xs">1 (Lowest)</SelectItem>
                    <SelectItem value="2" className="text-xs">2 (Normal / Default)</SelectItem>
                    <SelectItem value="3" className="text-xs">3 (High)</SelectItem>
                    <SelectItem value="4" className="text-xs">4 (Highest)</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5 min-w-0">
                <Label className="text-xs font-semibold">Description (Optional)</Label>
                <Input
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="e.g. Daily Facebook scraping at midnight"
                  className="text-xs"
                />
              </div>
            </div>

            {/* Spider Arguments JSON */}
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Spider Arguments (JSON format)</Label>
              <textarea
                value={spiderArgsText}
                onChange={(e) => setSpiderArgsText(e.target.value)}
                placeholder={'{\n  "tag": "news",\n  "max_pages": 10\n}'}
                rows={3}
                className="w-full p-2.5 font-mono text-xs rounded-md border border-border bg-card text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
              />
            </div>

            {/* Active / Disabled Switch */}
            <div className="flex items-center justify-between p-3 rounded-md border border-border bg-card">
              <div>
                <p className="text-xs font-semibold">Enabled Status</p>
                <p className="text-xs text-muted-foreground">
                  When enabled, Zyte Scrapy Cloud will automatically trigger jobs at the scheduled interval.
                </p>
              </div>
              <Switch
                checked={!disabled}
                onCheckedChange={(checked) => setDisabled(!checked)}
              />
            </div>
          </div>

          <DialogFooter>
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
            <Button type="submit" size="sm" disabled={saving} className="gap-1.5 font-medium cursor-pointer">
              {saving && <Loader2 className="size-3.5 animate-spin" />}
              <span>{isEditing ? "Update Periodic Job" : "Create Periodic Job"}</span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
