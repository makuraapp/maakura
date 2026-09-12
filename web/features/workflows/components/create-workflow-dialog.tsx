"use client"

import { useState, useEffect } from "react"
import { useRouter } from "next/navigation"
import { Zap, Plus, Loader2, Sparkles, FolderGit2 } from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Badge } from "@/components/ui/badge"
import { toast } from "sonner"
import { createWorkflowAction } from "../actions/workflow-actions"
import { WORKFLOW_TEMPLATES } from "../lib/workflow-graph"

interface CreateWorkflowDialogProps {
  open?: boolean
  onOpenChange?: (open: boolean) => void
  trigger?: React.ReactNode
  defaultProjectId?: string
  projects?: Array<{ id: string; name: string }>
  onSuccess?: (workflowId: string) => void
}

export function CreateWorkflowDialog({
  open: controlledOpen,
  onOpenChange: setControlledOpen,
  trigger,
  defaultProjectId,
  projects: propProjects,
  onSuccess,
}: CreateWorkflowDialogProps) {
  const router = useRouter()
  const [internalOpen, setInternalOpen] = useState(false)
  const isControlled = controlledOpen !== undefined
  const open = isControlled ? controlledOpen : internalOpen
  const setOpen = (newOpen: boolean) => {
    if (isControlled) {
      setControlledOpen?.(newOpen)
    } else {
      setInternalOpen(newOpen)
    }
  }

  const [projects, setProjects] = useState<Array<{ id: string; name: string }>>(propProjects || [])
  const [loadingProjects, setLoadingProjects] = useState(false)
  const [projectId, setProjectId] = useState(defaultProjectId || "")
  const [name, setName] = useState("")
  const [description, setDescription] = useState("")
  const [selectedTemplateId, setSelectedTemplateId] = useState("blank")
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Fetch projects if not supplied
  useEffect(() => {
    if (propProjects && propProjects.length > 0) {
      setProjects(propProjects)
      if (!projectId && propProjects.length > 0) {
        setProjectId(defaultProjectId || propProjects[0].id)
      }
      return
    }

    if (open) {
      setLoadingProjects(true)
      fetch("/api/projects")
        .then((res) => res.json())
        .then((data) => {
          const list = data.data || []
          setProjects(list)
          if (!projectId && list.length > 0) {
            setProjectId(defaultProjectId || list[0].id)
          }
        })
        .catch(() => {})
        .finally(() => setLoadingProjects(false))
    }
  }, [open, propProjects, defaultProjectId, projectId])

  const resetForm = () => {
    setName("")
    setDescription("")
    setSelectedTemplateId("blank")
    setError(null)
    if (defaultProjectId) setProjectId(defaultProjectId)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)

    if (!projectId) {
      setError("Please select a crawler project for this workflow.")
      return
    }

    if (!name.trim()) {
      setError("Please enter a workflow name.")
      return
    }

    setLoading(true)

    const template = WORKFLOW_TEMPLATES.find((t) => t.id === selectedTemplateId)
    const definition = template ? JSON.parse(JSON.stringify(template.definition)) : { steps: [] }

    // Set selected projectId on steps in the chosen template
    if (Array.isArray(definition.steps)) {
      for (const step of definition.steps) {
        if (!step.projectId) {
          step.projectId = projectId
        }
      }
    }

    try {
      const res = await createWorkflowAction({
        projectId,
        name: name.trim(),
        description: description.trim() || undefined,
        definition,
      })

      if (!res.success || !res.data) {
        setError(res.error || "Failed to create workflow")
        toast.error(res.error || "Failed to create workflow")
        setLoading(false)
        return
      }

      toast.success("Workflow created successfully")
      setOpen(false)
      resetForm()

      if (onSuccess) {
        onSuccess(res.data.id)
      } else {
        router.push(`/workflows/${res.data.id}`)
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "An unexpected error occurred"
      setError(msg)
      toast.error(msg)
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {trigger && (
        <DialogTrigger render={trigger as any} />
      )}

      <DialogContent className="sm:max-w-lg max-h-[88vh] overflow-y-auto p-5">
        <form onSubmit={handleSubmit} className="space-y-4">
          <DialogHeader className="space-y-1 pb-1">
            <div className="flex items-center gap-2">
              <Zap className="size-4 text-primary shrink-0" />
              <DialogTitle className="text-base font-semibold">Create Workflow</DialogTitle>
            </div>
            <DialogDescription className="text-xs">
              Build automated pipelines to chain spiders sequentially and pass extracted data from one spider to the next.
            </DialogDescription>
          </DialogHeader>

          {error && (
            <div className="p-3 text-xs rounded-md bg-destructive/10 text-destructive border border-destructive/20 font-medium">
              {error}
            </div>
          )}

          {/* Project Selector */}
          <div className="space-y-1.5">
            <Label htmlFor="workflow-project" className="text-xs font-semibold text-foreground flex items-center gap-1.5">
              <FolderGit2 className="size-3.5 text-primary" />
              <span>Project</span>
              <span className="text-destructive">*</span>
            </Label>
            {loadingProjects ? (
              <div className="flex items-center gap-2 text-xs text-muted-foreground p-2 border rounded-md">
                <Loader2 className="size-3.5 animate-spin" />
                <span>Loading projects...</span>
              </div>
            ) : projects.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No crawler projects available. Please create a project first.
              </p>
            ) : (
              <Select value={projectId} onValueChange={(val) => setProjectId(val || "")}>
                <SelectTrigger id="workflow-project" className="h-9 text-xs">
                  <SelectValue placeholder="Select target project..." />
                </SelectTrigger>
                <SelectContent>
                  {projects.map((p) => (
                    <SelectItem key={p.id} value={p.id} className="text-xs">
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>

          {/* Workflow Name */}
          <div className="space-y-1.5">
            <Label htmlFor="workflow-name" className="text-xs font-semibold text-foreground block">
              Workflow Name <span className="text-destructive">*</span>
            </Label>
            <Input
              id="workflow-name"
              placeholder="e.g. Daily Quotes Extraction & QA"
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={loading}
              className="h-9 text-xs"
              autoFocus
              required
            />
          </div>

          {/* Workflow Description */}
          <div className="space-y-1.5">
            <Label htmlFor="workflow-desc" className="text-xs font-semibold text-foreground block">
              Description (Optional)
            </Label>
            <Textarea
              id="workflow-desc"
              placeholder="Brief description of pipeline execution and goals..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              disabled={loading}
              rows={2}
              className="text-xs"
            />
          </div>

          {/* Starter Template Selection */}
          <div className="space-y-2 pt-1">
            <Label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
              <Sparkles className="size-3.5 text-primary" />
              <span>Starter Template</span>
            </Label>
            <div className="grid grid-cols-1 gap-2">
              {WORKFLOW_TEMPLATES.map((tmpl) => {
                const isSelected = selectedTemplateId === tmpl.id
                return (
                  <div
                    key={tmpl.id}
                    onClick={() => setSelectedTemplateId(tmpl.id)}
                    className={`cursor-pointer border rounded-md p-3 transition-colors ${
                      isSelected
                        ? "border-primary bg-primary/5 ring-1 ring-primary/20"
                        : "border-border hover:border-border/80 hover:bg-muted/30"
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-semibold text-foreground">{tmpl.name}</span>
                      {isSelected && (
                        <Badge variant="info" className="text-[10px] h-4 px-1.5 font-medium">
                          Selected
                        </Badge>
                      )}
                    </div>
                    <p className="text-[11px] text-muted-foreground">{tmpl.description}</p>
                  </div>
                )
              })}
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0 pt-3 border-t mt-4">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setOpen(false)}
              disabled={loading}
              className="cursor-pointer text-xs"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={loading || !name.trim() || !projectId}
              className="gap-1.5 cursor-pointer text-xs"
            >
              {loading && <Loader2 className="size-3.5 animate-spin" />}
              <span>Create Workflow</span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
