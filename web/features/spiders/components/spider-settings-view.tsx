"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import {
  Save,
  Trash2,
  Calendar,
  Loader2,
  ShieldAlert,
  Plus,
  Edit2,
  Play,
  Sliders,
} from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Badge } from "@/components/ui/badge"
import { updateSpiderAction, deleteSpiderAction, toggleSpiderAction } from "../actions/spider-actions"
import {
  toggleScheduleAction,
  deleteScheduleAction,
  runScheduleNowAction,
} from "@/features/schedules/actions/schedule-actions"
import { ScheduleDialog } from "@/features/schedules/components/schedule-dialog"
import { formatDate, cn } from "@/lib/utils"
import type { Spider } from "../types"
import type { CrawlSchedule } from "@/features/schedules/types"
import { ConfirmDialog } from "@/components/shared/confirm-dialog"

interface SpiderSettingsViewProps {
  spider: Spider
  projectId: string
  schedules?: CrawlSchedule[]
}

export function SpiderSettingsView({
  spider,
  projectId,
  schedules: initialSchedules,
}: SpiderSettingsViewProps) {
  const router = useRouter()
  const [loading, setLoading] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [scheduleDialogOpen, setScheduleDialogOpen] = useState(false)
  const [scheduleToEdit, setScheduleToEdit] = useState<CrawlSchedule | null>(null)
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false)
  const [runningScheduleId, setRunningScheduleId] = useState<string | null>(null)

  const [schedules, setSchedules] = useState<CrawlSchedule[]>(() => {
    if (initialSchedules && initialSchedules.length > 0) return initialSchedules
    if (spider.schedule) return [spider.schedule]
    return []
  })

  const [name, setName] = useState(spider.name)
  const [spiderName, setSpiderName] = useState(spider.spiderName)
  const [path, setPath] = useState(spider.path)
  const [enabled, setEnabled] = useState(spider.enabled)
  const [defaultExportFormat, setDefaultExportFormat] = useState(spider.defaultExportFormat || "json")

  const [argsList, setArgsList] = useState<Array<{ id: string; key: string; value: string }>>(() => {
    const initial = spider.spiderArgs || {}
    const entries = Object.entries(initial)
    if (entries.length === 0) return []
    return entries.map(([k, v]) => ({
      id: Math.random().toString(36).slice(2),
      key: k,
      value: typeof v === "object" ? JSON.stringify(v) : String(v ?? ""),
    }))
  })

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    try {
      const spiderArgs: Record<string, any> = {}
      for (const item of argsList) {
        const k = item.key.trim()
        if (k) {
          let val: any = item.value
          try {
            val = JSON.parse(item.value)
          } catch {
            val = item.value
          }
          spiderArgs[k] = val
        }
      }

      const res = await updateSpiderAction(spider.id, projectId, {
        name,
        spiderName,
        path,
        enabled,
        defaultExportFormat,
        spiderArgs,
      })

      if (res.success) {
        toast.success("Spider configuration updated")
        router.refresh()
      } else {
        toast.error(res.error || "Failed to update spider")
      }
    } catch {
      toast.error("Failed to update spider")
    } finally {
      setLoading(false)
    }
  }

  const handleToggleActive = async (checked: boolean) => {
    setEnabled(checked)
    try {
      const res = await toggleSpiderAction(spider.id, projectId, checked)
      if (res.success) {
        toast.success(checked ? "Spider enabled" : "Spider disabled")
        router.refresh()
      } else {
        toast.error(res.error || "Failed to toggle spider")
      }
    } catch {
      toast.error("Failed to toggle spider")
    }
  }

  const handleToggleSchedule = async (schedule: CrawlSchedule) => {
    try {
      const res = await toggleScheduleAction(schedule.id, !schedule.enabled, projectId)
      if (res.success) {
        setSchedules((prev) =>
          prev.map((s) => (s.id === schedule.id ? { ...s, enabled: !s.enabled } : s))
        )
        toast.success(schedule.enabled ? "Schedule paused" : "Schedule enabled")
        router.refresh()
      } else {
        toast.error(res.error || "Failed to toggle schedule")
      }
    } catch (err: any) {
      toast.error(err.message || "Error toggling schedule")
    }
  }

  const handleDeleteSchedule = async (scheduleId: string) => {
    try {
      const res = await deleteScheduleAction(scheduleId, projectId)
      if (res.success) {
        setSchedules((prev) => prev.filter((s) => s.id !== scheduleId))
        toast.success("Schedule deleted")
        router.refresh()
      } else {
        toast.error(res.error || "Failed to delete schedule")
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to delete schedule")
    }
  }

  const handleRunScheduleNow = async (schedule: CrawlSchedule) => {
    setRunningScheduleId(schedule.id)
    try {
      const res = await runScheduleNowAction(schedule.id, projectId)
      if (res.success) {
        toast.success(`Run dispatched for "${schedule.spiderName}"`)
        router.refresh()
      } else {
        toast.error(res.error || "Failed to trigger schedule execution")
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to run schedule")
    } finally {
      setRunningScheduleId(null)
    }
  }

  const handleConfirmDelete = async () => {
    setDeleting(true)
    try {
      const res = await deleteSpiderAction(spider.id, projectId)
      if (res.success) {
        toast.success("Spider removed")
        router.push(`/projects/${projectId}/spiders`)
      } else {
        toast.error(res.error || "Failed to delete spider")
      }
    } catch {
      toast.error("Failed to delete spider")
    } finally {
      setDeleting(false)
      setDeleteConfirmOpen(false)
    }
  }

  return (
    <div className="space-y-6 w-full">
      {/* General Settings Card */}
      <form onSubmit={handleSave} className="p-6 rounded-sm border border-border bg-card space-y-6 shadow-xs">
        <div className="flex items-center justify-between pb-4 border-b border-border">
          <div>
            <h2 className="text-base font-bold text-foreground">Spider Configuration</h2>
            <p className="text-xs text-muted-foreground">
              Define the identity, scraper identifier, and file location for this spider.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <Label htmlFor="spider-enabled-switch" className="text-xs font-semibold cursor-pointer">
              Enabled
            </Label>
            <Switch
              id="spider-enabled-switch"
              checked={enabled}
              onCheckedChange={handleToggleActive}
            />
          </div>
        </div>

        <div className="grid gap-4">
          <div className="space-y-1.5">
            <Label htmlFor="edit-spider-name">Display Name</Label>
            <Input
              id="edit-spider-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={loading}
              required
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="edit-spider-identifier">Scrapy Spider Identifier</Label>
              <Input
                id="edit-spider-identifier"
                value={spiderName}
                onChange={(e) => setSpiderName(e.target.value)}
                disabled={loading}
                className="font-mono"
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="edit-spider-path">Source File Path</Label>
              <Input
                id="edit-spider-path"
                value={path}
                onChange={(e) => setPath(e.target.value)}
                disabled={loading}
                className="font-mono"
                required
              />
            </div>
          </div>

          <div className="space-y-2 pt-2">
            <div>
              <Label className="text-xs font-semibold text-foreground">
                Default Dataset Export Format
              </Label>
              <p className="text-xs text-muted-foreground mt-0.5">
                Automatically exported format when a crawl run for this spider completes.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {[
                { id: "json", label: "JSON", ext: ".json", desc: "Standard formatted JSON array" },
                { id: "csv", label: "CSV", ext: ".csv", desc: "Comma-separated values table" },
                { id: "jsonl", label: "JSON Lines", ext: ".jsonl", desc: "Line-delimited JSON objects" },
              ].map((fmt) => (
                <button
                  key={fmt.id}
                  type="button"
                  onClick={() => setDefaultExportFormat(fmt.id)}
                  disabled={loading}
                  className={cn(
                    "flex flex-col items-start p-3 rounded-md border text-left transition-all cursor-pointer",
                    defaultExportFormat === fmt.id
                      ? "border-primary bg-primary/10 text-foreground ring-1 ring-primary/30"
                      : "border-border bg-card text-muted-foreground hover:text-foreground hover:border-border/80"
                  )}
                >
                  <div className="flex items-center justify-between w-full">
                    <span className="font-semibold text-xs text-foreground uppercase">{fmt.label}</span>
                    <Badge variant="outline" className="text-[10px] font-mono px-1.5 py-0">
                      {fmt.ext}
                    </Badge>
                  </div>
                  <span className="text-[11px] text-muted-foreground mt-1.5">{fmt.desc}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Default Spider Arguments */}
          <div className="space-y-3 pt-4 border-t border-border">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-1.5">
                  <Sliders className="size-3.5 text-primary" />
                  <Label className="text-xs font-semibold text-foreground">
                    Default Spider Arguments
                  </Label>
                </div>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Arguments automatically applied (<code className="font-mono text-primary">-a key=value</code>) on every execution of this spider (manual runs, schedules, and workflow steps).
                </p>
              </div>

              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => {
                  setArgsList((prev) => [
                    ...prev,
                    { id: Math.random().toString(36).slice(2), key: "", value: "" },
                  ])
                }}
                className="h-7 text-xs gap-1 cursor-pointer shrink-0"
              >
                <Plus className="size-3" />
                <span>Add Argument</span>
              </Button>
            </div>

            {argsList.length === 0 ? (
              <div className="p-3.5 rounded-md border border-dashed border-border bg-muted/20 text-center">
                <p className="text-xs text-muted-foreground">
                  No default arguments configured. Click <strong>Add Argument</strong> to set arguments that will automatically apply to every run.
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {argsList.map((arg, idx) => (
                  <div key={arg.id} className="flex items-center gap-2">
                    <div className="flex-1">
                      <Input
                        placeholder="Argument name (e.g. tag, depth_limit)"
                        value={arg.key}
                        onChange={(e) => {
                          const updated = [...argsList]
                          updated[idx].key = e.target.value
                          setArgsList(updated)
                        }}
                        disabled={loading}
                        className="font-mono text-xs h-8 bg-background"
                      />
                    </div>
                    <div className="flex-1">
                      <Input
                        placeholder="Value (e.g. humor, 2)"
                        value={arg.value}
                        onChange={(e) => {
                          const updated = [...argsList]
                          updated[idx].value = e.target.value
                          setArgsList(updated)
                        }}
                        disabled={loading}
                        className="font-mono text-xs h-8 bg-background"
                      />
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => {
                        setArgsList((prev) => prev.filter((_, i) => i !== idx))
                      }}
                      className="size-8 text-muted-foreground hover:text-destructive hover:bg-destructive/10 shrink-0 cursor-pointer"
                      title="Remove argument"
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="flex justify-end pt-4 border-t border-border">
          <Button type="submit" disabled={loading} className="gap-1.5 shadow-xs cursor-pointer">
            {loading ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
            <span>Save Changes</span>
          </Button>
        </div>
      </form>

      {/* Multiple Schedules Configuration Card */}
      <div className="p-6 rounded-sm border border-border bg-card space-y-4 shadow-xs">
        <div className="flex items-center justify-between pb-4 border-b border-border">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Calendar className="size-4 text-primary shrink-0" />
              <h2 className="text-base font-bold text-foreground">
                Crawl Schedules ({schedules.length})
              </h2>
            </div>
            <p className="text-xs text-muted-foreground">
              Configure and automate recurring or single-run executions for this spider.
            </p>
          </div>

          <Button
            size="sm"
            onClick={() => {
              setScheduleToEdit(null)
              setScheduleDialogOpen(true)
            }}
            className="gap-1.5 cursor-pointer text-xs font-semibold"
          >
            <Plus className="size-3.5" />
            <span>Add Schedule</span>
          </Button>
        </div>

        {schedules.length === 0 ? (
          <div className="py-6 text-center text-xs text-muted-foreground space-y-2">
            <p>No automated schedules configured for this spider yet.</p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setScheduleToEdit(null)
                setScheduleDialogOpen(true)
              }}
              className="gap-1.5 cursor-pointer text-xs"
            >
              <Plus className="size-3.5" />
              <span>Create First Schedule</span>
            </Button>
          </div>
        ) : (
          <div className="space-y-2.5">
            {schedules.map((sch) => (
              <div
                key={sch.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-md border border-border bg-muted/20 hover:border-border transition-colors"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-xs text-foreground">
                      {sch.name || `${spider.spiderName} Schedule`}
                    </span>
                    <Badge variant="outline" className="font-mono text-xs bg-card px-1.5 py-0">
                      {sch.cron}
                    </Badge>
                  </div>
                  <div className="text-xs text-muted-foreground flex items-center gap-2 flex-wrap font-mono">
                    <span>TZ: {sch.timezone}</span>
                    <span>·</span>
                    <span>Next: {formatDate(sch.nextRunAt)}</span>
                  </div>
                </div>

                {/* Right side: Status Switch and Actions */}
                <div className="flex items-center gap-3 shrink-0 self-end sm:self-center">
                  <div className="flex items-center gap-1.5">
                    <Badge
                      variant={sch.enabled ? "success" : "muted"}
                      className="text-xs px-1.5 py-0"
                    >
                      {sch.enabled ? "Active" : "Paused"}
                    </Badge>
                    <Switch
                      checked={sch.enabled}
                      onCheckedChange={() => handleToggleSchedule(sch)}
                      className="scale-75 cursor-pointer"
                      aria-label="Toggle schedule status"
                    />
                  </div>

                  <div className="flex items-center gap-1">
                    <Button
                      variant="outline"
                      size="xs"
                      onClick={() => handleRunScheduleNow(sch)}
                      disabled={runningScheduleId === sch.id}
                      className="gap-1 text-xs cursor-pointer h-7"
                      title="Run Now"
                    >
                      {runningScheduleId === sch.id ? (
                        <Loader2 className="size-3 animate-spin" />
                      ) : (
                        <Play className="size-3 fill-current" />
                      )}
                      <span>Run</span>
                    </Button>
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => {
                        setScheduleToEdit(sch)
                        setScheduleDialogOpen(true)
                      }}
                      className="h-7 w-7 p-0 cursor-pointer"
                      title="Edit Schedule"
                    >
                      <Edit2 className="size-3.5 text-muted-foreground hover:text-foreground" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() => handleDeleteSchedule(sch.id)}
                      className="h-7 w-7 p-0 cursor-pointer text-destructive hover:bg-destructive/10"
                      title="Delete Schedule"
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        <ScheduleDialog
          open={scheduleDialogOpen}
          onOpenChange={setScheduleDialogOpen}
          projectId={projectId}
          spiderName={spider.spiderName}
          scheduleToEdit={scheduleToEdit}
          onSuccess={() => router.refresh()}
        />
      </div>

      {/* Danger Zone */}
      <div className="p-6 rounded-sm border border-destructive/30 bg-destructive/5 space-y-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-destructive font-bold text-sm">
            <ShieldAlert className="size-4.5" />
            <span>Danger Zone</span>
          </div>
          <p className="text-xs text-muted-foreground">
            Permanently remove this spider and its associated schedules from the project.
          </p>
        </div>

        <div>
          <Button
            type="button"
            variant="destructive"
            size="sm"
            onClick={() => setDeleteConfirmOpen(true)}
            disabled={deleting}
            className="gap-1.5 cursor-pointer"
          >
            {deleting ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
            <span>Delete Spider</span>
          </Button>
        </div>
      </div>

      {/* Delete Confirmation Dialog */}
      <ConfirmDialog
        open={deleteConfirmOpen}
        onOpenChange={setDeleteConfirmOpen}
        title="Delete Spider"
        description={`Are you sure you want to permanently delete spider "${spider.name}" from this project? All associated crawl schedules will also be removed.`}
        confirmText="Delete Spider"
        variant="destructive"
        loading={deleting}
        onConfirm={handleConfirmDelete}
      />
    </div>
  )
}
