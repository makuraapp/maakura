"use client"

import { useEffect, useState, useMemo } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import {
  Zap,
  Plus,
  Search,
  Filter,
  X,
  CheckCircle2,
  FolderGit2,
  Layers,
  Activity,
  Play,
  ChevronLeft,
  ChevronRight,
  ArrowUpDown,
  Pause,
  MoreHorizontal,
  Trash2,
  Pencil,
} from "lucide-react"
import { PageHeader } from "@/components/layout/page-header"
import { StatTile } from "@/components/shared/stat-tile"
import { EmptyState } from "@/components/shared/empty-state"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { usePermissions, Permissions } from "@/lib/hooks/use-permissions"
import { listWorkflowsAction, updateWorkflowAction } from "@/features/workflows/actions/workflow-actions"
import { normalizeWorkflowSteps } from "@/features/workflows/lib/workflow-graph"
import { formatRelativeTime } from "@/lib/utils"
import { tableShell } from "@/lib/ui-classes"
import { CreateWorkflowDialog } from "@/features/workflows/components/create-workflow-dialog"
import { RunWorkflowDialog } from "@/features/workflows/components/run-workflow-dialog"
import { DeleteWorkflowDialog } from "@/features/workflows/components/delete-workflow-dialog"
import { toast } from "sonner"
import type { Workflow } from "@/features/workflows/types"

