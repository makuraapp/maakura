"use client"

import { useState, useMemo } from "react"
import { Search, X, ChevronLeft, ChevronRight, FolderGit2, ArrowUpDown, Filter } from "lucide-react"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { EmptyState } from "@/components/shared/empty-state"
import { ProjectCard } from "./project-card"
import type { ProjectWithCounts } from "../types"

interface ProjectsListProps {
  projects: ProjectWithCounts[]
  defaultPageSize?: number
}

const PAGE_SIZE_OPTIONS = [9, 18, 27, 45]

export function ProjectsList({ projects, defaultPageSize = 9 }: ProjectsListProps) {
  const [search, setSearch] = useState("")
  const [providerFilter, setProviderFilter] = useState("ALL")
  const [sortBy, setSortBy] = useState<"newest" | "oldest" | "name" | "runs" | "spiders">("newest")
  const [pageSize, setPageSize] = useState(defaultPageSize)
  const [page, setPage] = useState(1)

  // Filter projects based on search query and provider
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()

    return projects.filter((project) => {
      const matchesSearch =
        !q ||
        project.name.toLowerCase().includes(q) ||
        (project.description && project.description.toLowerCase().includes(q)) ||
        (project.githubRepositoryFullName && project.githubRepositoryFullName.toLowerCase().includes(q)) ||
        (project.repositoryName && project.repositoryName.toLowerCase().includes(q)) ||
        (project.branch && project.branch.toLowerCase().includes(q))

      const matchesProvider =
        providerFilter === "ALL" ||
        (providerFilter === "zyte" && project.provider === "zyte") ||
        (providerFilter === "github" && project.provider !== "zyte")

      return matchesSearch && matchesProvider
    })
  }, [projects, search, providerFilter])

  // Sort filtered projects
  const sorted = useMemo(() => {
    const list = [...filtered]
    switch (sortBy) {
      case "newest":
        return list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      case "oldest":
        return list.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
      case "name":
        return list.sort((a, b) => a.name.localeCompare(b.name))
      case "runs":
        return list.sort((a, b) => (b.runsCount || 0) - (a.runsCount || 0))
      case "spiders":
        return list.sort((a, b) => (b.crawlersCount || 0) - (a.crawlersCount || 0))
      default:
        return list
    }
  }, [filtered, sortBy])

  // Pagination calculation
  const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const start = (safePage - 1) * pageSize
  const pagedProjects = sorted.slice(start, start + pageSize)

  const handleSearchChange = (val: string) => {
    setSearch(val)
    setPage(1)
  }

  const handleProviderChange = (val: string) => {
    setProviderFilter(val)
    setPage(1)
  }

  const handleSortChange = (val: any) => {
    setSortBy(val)
    setPage(1)
  }

  const handlePageSizeChange = (val: string) => {
    setPageSize(Number(val))
    setPage(1)
  }

  const handleClearFilters = () => {
    setSearch("")
    setProviderFilter("ALL")
    setSortBy("newest")
    setPage(1)
  }

  // If no projects exist at all across the entire workspace
  if (projects.length === 0) {
    return (
      <EmptyState
        icon={FolderGit2}
        title="No projects found"
        description="Create your first crawler project to register Docker deployments and run Scrapy spiders."
      />
    )
  }

  const hasActiveFilters = Boolean(search.trim() || providerFilter !== "ALL" || sortBy !== "newest")

  return (
    <div className="space-y-4">
      {/* Search & Filter Toolbar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
        <div className="flex flex-1 items-center gap-2">
          {/* Search Input */}
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-2.5 top-2.5 size-3.5 text-muted-foreground pointer-events-none" />
            <Input
              type="search"
              placeholder="Search projects by name, description, repo..."
              value={search}
              onChange={(e) => handleSearchChange(e.target.value)}
              className="pl-8 pr-8 h-8 text-xs bg-background border-border placeholder:text-muted-foreground"
            />
            {search && (
              <button
                type="button"
                onClick={() => handleSearchChange("")}
                className="absolute right-2 top-2 text-muted-foreground hover:text-foreground p-0.5 rounded cursor-pointer"
                title="Clear search"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>

          {/* Provider Filter Select */}
          <Select value={providerFilter} onValueChange={handleProviderChange}>
            <SelectTrigger className="h-8 text-xs w-[160px] shrink-0">
              <Filter className="size-3.5 text-muted-foreground shrink-0" />
              <SelectValue placeholder="Provider" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL" className="text-xs">All Providers</SelectItem>
              <SelectItem value="github" className="text-xs">GitHub</SelectItem>
              <SelectItem value="zyte" className="text-xs">Zyte Cloud</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* Sort Select */}
        <div className="flex items-center gap-2 shrink-0">
          <Select value={sortBy} onValueChange={handleSortChange}>
            <SelectTrigger className="h-8 text-xs w-[160px] shrink-0">
              <ArrowUpDown className="size-3.5 text-muted-foreground shrink-0" />
              <SelectValue placeholder="Sort by" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="newest" className="text-xs">Newest First</SelectItem>
              <SelectItem value="oldest" className="text-xs">Oldest First</SelectItem>
              <SelectItem value="name" className="text-xs">Name (A-Z)</SelectItem>
              <SelectItem value="runs" className="text-xs">Most Runs</SelectItem>
              <SelectItem value="spiders" className="text-xs">Most Spiders</SelectItem>
            </SelectContent>
          </Select>

          {hasActiveFilters && (
            <Button
              variant="ghost"
              size="xs"
              onClick={handleClearFilters}
              className="h-8 px-2 text-xs text-muted-foreground hover:text-foreground cursor-pointer"
            >
              Reset
            </Button>
          )}
        </div>
      </div>

      {/* Projects Grid or Empty Filtered State */}
      {sorted.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-center rounded-md border border-dashed border-border p-8 bg-muted/5">
          <Search className="size-8 text-muted-foreground/40 mb-2.5" />
          <h4 className="text-sm font-semibold text-foreground">No matching projects found</h4>
          <p className="text-xs text-muted-foreground mt-1 max-w-sm">
            No projects match your search criteria. Try adjusting your search query or provider filter.
          </p>
          <Button
            variant="outline"
            size="xs"
            onClick={handleClearFilters}
            className="mt-4 cursor-pointer text-xs"
          >
            Clear Filters
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {pagedProjects.map((project) => (
            <ProjectCard key={project.id} project={project} />
          ))}
        </div>
      )}

      {/* Pagination Controls */}
      {sorted.length > 0 && (
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2">
          <div className="flex items-center gap-2 text-xs text-muted-foreground font-mono">
            <span>
              Showing {start + 1}-{Math.min(start + pageSize, sorted.length)} of {sorted.length} projects
            </span>
            <div className="flex items-center gap-1.5 ml-2">
              <span className="hidden sm:inline font-sans text-xs">per page:</span>
              <Select value={String(pageSize)} onValueChange={handlePageSizeChange}>
                <SelectTrigger className="text-xs h-7 w-[76px] font-mono">
                  <SelectValue placeholder={String(pageSize)} />
                </SelectTrigger>
                <SelectContent>
                  {PAGE_SIZE_OPTIONS.map((opt) => (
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
                size="icon-xs"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={safePage <= 1}
                className="cursor-pointer size-7"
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
                size="icon-xs"
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={safePage >= totalPages}
                className="cursor-pointer size-7"
                aria-label="Next page"
              >
                <ChevronRight className="size-3.5" />
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
