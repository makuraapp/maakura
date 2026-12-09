"use client"

import { useState, useEffect } from "react"
import {
  Clock,
  Plus,
  Edit2,
  Trash2,
  RefreshCw,
  Loader2,
  Power,
  PowerOff,
  Sliders,
  Calendar,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Switch } from "@/components/ui/switch"
import { tableShell } from "@/lib/ui-classes"
import { toast } from "sonner"
import { ZytePeriodicJobDialog } from "./zyte-periodic-job-dialog"
import { ConfirmDialog } from "@/components/shared/confirm-dialog"
import type { ZytePeriodicJob } from "@/lib/zyte/client"

interface ZyteSchedulesViewProps {
  projectId: string
  zyteProjectId: string
  crawlers?: Array<{ spiderName: string; name: string }>
}

export function ZyteSchedulesView({
  projectId,
  zyteProjectId,
  crawlers = [],
}: ZyteSchedulesViewProps) {
  const [schedules, setSchedules] = useState<ZytePeriodicJob[]>([])
  const [loading, setLoading] = useState(true)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [jobToEdit, setJobToEdit] = useState<ZytePeriodicJob | null>(null)
  const [jobToDelete, setJobToDelete] = useState<ZytePeriodicJob | null>(null)
  const [deleting, setDeleting] = useState(false)

  const fetchSchedules = async () => {
    setLoading(true)
    try {
      const res = await fetch(`/api/projects/${projectId}/periodic-jobs`)
      const data = await res.json()
      if (data.success && Array.isArray(data.schedules)) {
        setSchedules(data.schedules)
      } else {
        setSchedules([])
      }
    } catch {
      setSchedules([])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchSchedules()
  }, [projectId])

  const handleToggleDisabled = async (job: ZytePeriodicJob) => {
    try {
      const res = await fetch(`/api/projects/${projectId}/periodic-jobs/${job.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...job,
          disabled: !job.disabled,
        }),
      })
      const data = await res.json()
      if (res.ok && data.success) {
        toast.success(job.disabled ? "Periodic job enabled!" : "Periodic job paused.")
        fetchSchedules()
      } else {
        toast.error(data.error || "Failed to update schedule status")
      }
    } catch (err: any) {
      toast.error(err.message || "Error updating schedule status")
    }
  }

  const handleDelete = async () => {
    if (!jobToDelete) return
    setDeleting(true)
    try {
      const res = await fetch(
        `/api/projects/${projectId}/periodic-jobs/${jobToDelete.id}`,
        { method: "DELETE" }
      )
      const data = await res.json()
      if (res.ok && data.success) {
        toast.success("Zyte periodic schedule deleted.")
        setJobToDelete(null)
        fetchSchedules()
      } else {
        toast.error(data.error || "Failed to delete periodic schedule")
      }
    } catch (err: any) {
      toast.error(err.message || "Error deleting periodic schedule")
    } finally {
      setDeleting(false)
    }
  }

  const formatScheduleText = (job: ZytePeriodicJob) => {
    const min = job.minutes_shift || "0"
    const hr = job.hour || "*"
    if (hr === "*") {
      return `Every hour at minute :${min.padStart(2, "0")}`
    }
    return `Daily at ${hr.padStart(2, "0")}:${min.padStart(2, "0")} UTC`
  }

  return (
    <div className="space-y-4 w-full">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-foreground tracking-tight flex items-center gap-2">
            <Clock className="size-4 text-primary" />
            <span>Zyte Periodic Schedules ({schedules.length})</span>
          </h3>
          <p className="text-sm text-muted-foreground">
            Automated recurring spider execution managed on Zyte Cloud.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={fetchSchedules}
            disabled={loading}
            className="gap-1.5 cursor-pointer"
          >
            {loading ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
            <span>Refresh</span>
          </Button>
          <Button
            size="sm"
            onClick={() => {
              setJobToEdit(null)
              setDialogOpen(true)
            }}
            className="gap-1.5 cursor-pointer font-semibold"
          >
            <Plus className="size-3.5" />
            <span>Add Periodic Schedule</span>
          </Button>
        </div>
      </div>

      <div className={`${tableShell} w-full`}>
        <div className="overflow-x-auto w-full">
          <table className="w-full text-sm text-left">
            <thead className="bg-muted/40 text-muted-foreground font-semibold border-b border-border">
              <tr>
                <th className="px-4 py-3">Schedule ID</th>
                <th className="px-4 py-3">Spider Name</th>
                <th className="px-4 py-3">Timing / Frequency</th>
                <th className="px-4 py-3">Priority</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Description</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-muted-foreground text-xs">
                    <Loader2 className="size-4 animate-spin inline mr-2 text-primary" />
                    Loading Zyte periodic jobs...
                  </td>
                </tr>
              ) : schedules.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-muted-foreground text-xs">
                    No periodic schedules configured for this Zyte project yet.
                  </td>
                </tr>
              ) : (
                schedules.map((job) => (
                  <tr key={job.id} className="hover:bg-muted/30 transition-colors">
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-foreground">
                      #{job.id}
                    </td>
                    <td className="px-4 py-3 font-medium text-foreground">
                      {job.spiders?.[0]?.name || "—"}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-col">
                        <span className="text-xs font-medium text-foreground">
                          {formatScheduleText(job)}
                        </span>
                        <span className="font-mono text-xs text-muted-foreground">
                          h:{job.hour} m:{job.minutes_shift} d:{job.day}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground font-mono">
                      p:{job.spiders?.[0]?.priority ?? 2}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <Switch
                          checked={!job.disabled}
                          onCheckedChange={() => handleToggleDisabled(job)}
                        />
                        <span className="text-xs text-muted-foreground">
                          {!job.disabled ? "Active" : "Paused"}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">
                      {job.description || "—"}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setJobToEdit(job)
                            setDialogOpen(true)
                          }}
                          className="h-7 w-7 p-0 cursor-pointer"
                          title="Edit Schedule"
                        >
                          <Edit2 className="size-3.5 text-muted-foreground hover:text-foreground" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setJobToDelete(job)}
                          className="h-7 w-7 p-0 cursor-pointer text-destructive hover:text-destructive"
                          title="Delete Schedule"
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ZytePeriodicJobDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        projectId={projectId}
        crawlers={crawlers}
        jobToEdit={jobToEdit}
        onSuccess={fetchSchedules}
      />

      <ConfirmDialog
        open={Boolean(jobToDelete)}
        onOpenChange={(open) => !open && setJobToDelete(null)}
        title="Delete Zyte Periodic Schedule"
        description={`Are you sure you want to delete periodic schedule #${jobToDelete?.id} for spider "${jobToDelete?.spiders?.[0]?.name}"? Automated recurring execution on Zyte Cloud will stop.`}
        confirmText="Delete Schedule"
        variant="destructive"
        loading={deleting}
        onConfirm={handleDelete}
      />
    </div>
  )
}
