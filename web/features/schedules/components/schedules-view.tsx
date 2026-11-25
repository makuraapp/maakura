"use client"

import { useState } from "react"
import {
  Clock,
  Plus,
  Play,
  Edit2,
  Trash2,
  Calendar,
  Loader2,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Switch } from "@/components/ui/switch"
import { tableShell } from "@/lib/ui-classes"
import { EmptyState } from "@/components/shared/empty-state"
import { toast } from "sonner"
import { ScheduleDialog } from "./schedule-dialog"
import { ConfirmDialog } from "@/components/shared/confirm-dialog"
import {
  toggleScheduleAction,
  deleteScheduleAction,
  runScheduleNowAction,
} from "../actions/schedule-actions"
import type { CrawlSchedule } from "../types"

interface SchedulesViewProps {
  projectId: string
  schedules: CrawlSchedule[]
  crawlers?: Array<{ spiderName: string; name: string }>
  spiderName?: string
}

export function SchedulesView({
  projectId,
  schedules: initialSchedules,
  crawlers = [],
  spiderName,
}: SchedulesViewProps) {
  const [schedules, setSchedules] = useState<CrawlSchedule[]>(() => {
    if (spiderName) {
      return initialSchedules.filter((s) => s.spiderName === spiderName)
    }
    return initialSchedules
  })
  const [dialogOpen, setDialogOpen] = useState(false)
  const [scheduleToEdit, setScheduleToEdit] = useState<CrawlSchedule | null>(null)
  const [scheduleToDelete, setScheduleToDelete] = useState<CrawlSchedule | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [runningId, setRunningId] = useState<string | null>(null)

  const handleToggle = async (schedule: CrawlSchedule) => {
    try {
      const res = await toggleScheduleAction(schedule.id, !schedule.enabled, projectId)
      if (res.success) {
        setSchedules((prev) =>
          prev.map((s) =>
            s.id === schedule.id ? { ...s, enabled: !s.enabled } : s
          )
        )
        toast.success(schedule.enabled ? "Schedule paused" : "Schedule enabled")
      } else {
        toast.error(res.error || "Failed to toggle schedule")
      }
    } catch (err: any) {
      toast.error(err.message || "Error toggling schedule")
    }
  }

  const handleDelete = async () => {
    if (!scheduleToDelete) return
    setDeleting(true)
    try {
      const res = await deleteScheduleAction(scheduleToDelete.id, projectId)
      if (res.success) {
        setSchedules((prev) => prev.filter((s) => s.id !== scheduleToDelete.id))
        toast.success("Schedule deleted")
        setScheduleToDelete(null)
      } else {
        toast.error(res.error || "Failed to delete schedule")
      }
    } catch (err: any) {
      toast.error(err.message || "Error deleting schedule")
    } finally {
      setDeleting(false)
    }
  }

  const handleRunNow = async (schedule: CrawlSchedule) => {
    setRunningId(schedule.id)
    try {
      const res = await runScheduleNowAction(schedule.id, projectId)
      if (res.success) {
        toast.success(`Crawl run queued for "${schedule.spiderName}"!`)
      } else {
        toast.error(res.error || "Failed to execute schedule now")
      }
    } catch (err: any) {
      toast.error(err.message || "Error launching run")
    } finally {
      setRunningId(null)
    }
  }

  return (
    <div className="space-y-4 w-full">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
            <Clock className="size-4 text-primary" />
            <span>Schedules ({schedules.length})</span>
          </h3>
          <p className="text-xs text-muted-foreground">
            Automated recurring crawler executions and periodic cron jobs.
          </p>
        </div>

        <Button
          size="sm"
          onClick={() => {
            setScheduleToEdit(null)
            setDialogOpen(true)
          }}
          className="gap-1.5 cursor-pointer text-xs font-semibold"
        >
          <Plus className="size-3.5" />
          <span>New Schedule</span>
        </Button>
      </div>

      <div className={tableShell}>
        {schedules.length === 0 ? (
          <EmptyState
            icon={Calendar}
            title="No schedules configured"
            description="Create automated crawl schedules for your spiders with cron expressions."
            action={
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setScheduleToEdit(null)
                  setDialogOpen(true)
                }}
                className="gap-1.5 text-xs font-semibold cursor-pointer"
              >
                <Plus className="size-3.5" />
                <span>Create First Schedule</span>
              </Button>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm border-collapse">
              <thead>
                <tr className="border-b border-border bg-muted/40 font-semibold text-muted-foreground">
                  {!spiderName && <th className="py-2.5 px-3">Spider</th>}
                  <th className="py-2.5 px-3">Name / Description</th>
                  <th className="py-2.5 px-3">Cron Expression</th>
                  <th className="py-2.5 px-3">Timezone</th>
                  <th className="py-2.5 px-3">Next Scheduled Run</th>
                  <th className="py-2.5 px-3 text-right">Status</th>
                  <th className="py-2.5 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {schedules.map((s) => (
                  <tr key={s.id} className="hover:bg-muted/20 transition-colors">
                    {!spiderName && (
                      <td className="py-3 px-3 font-mono font-medium text-foreground">
                        {s.spiderName}
                      </td>
                    )}
                    <td className="py-3 px-3 text-muted-foreground font-medium">
                      {s.name || "—"}
                    </td>
                    <td className="py-3 px-3">
                      <Badge variant="outline" className="font-mono text-xs bg-muted/40">
                        {s.cron}
                      </Badge>
                    </td>
                    <td className="py-3 px-3 font-mono text-muted-foreground text-sm">
                      {s.timezone}
                    </td>
                    <td className="py-3 px-3 font-mono text-muted-foreground text-sm">
                      {new Date(s.nextRunAt).toLocaleString()}
                    </td>
                    <td className="py-3 px-3 text-right">
                      <div className="flex items-center justify-end gap-2">
                        <Badge
                          variant={s.enabled ? "success" : "muted"}
                          className="text-xs"
                        >
                          {s.enabled ? "Active" : "Paused"}
                        </Badge>
                        <Switch
                          checked={s.enabled}
                          onCheckedChange={() => handleToggle(s)}
                          className="scale-75 cursor-pointer"
                          aria-label="Toggle schedule status"
                        />
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <Button
                          variant="outline"
                          size="xs"
                          onClick={() => handleRunNow(s)}
                          disabled={runningId === s.id}
                          className="gap-1 cursor-pointer text-xs"
                          title="Trigger Run Now"
                        >
                          {runningId === s.id ? (
                            <Loader2 className="size-3 animate-spin" />
                          ) : (
                            <Play className="size-3 fill-current" />
                          )}
                          <span>Run Now</span>
                        </Button>
                        <Button
                          variant="ghost"
                          size="xs"
                          onClick={() => {
                            setScheduleToEdit(s)
                            setDialogOpen(true)
                          }}
                          className="h-7 w-7 p-0 cursor-pointer"
                          title="Edit Schedule"
                        >
                          <Edit2 className="size-3.5 text-muted-foreground hover:text-foreground" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="xs"
                          onClick={() => setScheduleToDelete(s)}
                          className="h-7 w-7 p-0 cursor-pointer text-destructive hover:bg-destructive/10"
                          title="Delete Schedule"
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ScheduleDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        projectId={projectId}
        spiderName={spiderName}
        crawlers={crawlers}
        scheduleToEdit={scheduleToEdit}
        onSuccess={() => {
          setDialogOpen(false)
        }}
      />

      <ConfirmDialog
        open={Boolean(scheduleToDelete)}
        onOpenChange={(open) => !open && setScheduleToDelete(null)}
        title="Delete Schedule"
        description={`Are you sure you want to delete the schedule for "${scheduleToDelete?.spiderName}"? This action cannot be undone.`}
        confirmText={deleting ? "Deleting..." : "Delete Schedule"}
        variant="destructive"
        loading={deleting}
        onConfirm={handleDelete}
      />
    </div>
  )
}
