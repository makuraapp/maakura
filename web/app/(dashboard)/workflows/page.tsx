"use client"

import { useEffect, useState, useMemo } from "react"
import {
  Zap,
  Plus,
  Search,
  Filter,
  CheckCircle2,
  FolderGit2,
  Loader2,
  Layers,
  Activity,
  Play,
  ChevronLeft,
  ChevronRight,
  ArrowUpDown,
} from "lucide-react"
import { PageHeader } from "@/components/layout/page-header"
import { StatTile } from "@/components/shared/stat-tile"
import { EmptyState } from "@/components/shared/empty-state"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Card, CardContent } from "@/components/ui/card"
import { usePermissions, Permissions } from "@/lib/hooks/use-permissions"
import { listWorkflowsAction } from "@/features/workflows/actions/workflow-actions"
import { normalizeWorkflowSteps } from "@/features/workflows/lib/workflow-graph"
import { WorkflowCard } from "@/features/workflows/components/workflow-card"
import { CreateWorkflowDialog } from "@/features/workflows/components/create-workflow-dialog"
import { RunWorkflowDialog } from "@/features/workflows/components/run-workflow-dialog"
import { DeleteWorkflowDialog } from "@/features/workflows/components/delete-workflow-dialog"
import type { Workflow } from "@/features/workflows/types"

