"use client"

import { useState } from "react"
import { AlertTriangle, Loader2 } from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { toast } from "sonner"
import { deleteWorkflowAction } from "../actions/workflow-actions"
import type { Workflow } from "../types"

interface DeleteWorkflowDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  workflow: Workflow | null
  onSuccess?: () => void
}

export function DeleteWorkflowDialog({
  open,
  onOpenChange,
  workflow,
  onSuccess,
}: DeleteWorkflowDialogProps) {
  const [loading, setLoading] = useState(false)

  if (!workflow) return null

  const handleDelete = async () => {
    setLoading(true)
    try {
      const res = await deleteWorkflowAction(workflow.id)
      if (!res.success) {
        toast.error(res.error || "Failed to delete workflow")
        setLoading(false)
        return
      }

      toast.success(`Workflow "${workflow.name}" deleted`)
      onOpenChange(false)
      onSuccess?.()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete workflow")
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md p-5">
        <DialogHeader className="space-y-2">
          <div className="flex items-center gap-2 text-destructive">
            <AlertTriangle className="size-4 shrink-0" />
            <DialogTitle className="text-base font-semibold">Delete Workflow</DialogTitle>
          </div>
          <DialogDescription className="text-xs leading-relaxed">
            Are you sure you want to permanently delete{" "}
            <span className="font-semibold text-foreground">"{workflow.name}"</span>?
            This will delete all node definitions, configurations, and past execution history. This action cannot be undone.
          </DialogDescription>
        </DialogHeader>

        <DialogFooter className="gap-2 sm:gap-0 pt-3 border-t mt-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onOpenChange(false)}
            disabled={loading}
            className="cursor-pointer text-xs"
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            size="sm"
            onClick={handleDelete}
            disabled={loading}
            className="gap-1.5 cursor-pointer text-xs"
          >
            {loading && <Loader2 className="size-3.5 animate-spin" />}
            <span>Delete Workflow</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
