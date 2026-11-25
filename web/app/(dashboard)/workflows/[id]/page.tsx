"use client"

import { useEffect, useState, useMemo } from "react"
import { useParams, useRouter, useSearchParams } from "next/navigation"
import Link from "next/link"
import {
  ArrowLeft,
  Save,
  Play,
  Trash2,
  Plus,
  CheckCircle2,
  Pause,
  Loader2,
  FolderGit2,
  History,
  Workflow as WorkflowIcon,
  AlertCircle,
  ExternalLink,
  Clock,
  XCircle,
  RotateCcw,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Switch } from "@/components/ui/switch"
import { Input } from "@/components/ui/input"
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs"
import { toast } from "sonner"
import { usePermissions, Permissions } from "@/lib/hooks/use-permissions"
import {
  getWorkflowAction,
  updateWorkflowAction,
  listWorkflowRunsAction,
  getWorkflowRunAction,
} from "@/features/workflows/actions/workflow-actions"
import { WorkflowCanvas } from "@/features/workflows/components/workflow-canvas"
import { StepInspector } from "@/features/workflows/components/step-inspector"
import { RunWorkflowDialog } from "@/features/workflows/components/run-workflow-dialog"
import { DeleteWorkflowDialog } from "@/features/workflows/components/delete-workflow-dialog"
import { useBreadcrumbs } from "@/components/layout/breadcrumb-context"
import type {
  Workflow as WorkflowType,
  SpiderStepDef,
  WorkflowRun,
  WorkflowNodeRun,
} from "@/features/workflows/types"
import { normalizeWorkflowSteps } from "@/features/workflows/lib/workflow-graph"
import { formatRelativeTime } from "@/lib/utils"

function getStatusBadgeVariant(status?: string | null): "success" | "destructive" | "info" | "warning" | "secondary" {
  switch (status) {
    case "COMPLETED":
    case "SUCCEEDED":
      return "success"
    case "FAILED":
      return "destructive"
    case "RUNNING":
      return "info"
    case "QUEUED":
    case "WAITING":
      return "warning"
    default:
      return "secondary"
  }
}