export default function WorkflowsPage() {
  const { can } = usePermissions()
  const [workflows, setWorkflows] = useState<Workflow[]>([])
  const [projects, setProjects] = useState<Array<{ id: string; name: string }>>([])
  const [selectedProjectId, setSelectedProjectId] = useState<string>("all")
  const [statusFilter, setStatusFilter] = useState<"all" | "enabled" | "disabled">("all")
  const [sortBy, setSortBy] = useState<"updated" | "name" | "steps">("updated")
  const [search, setSearch] = useState("")
  const [loading, setLoading] = useState(true)

  // Pagination states
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(8)
  const pageSizeOptions = [8, 12, 24, 48]

  // Dialog states
  const [createOpen, setCreateOpen] = useState(false)
  const [workflowToRun, setWorkflowToRun] = useState<Workflow | null>(null)
  const [workflowToDelete, setWorkflowToDelete] = useState<Workflow | null>(null)

  // Fetch projects list for filter dropdown
  useEffect(() => {
    fetch("/api/projects")
      .then((r) => r.json())
      .then((d) => {
        if (d.data) setProjects(d.data)
      })
      .catch(() => {})
  }, [])

  const loadWorkflows = async (projectId?: string) => {
    setLoading(true)
    const res = await listWorkflowsAction(projectId === "all" ? undefined : projectId)
    if (res.success && res.data) {
      setWorkflows(res.data)
    }
    setLoading(false)
  }

  useEffect(() => {
    loadWorkflows(selectedProjectId)
  }, [selectedProjectId])

  // Filtered and sorted workflows
  const processedWorkflows = useMemo(() => {
    const list = workflows.filter((w) => {
      // Search
      const matchesSearch =
        search.trim() === "" ||
        w.name.toLowerCase().includes(search.toLowerCase()) ||
        w.description.toLowerCase().includes(search.toLowerCase()) ||
        (w.projectName && w.projectName.toLowerCase().includes(search.toLowerCase()))

      // Status
      const matchesStatus =
        statusFilter === "all" ||
        (statusFilter === "enabled" && w.enabled) ||
        (statusFilter === "disabled" && !w.enabled)

      return matchesSearch && matchesStatus
    })

    list.sort((a, b) => {
      if (sortBy === "name") {
        return a.name.localeCompare(b.name)
      }
      if (sortBy === "steps") {
        const stepsA = normalizeWorkflowSteps(a.definition).length
        const stepsB = normalizeWorkflowSteps(b.definition).length
        return stepsB - stepsA
      }
      return new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime()
    })

    return list
  }, [workflows, search, statusFilter, sortBy])

  // Reset page when filters change
  useEffect(() => {
    setPage(1)
  }, [search, statusFilter, selectedProjectId, sortBy, pageSize])

  const totalPages = Math.max(1, Math.ceil(processedWorkflows.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const start = (safePage - 1) * pageSize
  const pagedWorkflows = processedWorkflows.slice(start, start + pageSize)

  // Stats
  const totalWorkflows = workflows.length
  const enabledWorkflows = workflows.filter((w) => w.enabled).length
  const totalSteps = workflows.reduce((acc, w) => acc + normalizeWorkflowSteps(w.definition).length, 0)
  const activeProjectsCount = new Set(workflows.map((w) => w.projectId)).size

  return (
    <div className="space-y-6 w-full">
      {/* Page Header matching the rest of the application */}
      <PageHeader
        title="Automations & Workflows"
        description="Chain Scrapy spiders sequentially and automatically pass extracted data from one spider to the next."
        actions={
          <div className="flex items-center gap-2">
            {can(Permissions.WORKFLOW_CREATE) && (
              <Button
                size="sm"
                onClick={() => setCreateOpen(true)}
                className="gap-1.5 font-medium cursor-pointer"
              >
                <Plus className="size-3.5" />
                <span>New Workflow</span>
              </Button>
            )}
          </div>
        }
      />

      {/* Summary Stats Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <StatTile
          label="Total Workflows"
          value={totalWorkflows}
          icon={Zap}
        />
        <StatTile
          label="Active Pipelines"
          value={enabledWorkflows}
          icon={CheckCircle2}
          valueClassName="text-emerald-500 font-bold"
        />
        <StatTile
          label="Spider Steps"
          value={totalSteps}
          icon={Layers}
        />
        <StatTile
          label="Connected Projects"
          value={activeProjectsCount}
          icon={FolderGit2}
        />
      </div>

      {/* Filter and Search Bar */}
      <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-1 max-w-md">
          <div className="relative flex-1">
            <Search className="size-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search workflows by name, project, or description..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-8 text-xs h-9"
            />
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {/* Project Filter */}
          <Select
            value={selectedProjectId}
            onValueChange={(val) => setSelectedProjectId(val)}
          >
            <SelectTrigger className="w-[155px] text-xs h-9">
              <SelectValue placeholder="Filter by project" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all" className="text-xs">
                All Projects
              </SelectItem>
              {projects.map((p) => (
                <SelectItem key={p.id} value={p.id} className="text-xs">
                  {p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {/* Status Filter */}
          <Select
            value={statusFilter}
            onValueChange={(val: any) => setStatusFilter(val)}
          >
            <SelectTrigger className="w-[125px] text-xs h-9">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all" className="text-xs">All Status</SelectItem>
              <SelectItem value="enabled" className="text-xs">Active</SelectItem>
              <SelectItem value="disabled" className="text-xs">Inactive</SelectItem>
            </SelectContent>
          </Select>

          {/* Sort By */}
          <Select
            value={sortBy}
            onValueChange={(val: any) => setSortBy(val)}
          >
            <SelectTrigger className="w-[145px] text-xs h-9 gap-1">
              <ArrowUpDown className="size-3 text-muted-foreground shrink-0" />
              <SelectValue placeholder="Sort by" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="updated" className="text-xs">Last Updated</SelectItem>
              <SelectItem value="name" className="text-xs">Name (A-Z)</SelectItem>
              <SelectItem value="steps" className="text-xs">Most Steps</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Content Area */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
            <Card key={i} className="animate-pulse border border-border">
              <CardContent className="p-5 space-y-3">
                <div className="h-4 bg-muted rounded w-1/3" />
                <div className="h-3 bg-muted rounded w-2/3" />
                <div className="h-8 bg-muted/60 rounded" />
                <div className="h-3 bg-muted rounded w-1/2 pt-2" />
              </CardContent>
            </Card>
          ))}
        </div>
      ) : processedWorkflows.length === 0 ? (
        <EmptyState
          icon={Zap}
          title={search || selectedProjectId !== "all" || statusFilter !== "all" ? "No workflows found" : "No automations yet"}
          description={
            search || selectedProjectId !== "all" || statusFilter !== "all"
              ? "No workflows match your search or active filter criteria. Try clearing filters or adjusting keywords."
              : "Create your first visual workflow pipeline to automate spider execution, transformations, QA checks, and storage exports."
          }
        />
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {pagedWorkflows.map((w) => (
              <WorkflowCard
                key={w.id}
                workflow={w}
                onRun={(wf) => setWorkflowToRun(wf)}
                onDelete={(wf) => setWorkflowToDelete(wf)}
              />
            ))}
          </div>

          {/* Pagination Controls */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2">
            <div className="flex items-center gap-2 text-xs text-muted-foreground font-mono">
              <span>
                Showing {start + 1}-{Math.min(start + pageSize, processedWorkflows.length)} of {processedWorkflows.length} workflows
              </span>
              <div className="flex items-center gap-1.5 ml-2">
                <span className="hidden sm:inline font-sans text-xs">per page:</span>
                <Select
                  value={String(pageSize)}
                  onValueChange={(val) => setPageSize(Number(val))}
                >
                  <SelectTrigger className="text-xs h-7 w-[72px] font-mono">
                    <SelectValue placeholder={String(pageSize)} />
                  </SelectTrigger>
                  <SelectContent>
                    {pageSizeOptions.map((opt) => (
                      <SelectItem key={opt} value={String(opt)} className="text-xs font-mono">
                        {opt}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {totalPages > 1 && (
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={safePage <= 1}
                  className="cursor-pointer size-7 p-0"
                  aria-label="Previous page"
                >
                  <ChevronLeft className="size-3.5" />
                </Button>
                <span className="text-xs font-mono font-medium text-foreground px-1.5">
                  Page {safePage} of {totalPages}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={safePage >= totalPages}
                  className="cursor-pointer size-7 p-0"
                  aria-label="Next page"
                >
                  <ChevronRight className="size-3.5" />
                </Button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Create Workflow Dialog */}
      <CreateWorkflowDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        projects={projects}
        onSuccess={() => {
          loadWorkflows(selectedProjectId)
        }}
      />

      {/* Run Workflow Dialog */}
      {workflowToRun && (
        <RunWorkflowDialog
          open={Boolean(workflowToRun)}
          onOpenChange={(open) => {
            if (!open) setWorkflowToRun(null)
          }}
          workflow={workflowToRun}
          onSuccess={(runId) => {
            setWorkflowToRun(null)
            window.location.href = `/workflows/${workflowToRun.id}?tab=runs`
          }}
        />
      )}

      {/* Delete Workflow Confirmation Dialog */}
      {workflowToDelete && (
        <DeleteWorkflowDialog
          open={Boolean(workflowToDelete)}
          onOpenChange={(open) => {
            if (!open) setWorkflowToDelete(null)
          }}
          workflow={workflowToDelete}
          onSuccess={() => {
            setWorkflowToDelete(null)
            loadWorkflows(selectedProjectId)
          }}
        />
      )}
    </div>
  )
}
