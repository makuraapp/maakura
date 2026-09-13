"use client"

import { useState, useEffect } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import {
  Zap,
  MoreHorizontal,
  Pencil,
  Trash2,
  Play,
  CheckCircle2,
  Pause,
  FolderGit2,
  ArrowRight,
  Box,
} from "lucide-react"
import { Card, CardContent } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { toast } from "sonner"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { usePermissions, Permissions } from "@/lib/hooks/use-permissions"
import { formatRelativeTime } from "@/lib/utils"
import { normalizeWorkflowSteps } from "../lib/workflow-graph"
import { updateWorkflowAction } from "../actions/workflow-actions"
import type { Workflow } from "../types"

interface WorkflowCardProps {
  workflow: Workflow
  onRun?: (workflow: Workflow) => void
  onDelete?: (workflow: Workflow) => void
}

export function WorkflowCard({ workflow, onRun, onDelete }: WorkflowCardProps) {
  const router = useRouter()
  const { can } = usePermissions()

  const [enabled, setEnabled] = useState(workflow.enabled)
  const [toggling, setToggling] = useState(false)

  useEffect(() => {
    setEnabled(workflow.enabled)
  }, [workflow.enabled])

  const handleToggle = async (nextVal: boolean) => {
    if (toggling) return
    setEnabled(nextVal)
    setToggling(true)
    try {
      const res = await updateWorkflowAction(workflow.id, { enabled: nextVal })
      if (res.success) {
        toast.success(nextVal ? `Workflow "${workflow.name}" enabled` : `Workflow "${workflow.name}" paused`)
      } else {
        setEnabled(!nextVal)
        toast.error(res.error || "Failed to update workflow status")
      }
    } catch {
      setEnabled(!nextVal)
      toast.error("Failed to update workflow status")
    } finally {
      setToggling(false)
    }
  }

  const steps = normalizeWorkflowSteps(workflow.definition)

  return (
    <Card className="rounded-md border border-border bg-card shadow-xs hover:border-primary/40 transition-all flex flex-col justify-between group">
      <CardContent className="p-5 flex-1 flex flex-col justify-between space-y-4">
        <div>
          {/* Top Row: Status, Title, Project, Dropdown */}
          <div className="flex items-start justify-between gap-2">
            <div className="space-y-1.5 flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <Link
                  href={`/workflows/${workflow.id}`}
                  className="font-semibold text-sm text-foreground hover:text-primary group-hover:text-primary transition-colors truncate block"
                >
                  {workflow.name}
                </Link>

                <Badge
                  variant={enabled ? "success" : "secondary"}
                  className="text-[10px] h-4 px-1.5 font-medium gap-1 shrink-0"
                >
                  {enabled ? (
                    <>
                      <CheckCircle2 className="size-2.5" />
                      <span>Active</span>
                    </>
                  ) : (
                    <>
                      <Pause className="size-2.5" />
                      <span>Inactive</span>
                    </>
                  )}
                </Badge>
              </div>

              {/* Project Badge */}
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <FolderGit2 className="size-3 text-muted-foreground/80 shrink-0" />
                <span className="truncate max-w-[180px]">
                  {workflow.projectName || "Project"}
                </span>
                <span className="text-muted-foreground/40">&middot;</span>
                <span className="font-mono text-[11px]">v{workflow.currentVersion}</span>
              </div>
            </div>

            {/* Actions Menu */}
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="ghost"
                    size="sm"
                    className="size-7 p-0 opacity-60 group-hover:opacity-100 hover:bg-muted cursor-pointer shrink-0"
                  >
                    <MoreHorizontal className="size-4" />
                  </Button>
                }
              />
              <DropdownMenuContent align="end" className="w-40">
                <DropdownMenuItem
                  onClick={() => router.push(`/workflows/${workflow.id}`)}
                  className="text-xs cursor-pointer"
                >
                  <Pencil className="size-3.5 mr-2 text-muted-foreground" />
                  <span>Edit Pipeline</span>
                </DropdownMenuItem>
                {can(Permissions.WORKFLOW_RUN) && (
                  <DropdownMenuItem
                    onClick={() => onRun?.(workflow)}
                    className="text-xs cursor-pointer"
                  >
                    <Play className="size-3.5 mr-2 text-primary" />
                    <span>Run Pipeline</span>
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem
                  onClick={() => router.push(`/workflows/${workflow.id}?tab=runs`)}
                  className="text-xs cursor-pointer"
                >
                  <Zap className="size-3.5 mr-2 text-muted-foreground" />
                  <span>Execution History</span>
                </DropdownMenuItem>
                {can(Permissions.WORKFLOW_DELETE) && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onClick={() => onDelete?.(workflow)}
                      className="text-xs text-destructive focus:text-destructive cursor-pointer"
                    >
                      <Trash2 className="size-3.5 mr-2" />
                      <span>Delete</span>
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          {/* Description */}
          {workflow.description ? (
            <p className="text-xs text-muted-foreground line-clamp-2 mt-2 leading-relaxed">
              {workflow.description}
            </p>
          ) : (
            <p className="text-xs text-muted-foreground/60 italic mt-2">
              No description provided
            </p>
          )}

          {/* Spider Chain Steps */}
          <div className="pt-3">
            {steps.length === 0 ? (
              <div className="text-[11px] text-muted-foreground/70 bg-muted/30 border border-dashed rounded-md py-1.5 px-2.5 text-center">
                Empty chain (no spider steps added yet)
              </div>
            ) : (
              <div className="flex items-center gap-1.5 flex-wrap">
                {steps.slice(0, 3).map((step, idx) => (
                  <div key={step.id || idx} className="flex items-center gap-1.5">
                    <Badge
                      variant="outline"
                      className="text-[10px] h-5 px-1.5 gap-1 border font-normal border-border bg-muted/40 text-foreground"
                    >
                      <Box className="size-2.5 text-primary shrink-0" />
                      <span className="truncate max-w-[110px]">
                        {step.spiderName || step.name || `Step ${idx + 1}`}
                      </span>
                    </Badge>
                    {idx < Math.min(steps.length, 3) - 1 && (
                      <ArrowRight className="size-2.5 text-muted-foreground/60 shrink-0" />
                    )}
                  </div>
                ))}
                {steps.length > 3 && (
                  <span className="text-[10px] text-muted-foreground">
                    +{steps.length - 3} more
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Footer: Step count, Last Updated, Quick Button */}
        <div className="pt-3 border-t border-border flex items-center justify-between text-xs text-muted-foreground">
          <div className="flex items-center gap-2">
            <span className="flex items-center gap-1 font-mono text-[11px]">
              <Box className="size-3 text-primary" />
              {steps.length} spider step{steps.length !== 1 ? "s" : ""}
            </span>
            <span className="text-muted-foreground/40">&middot;</span>
            <span className="text-[11px]">{formatRelativeTime(workflow.updatedAt)}</span>
          </div>

          <Link
            href={`/workflows/${workflow.id}`}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline cursor-pointer"
          >
            <span>Open Builder</span>
            <ArrowRight className="size-3" />
          </Link>
        </div>
      </CardContent>
    </Card>
  )
}