export default function WorkflowDetailPage() {
  const { id } = useParams<{ id: string }>()
  const searchParams = useSearchParams()
  const router = useRouter()
  const { can } = usePermissions()

  const [workflow, setWorkflow] = useState<WorkflowType | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [steps, setSteps] = useState<SpiderStepDef[]>([])
  const [selectedStepId, setSelectedStepId] = useState<string | null>(null)
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false)

  // Runs state
  const [runs, setRuns] = useState<WorkflowRun[]>([])
  const [selectedRun, setSelectedRun] = useState<(WorkflowRun & { nodeRuns: WorkflowNodeRun[] }) | null>(null)
  const [loadingRunDetails, setLoadingRunDetails] = useState(false)

  // Dialogs
  const [runDialogOpen, setRunDialogOpen] = useState(false)
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)

  // Platform projects
  const [projects, setProjects] = useState<Array<{ id: string; name: string }>>([])
  const [tab, setTab] = useState(searchParams.get("tab") || "editor")
  const { setTitle } = useBreadcrumbs()

  // Load workflow & projects
  useEffect(() => {
    const load = async () => {
      const res = await getWorkflowAction(id)
      if (res.success && res.data) {
        setWorkflow(res.data)
        document.title = `${res.data.name} - Workflows - Maakura`
        setTitle(id, res.data.name)
        const initialSteps = normalizeWorkflowSteps(res.data.definition)
        const loadedSteps =
          initialSteps.length > 0
            ? initialSteps
            : [
                {
                  id: "step-1",
                  name: "Spider 1",
                  projectId: res.data.projectId || "",
                  spiderId: "",
                  spiderName: "",
                  arguments: {},
                },
              ]
        setSteps(loadedSteps)
        if (loadedSteps.length > 0) {
          setSelectedStepId(loadedSteps[0].id)
        }
      }
      try {
        const projRes = await fetch("/api/projects").then((r) => r.json())
        if (projRes.data) setProjects(projRes.data)
      } catch {
        /* ignore */
      }
      setLoading(false)
    }
    load()
  }, [id])

  // Load runs on tab switch
  const loadRuns = async () => {
    const res = await listWorkflowRunsAction(id)
    if (res.success && res.data) {
      setRuns(res.data)
      if (res.data.length > 0 && !selectedRun) {
        viewRun(res.data[0].id)
      }
    }
  }

  useEffect(() => {
    if (tab === "runs") loadRuns()
  }, [tab])

  const handleSave = async () => {
    setSaving(true)
    const definition = { steps }
    const res = await updateWorkflowAction(id, { definition })
    if (res.success && res.data) {
      setWorkflow(res.data)
      setHasUnsavedChanges(false)
      toast.success("Workflow pipeline saved successfully")
    } else {
      toast.error(res.error || "Failed to save workflow")
    }
    setSaving(false)
  }

  const handleToggleEnabled = async (enabled: boolean) => {
    if (!workflow) return
    setWorkflow({ ...workflow, enabled })
    const res = await updateWorkflowAction(id, { enabled })
    if (res.success) {
      toast.success(enabled ? "Workflow enabled" : "Workflow paused")
    } else {
      toast.error(res.error || "Failed to update status")
    }
  }

  const viewRun = async (runId: string) => {
    setLoadingRunDetails(true)
    const res = await getWorkflowRunAction(runId)
    if (res.success && res.data) {
      setSelectedRun(res.data as WorkflowRun & { nodeRuns: WorkflowNodeRun[] })
    }
    setLoadingRunDetails(false)
  }

  // Step operations
  const addStep = () => {
    const nextNum = steps.length + 1
    const newId = `step-${Date.now().toString(36)}`
    const newStep: SpiderStepDef = {
      id: newId,
      name: `Spider Step ${nextNum}`,
      projectId: workflow?.projectId || "",
      spiderId: "",
      spiderName: "",
      arguments: {},
      inputMapping:
        steps.length > 0
          ? {
              enabled: false,
              sourceStepId: steps[steps.length - 1].id,
              mode: "field",
              sourceField: "url",
              targetArg: "start_urls",
              passAs: "json",
              fieldMappings: [
                { sourceField: "url", targetArg: "start_urls", passAs: "json" },
              ],
            }
          : undefined,
    }
    setSteps([...steps, newStep])
    setSelectedStepId(newId)
    setHasUnsavedChanges(true)
  }

  const updateStep = (index: number, updated: SpiderStepDef) => {
    const nextSteps = [...steps]
    nextSteps[index] = updated
    setSteps(nextSteps)
    setHasUnsavedChanges(true)
  }

  const removeStep = (index: number) => {
    if (steps.length <= 1) {
      toast.error("A workflow pipeline must have at least one spider step")
      return
    }
    const stepToDelete = steps[index]
    const nextSteps = steps.filter((_, i) => i !== index)
    setSteps(nextSteps)
    if (selectedStepId === stepToDelete.id) {
      setSelectedStepId(nextSteps[Math.max(0, index - 1)]?.id || null)
    }
    setHasUnsavedChanges(true)
  }

  const moveStep = (index: number, direction: "up" | "down") => {
    if (direction === "up" && index === 0) return
    if (direction === "down" && index === steps.length - 1) return
    const targetIdx = direction === "up" ? index - 1 : index + 1
    const nextSteps = [...steps]
    const temp = nextSteps[index]
    nextSteps[index] = nextSteps[targetIdx]
    nextSteps[targetIdx] = temp
    setSteps(nextSteps)
    setHasUnsavedChanges(true)
  }

  const duplicateStep = (index: number) => {
    const source = steps[index]
    const newId = `step-${Date.now().toString(36)}`
    const clone: SpiderStepDef = {
      ...source,
      id: newId,
      name: `${source.name} (Copy)`,
    }
    const nextSteps = [...steps]
    nextSteps.splice(index + 1, 0, clone)
    setSteps(nextSteps)
    setSelectedStepId(newId)
    setHasUnsavedChanges(true)
  }

  // Selected step computation
  const selectedStepIndex = useMemo(() => {
    return steps.findIndex((s) => s.id === selectedStepId)
  }, [steps, selectedStepId])

  const selectedStep = selectedStepIndex !== -1 ? steps[selectedStepIndex] : null

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center h-96 gap-3">
        <Loader2 className="size-8 animate-spin text-primary" />
        <p className="text-xs text-muted-foreground">Loading workflow editor...</p>
      </div>
    )
  }

  if (!workflow) {
    return (
      <div className="flex flex-col items-center justify-center h-96 gap-4">
        <AlertCircle className="size-10 text-destructive" />
        <h3 className="text-base font-semibold">Workflow not found</h3>
        <p className="text-xs text-muted-foreground">
          The requested automation pipeline could not be located or has been deleted.
        </p>
        <Button variant="outline" size="sm" onClick={() => router.push("/workflows")}>
          <ArrowLeft className="size-3.5 mr-1.5" />
          Back to Workflows
        </Button>
      </div>
    )
  }

  return (
    <div className="-mx-6 md:-mx-8 -my-6 h-[calc(100vh-4rem)] flex flex-col bg-background overflow-hidden">
      {/* Top Header Bar */}
      <header className="h-14 border-b border-border bg-card px-4 flex items-center justify-between shrink-0 z-10 gap-3">
        {/* Left: Back & Title */}
        <div className="flex items-center gap-3 min-w-0">
          <Link
            href="/workflows"
            className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors shrink-0"
          >
            <ArrowLeft className="size-3.5" />
            <span className="hidden sm:inline">Workflows</span>
          </Link>

          <span className="text-border shrink-0">/</span>

          <div className="flex items-center gap-2 min-w-0">
            <Input
              value={workflow.name}
              onChange={(e) => {
                setWorkflow({ ...workflow, name: e.target.value })
                setHasUnsavedChanges(true)
              }}
              className="h-7 text-xs font-semibold px-2 border-transparent hover:border-border focus:border-border max-w-[220px] sm:max-w-xs truncate"
            />

            <Badge variant="outline" className="text-[10px] h-4 px-1.5 font-mono text-muted-foreground shrink-0 hidden md:inline-flex">
              v{workflow.currentVersion}
            </Badge>

            {hasUnsavedChanges && (
              <span className="size-2 rounded-full bg-amber-500 shrink-0" title="Unsaved changes" />
            )}
          </div>
        </div>

        {/* Center: Tabs Switcher */}
        <Tabs value={tab} onValueChange={setTab} className="hidden sm:block">
          <TabsList className="h-8 p-0.5 bg-muted/60">
            <TabsTrigger value="editor" className="h-7 px-3 text-xs gap-1.5 cursor-pointer">
              <WorkflowIcon className="size-3.5" />
              <span>Node Editor</span>
            </TabsTrigger>
            <TabsTrigger value="runs" className="h-7 px-3 text-xs gap-1.5 cursor-pointer">
              <History className="size-3.5" />
              <span>Execution Runs</span>
            </TabsTrigger>
          </TabsList>
        </Tabs>

        {/* Right: Actions */}
        <div className="flex items-center gap-2 shrink-0">
          <Button
            variant="outline"
            size="sm"
            onClick={addStep}
            disabled={tab !== "editor"}
            className="h-8 text-xs gap-1 cursor-pointer hidden md:inline-flex"
            title={tab !== "editor" ? "Switch to Node Editor to add spiders" : undefined}
          >
            <Plus className="size-3.5" />
            <span>Add Spider</span>
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={handleSave}
            disabled={tab !== "editor" || saving || !hasUnsavedChanges}
            className="h-8 text-xs gap-1.5 cursor-pointer"
            title={tab !== "editor" ? "Switch to Node Editor to save changes" : undefined}
          >
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5 text-primary" />}
            <span>Save</span>
          </Button>

          {can(Permissions.WORKFLOW_RUN) && (
            <Button
              variant="default"
              size="sm"
              onClick={() => setRunDialogOpen(true)}
              className="h-8 text-xs gap-1.5 cursor-pointer"
            >
              <Play className="size-3.5" />
              <span>Run Pipeline</span>
            </Button>
          )}

          {/* Active / Inactive Switch after Run Pipeline */}
          <div className="flex items-center gap-2 px-2.5 py-1 rounded-md border border-border/80 bg-muted/30 shrink-0">
            <span className={`text-xs font-medium select-none ${workflow.enabled ? "text-foreground font-semibold" : "text-muted-foreground"}`}>
              {workflow.enabled ? "Active" : "Inactive"}
            </span>
            <Switch
              id="workflow-status-switch"
              checked={workflow.enabled}
              onCheckedChange={(checked) => handleToggleEnabled(checked)}
              className="scale-80 cursor-pointer"
              aria-label="Toggle active / inactive workflow status"
            />
          </div>

          {can(Permissions.WORKFLOW_DELETE) && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setDeleteDialogOpen(true)}
              className="size-8 p-0 hover:bg-destructive/10 text-muted-foreground hover:text-destructive cursor-pointer"
              title="Delete Workflow"
            >
              <Trash2 className="size-3.5" />
            </Button>
          )}
        </div>
      </header>

      {/* Main Workspace Area */}
      <div className="flex-1 flex overflow-hidden relative">
        {tab === "editor" ? (
          <div className="flex-1 flex w-full h-full relative overflow-hidden">
            {/* ReactFlow Node Canvas */}
            <div className="flex-1 h-full relative">
              <WorkflowCanvas
                steps={steps}
                selectedStepId={selectedStepId}
                runDetails={selectedRun}
                onSelectStep={setSelectedStepId}
                onUpdateStep={updateStep}
              />
            </div>

            {/* Side Step Inspector */}
            {selectedStep && (
              <StepInspector
                step={selectedStep}
                index={selectedStepIndex}
                totalSteps={steps.length}
                projects={projects}
                onUpdate={(updated) => updateStep(selectedStepIndex, updated)}
                onDelete={() => removeStep(selectedStepIndex)}
                onDuplicate={() => duplicateStep(selectedStepIndex)}
                onMoveEarlier={() => moveStep(selectedStepIndex, "up")}
                onMoveLater={() => moveStep(selectedStepIndex, "down")}
                onClose={() => setSelectedStepId(null)}
              />
            )}
          </div>
        ) : (
          /* Execution History View */
          <div className="flex-1 flex flex-col md:flex-row h-full overflow-hidden bg-background">
            {/* Left Column: Runs List */}
            <div className="w-full md:w-80 border-r border-border flex flex-col h-full bg-card shrink-0">
              <div className="p-3 border-b border-border flex items-center justify-between">
                <span className="text-xs font-semibold text-foreground">Past Runs ({runs.length})</span>
                <Button variant="ghost" size="sm" onClick={loadRuns} className="size-7 p-0 cursor-pointer">
                  <RotateCcw className="size-3.5" />
                </Button>
              </div>

              <div className="flex-1 overflow-y-auto divide-y divide-border/60">
                {runs.length === 0 ? (
                  <div className="p-6 text-center text-xs text-muted-foreground">
                    No runs recorded yet. Click "Run Pipeline" to execute.
                  </div>
                ) : (
                  runs.map((r) => {
                    const isSelected = selectedRun?.id === r.id
                    return (
                      <div
                        key={r.id}
                        onClick={() => viewRun(r.id)}
                        className={`p-3 text-xs cursor-pointer transition-colors ${
                          isSelected ? "bg-primary/5 border-l-2 border-l-primary" : "hover:bg-muted/40"
                        }`}
                      >
                        <div className="flex items-center justify-between mb-1">
                          <Badge
                            variant={getStatusBadgeVariant(r.status)}
                            className="text-[9px] h-4 px-1.5 font-mono uppercase"
                          >
                            {r.status}
                          </Badge>
                          <span className="text-[10px] text-muted-foreground font-mono">
                            {formatRelativeTime(r.startedAt || r.createdAt)}
                          </span>
                        </div>
                        <div className="font-mono text-[11px] text-foreground truncate">
                          Run #{r.id.slice(0, 8)}
                        </div>
                        {r.error && (
                          <p className="text-[10px] text-destructive truncate mt-0.5">{r.error}</p>
                        )}
                      </div>
                    )
                  })
                )}
              </div>
            </div>

            {/* Right Column: Run Step Details */}
            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              {loadingRunDetails ? (
                <div className="flex flex-col items-center justify-center h-64 gap-2 text-xs text-muted-foreground">
                  <Loader2 className="size-6 animate-spin text-primary" />
                  <span>Loading run details...</span>
                </div>
              ) : selectedRun ? (
                <div className="max-w-3xl space-y-5">
                  <div className="p-4 rounded-xl border border-border bg-card shadow-xs flex items-center justify-between">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-sm font-semibold text-foreground">
                          Run #{selectedRun.id}
                        </span>
                        <Badge
                          variant="outline"
                          className="text-[10px] h-4 px-1.5 font-mono"
                        >
                          v{selectedRun.workflowVersion}
                        </Badge>
                      </div>
                      <div className="text-xs text-muted-foreground mt-1 flex items-center gap-2">
                        <Clock className="size-3" />
                        <span>Started {new Date(selectedRun.startedAt || selectedRun.createdAt).toLocaleString()}</span>
                      </div>
                    </div>

                    <Badge
                      variant={getStatusBadgeVariant(selectedRun.status)}
                      className="text-xs px-2.5 py-0.5 font-mono uppercase font-semibold"
                    >
                      {selectedRun.status}
                    </Badge>
                  </div>

                  {/* Step Breakdown */}
                  <div className="space-y-3">
                    <h4 className="text-xs font-semibold text-foreground uppercase tracking-wider">
                      Spider Chain Execution Steps
                    </h4>

                    <div className="space-y-2">
                      {selectedRun.nodeRuns?.map((nr, idx) => {
                        const crawlRunId = nr.crawlRunId || (nr.outputData as any)?.crawlRunId
                        const stepDef = steps.find((s) => s.id === nr.nodeId)
                        return (
                          <div
                            key={nr.id}
                            className="p-3.5 rounded-lg border border-border bg-card shadow-xs flex items-center justify-between gap-3"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <Badge variant="outline" className="font-mono text-[10px] px-1.5 shrink-0">
                                Step {idx + 1}
                              </Badge>
                              <div className="min-w-0">
                                <div className="text-xs font-semibold text-foreground truncate">
                                  {stepDef?.name || nr.nodeId}
                                </div>
                                <div className="text-[11px] text-muted-foreground font-mono truncate">
                                  {crawlRunId ? `Run ID: ${crawlRunId}` : "Waiting to execute..."}
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <Badge
                                variant={getStatusBadgeVariant(nr.status)}
                                className="text-[10px] px-2 font-mono uppercase"
                              >
                                {nr.status}
                              </Badge>

                              {crawlRunId && (
                                <Link
                                  href={`/runs/${crawlRunId}`}
                                  target="_blank"
                                  className="inline-flex items-center gap-1 text-xs text-primary hover:underline font-mono"
                                >
                                  <span>Inspect</span>
                                  <ExternalLink className="size-3" />
                                </Link>
                              )}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="p-8 text-center text-xs text-muted-foreground">
                  Select a run from the list to inspect execution details.
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Dialogs */}
      {workflow && (
        <>
          <RunWorkflowDialog
            open={runDialogOpen}
            onOpenChange={setRunDialogOpen}
            workflow={workflow}
            onSuccess={(runId) => {
              setTab("runs")
              loadRuns()
              viewRun(runId)
            }}
          />

          <DeleteWorkflowDialog
            open={deleteDialogOpen}
            onOpenChange={setDeleteDialogOpen}
            workflow={workflow}
            onSuccess={() => router.push("/workflows")}
          />
        </>
      )}
    </div>
  )
}
