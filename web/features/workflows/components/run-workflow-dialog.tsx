"use client"

import { useState } from "react"
import { Play, Loader2, Zap } from "lucide-react"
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
import { toast } from "sonner"
import { runWorkflowAction } from "../actions/workflow-actions"
import { normalizeWorkflowSteps } from "../lib/workflow-graph"
import type { Workflow, WorkflowInput } from "../types"

interface RunWorkflowDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  workflow: Workflow
  onSuccess?: (runId: string) => void
}

export function RunWorkflowDialog({
  open,
  onOpenChange,
  workflow,
  onSuccess,
}: RunWorkflowDialogProps) {
  const [inputs, setInputs] = useState<Record<string, unknown>>({})
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleInputChange = (inputName: string, value: unknown) => {
    setInputs((prev) => ({ ...prev, [inputName]: value }))
  }

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)

    // Check required fields
    for (const inp of workflow.inputs || []) {
      if (inp.required && (inputs[inp.name] === undefined || inputs[inp.name] === "")) {
        setError(`Input "${inp.label || inp.name}" is required.`)
        return
      }
    }

    setRunning(true)
    try {
      // Coerce types
      const processedInputs: Record<string, unknown> = {}
      for (const inp of workflow.inputs || []) {
        const val = inputs[inp.name]
        if (val !== undefined && val !== "") {
          if (inp.type === "number") {
            processedInputs[inp.name] = Number(val)
          } else if (inp.type === "boolean") {
            processedInputs[inp.name] = Boolean(val)
          } else {
            processedInputs[inp.name] = String(val)
          }
        }
      }

      const res = await runWorkflowAction(workflow.id, processedInputs)
      if (!res.success || !res.data) {
        setError(res.error || "Failed to trigger workflow run")
        toast.error(res.error || "Failed to trigger workflow run")
        setRunning(false)
        return
      }

      toast.success("Workflow run queued successfully")
      onOpenChange(false)
      onSuccess?.(res.data.id)
    } catch (err) {
      const msg = err instanceof Error ? err.message : "An unexpected error occurred"
      setError(msg)
      toast.error(msg)
    } finally {
      setRunning(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md p-5">
        <form onSubmit={handleRun} className="space-y-4">
          <DialogHeader className="space-y-1 pb-1">
            <div className="flex items-center gap-2">
              <Play className="size-4 text-primary shrink-0" />
              <DialogTitle className="text-base font-semibold">Run Workflow</DialogTitle>
            </div>
            <DialogDescription className="text-xs">
              Execute this workflow automation pipeline with execution parameters.
            </DialogDescription>
          </DialogHeader>

          {/* Workflow Summary Pill */}
          <div className="flex items-center justify-between p-2.5 rounded-md border border-border bg-muted/40 text-xs">
            <div className="flex items-center gap-2 truncate">
              <Zap className="size-3.5 text-primary shrink-0" />
              <span className="font-semibold truncate">{workflow.name}</span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <Badge variant="outline" className="text-[10px] px-1.5 py-0 font-mono">
                v{workflow.currentVersion}
              </Badge>
              <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                {normalizeWorkflowSteps(workflow.definition).length} {normalizeWorkflowSteps(workflow.definition).length === 1 ? "step" : "steps"}
              </Badge>
            </div>
          </div>

          {error && (
            <div className="p-3 text-xs rounded-md bg-destructive/10 text-destructive border border-destructive/20 font-medium">
              {error}
            </div>
          )}

          {/* Inputs Section */}
          <div className="space-y-3 pt-1">
            {(!workflow.inputs || workflow.inputs.length === 0) ? (
              <p className="text-xs text-muted-foreground py-2 text-center">
                This workflow does not require any input parameters.
              </p>
            ) : (
              workflow.inputs.map((inp: WorkflowInput) => {
                const isBool = inp.type === "boolean"
                const isNum = inp.type === "number"

                if (isBool) {
                  const checked = Boolean(inputs[inp.name] ?? inp.default ?? false)
                  return (
                    <div
                      key={inp.name}
                      className="flex items-center justify-between p-2.5 border rounded-md"
                    >
                      <div>
                        <Label className="text-xs font-medium block">
                          {inp.label || inp.name}
                          {inp.required && <span className="text-destructive ml-1">*</span>}
                        </Label>
                        <p className="text-[10px] text-muted-foreground font-mono">{inp.name}</p>
                      </div>
                      <Switch
                        checked={checked}
                        onCheckedChange={(val) => handleInputChange(inp.name, val)}
                        disabled={running}
                      />
                    </div>
                  )
                }

                return (
                  <div key={inp.name} className="space-y-1.5">
                    <Label className="text-xs font-medium block">
                      {inp.label || inp.name}
                      {inp.required && <span className="text-destructive ml-1">*</span>}
                    </Label>
                    <Input
                      type={isNum ? "number" : "text"}
                      placeholder={inp.default !== undefined ? String(inp.default) : `Enter ${inp.name}...`}
                      value={String(inputs[inp.name] ?? "")}
                      onChange={(e) => handleInputChange(inp.name, e.target.value)}
                      disabled={running}
                      className="h-9 text-xs"
                      required={inp.required}
                    />
                  </div>
                )
              })
            )}
          </div>

          <DialogFooter className="gap-2 sm:gap-0 pt-3 border-t mt-4">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenChange(false)}
              disabled={running}
              className="cursor-pointer text-xs"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={running}
              className="gap-1.5 cursor-pointer text-xs"
            >
              {running ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Play className="size-3.5" />
              )}
              <span>Run Pipeline</span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