export default function WorkflowsPage() {
  const { can } = usePermissions()
  const router = useRouter()
  const [workflows, setWorkflows] = useState<Workflow[]>([])
  const [projects, setProjects] = useState<Array<{ id: string; name: string }>>([])
  const [selectedProjectId, setSelectedProjectId] = useState<string>("all")
  const [statusFilter, setStatusFilter] = useState<"all" | "enabled" | "disabled">("all")
  const [sortBy, setSortBy] = useState<"updated" | "name" | "steps">("updated")
  const [search, setSearch] = useState("")
  const [loading, setLoading] = useState(true)

  // Pagination states
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)
  const pageSizeOptions = [10, 20, 50]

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

  const stepsCount = (workflow: Workflow) => normalizeWorkflowSteps(workflow.definition).length

  const hasActiveFilters = Boolean(
    search.trim() ||
    selectedProjectId !== "all" ||
    statusFilter !== "all" ||
    sortBy !== "updated"
  )

  const handleClearFilters = () => {
    setSearch("")
    setSelectedProjectId("all")
    setStatusFilter("all")
    setSortBy("updated")
    setPage(1)
  }

  const handleToggleEnabled = async (workflow: Workflow) => {
    const nextVal = !workflow.enabled
    setWorkflows((prev) =>
      prev.map((w) => (w.id === workflow.id ? { ...w, enabled: nextVal } : w))
    )
    try {
      const res = await updateWorkflowAction(workflow.id, { enabled: nextVal })
      if (res.success) {
        toast.success(nextVal ? `Workflow "${workflow.name}" enabled` : `Workflow "${workflow.name}" paused`)
      } else {
        setWorkflows((prev) =>
          prev.map((w) => (w.id === workflow.id ? { ...w, enabled: !nextVal } : w))
        )
        toast.error(res.error || "Failed to update workflow status")
      }
    } catch {
      setWorkflows((prev) =>
        prev.map((w) => (w.id === workflow.id ? { ...w, enabled: !nextVal } : w))
      )
      toast.error("Failed to update workflow status")
    }
  }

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
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatTile
          label="Total Workflows"
          value={totalWorkflows}
          icon={Zap}
          iconClassName="text-amber-500"
          description="Automated spider sequences"
        />
        <StatTile
          label="Active Pipelines"
          value={enabledWorkflows}
          description={`${enabledWorkflows} of ${totalWorkflows} enabled`}
          icon={CheckCircle2}
          iconClassName="text-emerald-500"
          valueClassName="text-emerald-600 dark:text-emerald-400 font-bold"
        />
        <StatTile
          label="Spider Steps"
          value={totalSteps}
          icon={Layers}
          iconClassName="text-indigo-500"
          description="Pipeline action nodes"
        />
        <StatTile
          label="Connected Projects"
          value={activeProjectsCount}
          icon={FolderGit2}
          iconClassName="text-blue-500"
          description="Linked spider workspaces"
        />
      </div>

      {/* Search & Filter Toolbar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
        {/* Search Input on the Left */}
        <div className="relative flex-1 max-w-sm sm:max-w-md">
          <Search className="absolute left-3 top-2.5 size-3.5 text-muted-foreground pointer-events-none" />
          <Input
            type="search"
            placeholder="Search workflows by name, project, description..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 pr-8 h-9 text-xs bg-background border-border placeholder:font-sans placeholder:text-xs placeholder:text-muted-foreground font-mono"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch("")}
              className="absolute right-2 top-2.5 text-muted-foreground hover:text-foreground p-0.5 rounded cursor-pointer"
              title="Clear search"
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>

        {/* Dropdown Filters & Actions on the Right */}
        <div className="flex items-center gap-2 shrink-0 flex-wrap sm:flex-nowrap">
          {/* Project Filter */}
          <Select
            value={selectedProjectId}
            onValueChange={(val) => setSelectedProjectId(val)}
          >
            <SelectTrigger className="w-[155px] text-xs h-9 shrink-0">
              <FolderGit2 className="size-3.5 text-muted-foreground shrink-0" />
              <SelectValue placeholder="All Projects" />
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
            <SelectTrigger className="w-[130px] text-xs h-9 shrink-0">
              <Filter className="size-3.5 text-muted-foreground shrink-0" />
              <SelectValue placeholder="All Status" />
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
            <SelectTrigger className="w-[145px] text-xs h-9 shrink-0">
              <ArrowUpDown className="size-3.5 text-muted-foreground shrink-0" />
              <SelectValue placeholder="Sort by" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="updated" className="text-xs">Last Updated</SelectItem>
              <SelectItem value="name" className="text-xs">Name (A-Z)</SelectItem>
              <SelectItem value="steps" className="text-xs">Most Steps</SelectItem>
            </SelectContent>
          </Select>

          {hasActiveFilters && (
            <Button
              variant="ghost"
              size="xs"
              onClick={handleClearFilters}
              className="h-9 px-2 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
            >
              Reset
            </Button>
          )}
        </div>
      </div>

      {/* Content Area */}
      {loading ? (
        <div className={`${tableShell} w-full`}>
          <div className="divide-y divide-border/60">
            {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
              <div key={i} className="flex items-center gap-4 px-4 py-3.5 animate-pulse">
                <div className="h-4 bg-muted rounded w-1/4" />
                <div className="h-3 bg-muted rounded w-1/6" />
                <div className="h-3 bg-muted rounded w-1/6" />
                <div className="h-3 bg-muted rounded w-1/6" />
              </div>
            ))}
          </div>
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
          <div className={`${tableShell} w-full overflow-x-auto`}>
            <table className="w-full text-xs text-left">
              <thead className="bg-muted/40 text-muted-foreground font-semibold border-b border-border">
                <tr>
                  <th className="px-4 py-3">Workflow</th>
                  <th className="px-4 py-3">Project</th>
                  <th className="px-4 py-3 text-center">Steps</th>
                  <th className="px-4 py-3">Version</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Updated</th>
                  <th className="px-4 py-3 w-10"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {pagedWorkflows.map((w) => {
                  const steps = stepsCount(w)

                  return (
                    <tr
                      key={w.id}
                      className="hover:bg-muted/20 transition-colors group cursor-pointer"
                      onClick={() => router.push(`/workflows/${w.id}`)}
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5">
                          <Zap className="size-3.5 text-primary shrink-0" />
                          <span className="font-semibold text-foreground group-hover:text-primary transition-colors">
                            {w.name}
                          </span>
                        </div>
                        <p className="text-muted-foreground line-clamp-1 max-w-sm">
                          {w.description || "No description provided"}
                        </p>
                      </td>
                      <td className="px-4 py-3 font-mono text-muted-foreground">
                        <span className="truncate max-w-[160px] inline-block">
                          {w.projectName || "—"}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-center font-mono font-bold text-foreground">
                        {steps}
                      </td>
                      <td className="px-4 py-3 font-mono text-muted-foreground">
                        v{w.currentVersion}
                      </td>
                      <td className="px-4 py-3">
                        <Badge
                          variant={w.enabled ? "success" : "secondary"}
                          className="gap-1 select-none"
                        >
                          {w.enabled ? (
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
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">
                        {formatRelativeTime(w.updatedAt)}
                      </td>
                      <td className="px-2 py-3">
                        <DropdownMenu>
                          <DropdownMenuTrigger
                            render={
                              <button
                                type="button"
                                onClick={(e) => e.stopPropagation()}
                                className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground cursor-pointer"
                              >
                                <MoreHorizontal className="size-4" />
                              </button>
                            }
                          />
                          <DropdownMenuContent align="end" className="w-44">
                            <DropdownMenuItem
                              onClick={(e) => {
                                e.stopPropagation()
                                router.push(`/workflows/${w.id}`)
                              }}
                              className="cursor-pointer gap-2 text-xs"
                            >
                              <Pencil className="size-3.5" />
                              <span>Edit Pipeline</span>
                            </DropdownMenuItem>
                            {can(Permissions.WORKFLOW_RUN) && (
                              <DropdownMenuItem
                                onClick={(e) => {
                                  e.stopPropagation()
                                  setWorkflowToRun(w)
                                }}
                                className="cursor-pointer gap-2 text-xs"
                              >
                                <Play className="size-3.5 text-primary" />
                                <span>Run Pipeline</span>
                              </DropdownMenuItem>
                            )}
                            <DropdownMenuItem
                              onClick={(e) => {
                                e.stopPropagation()
                                router.push(`/workflows/${w.id}?tab=runs`)
                              }}
                              className="cursor-pointer gap-2 text-xs"
                            >
                              <Activity className="size-3.5" />
                              <span>Execution History</span>
                            </DropdownMenuItem>
                            {can(Permissions.WORKFLOW_UPDATE) && (
                              <DropdownMenuItem
                                onClick={(e) => {
                                  e.stopPropagation()
                                  handleToggleEnabled(w)
                                }}
                                className="cursor-pointer gap-2 text-xs"
                              >
                                {w.enabled ? (
                                  <Pause className="size-3.5" />
                                ) : (
                                  <Play className="size-3.5 text-emerald-500" />
                                )}
                                <span>{w.enabled ? "Pause" : "Enable"}</span>
                              </DropdownMenuItem>
                            )}
                            {can(Permissions.WORKFLOW_DELETE) && (
                              <>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    setWorkflowToDelete(w)
                                  }}
                                  className="text-xs text-destructive focus:text-destructive cursor-pointer gap-2"
                                >
                                  <Trash2 className="size-3.5" />
                                  <span>Delete</span>
                                </DropdownMenuItem>
                              </>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          {/* Pagination Controls */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <span>
                Showing {start + 1}-{Math.min(start + pageSize, processedWorkflows.length)} of {processedWorkflows.length} workflows
              </span>
              <div className="flex items-center gap-1.5 ml-2">
                <span className="hidden sm:inline">per page</span>
                <Select
                  value={String(pageSize)}
                  onValueChange={(val) => setPageSize(Number(val))}
                >
                  <SelectTrigger className="text-xs h-8 w-20">
                    <SelectValue placeholder={String(pageSize)} />
                  </SelectTrigger>
                  <SelectContent>
                    {pageSizeOptions.map((opt) => (
                      <SelectItem key={opt} value={String(opt)} className="text-xs">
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
                  className="cursor-pointer p-0"
                  aria-label="Previous page"
                >
                  <ChevronLeft className="size-3.5" />
                </Button>
                <span className="text-xs font-semibold text-foreground tabular-nums px-1">
                  {safePage} / {totalPages}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={safePage >= totalPages}
                  className="cursor-pointer p-0"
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
