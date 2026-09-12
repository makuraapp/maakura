"use client"

import { useState, useEffect, useMemo } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import {
  ArrowLeft,
  Layers,
  LayoutDashboard,
  FileText,
  CheckCircle2,
  XCircle,
  Loader2,
  RotateCw,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { CopyButton } from "@/components/shared/copy-button"
import { RelativeTime } from "@/components/shared/relative-time"
import { headerBanner, pageTitle } from "@/lib/ui-classes"
import { getStatusPillStyle } from "@/lib/status-styles"
import { cn } from "@/lib/utils"
import { DeploymentOverview } from "./deployment-overview"
import { DeploymentLogsTab, DeploymentLogsToolbar } from "./deployment-logs-tab"
import type { Deployment } from "../types"
import type { CrawlRun } from "@/features/runs/types"

interface Project {
  id: string
  name: string
}

interface Spider {
  id: string
  name: string
  spiderName: string
  path: string
  enabled: boolean
  runsCount: number
  itemsCount: number
}

interface Storage {
  id: string
  name: string
  type: string
  enabled: boolean
  isDefault: boolean
}

interface DeploymentDetailsViewProps {
  initialDeployment: Deployment
  project: Project
  spiders?: Spider[]
  storages?: Storage[]
  initialRuns?: CrawlRun[]
}

type DeploymentTabKey = "overview" | "logs"

const BUILDING_STATUSES = ["QUEUED", "CLONING", "BUILDING", "STORING", "VALIDATING"]

export function DeploymentDetailsView({
  initialDeployment,
  project,
  spiders = [],
  storages = [],
  initialRuns = [],
}: DeploymentDetailsViewProps) {
  const router = useRouter()
  const searchParams = useSearchParams()

  const tabParam = searchParams.get("tab") as DeploymentTabKey | null
  const activeTab: DeploymentTabKey = tabParam === "logs" ? "logs" : "overview"

  const [deployment, setDeployment] = useState<Deployment>(initialDeployment)
  const [runs, setRuns] = useState<CrawlRun[]>(initialRuns)
  const [logs, setLogs] = useState<string>(initialDeployment.buildLogs || "")
  const [isConnected, setIsConnected] = useState(false)

  // Log filter state
  const [search, setSearch] = useState("")
  const [levelFilter, setLevelFilter] = useState<"all" | "error" | "warn">("all")
  const [sortOrder, setSortOrder] = useState<"desc" | "asc">("desc")

  const isBuilding = BUILDING_STATUSES.includes(deployment.status)
  const isReady = deployment.status === "READY"
  const isFailed = deployment.status === "FAILED" || deployment.status === "CANCELLED"

  // Sync state if initial props update
  useEffect(() => {
    setDeployment(initialDeployment)
    if (initialDeployment.buildLogs) {
      setLogs(initialDeployment.buildLogs)
    }
  }, [initialDeployment])

  // Live SSE connection when build is in progress
  useEffect(() => {
    if (!isBuilding || !deployment.id) return

    const es = new EventSource(`/api/deployments/${deployment.id}/logs/stream`)

    es.onopen = () => setIsConnected(true)
    es.onerror = () => setIsConnected(false)

    es.addEventListener("logs", (event) => {
      let raw = event.data
      try {
        const payload = JSON.parse(event.data)
        if (typeof payload === "string") {
          raw = payload
        } else if (payload && typeof payload.logs === "string") {
          raw = payload.logs
          if (payload.status) {
            setDeployment((prev) => ({ ...prev, status: payload.status }))
          }
        }
      } catch {}
      setLogs(raw)
    })

    es.addEventListener("complete", (event) => {
      try {
        const { status } = JSON.parse(event.data)
        setDeployment((prev) => ({ ...prev, status }))
        if (!BUILDING_STATUSES.includes(status)) {
          es.close()
        }
      } catch {}
    })

    return () => {
      es.close()
      setIsConnected(false)
    }
  }, [deployment.id, isBuilding])

  // Poll deployment status while building as fallback
  useEffect(() => {
    if (!isBuilding || !deployment.id) return

    const timer = setInterval(async () => {
      try {
        const res = await fetch(`/api/deployments/${deployment.id}`)
        const data = await res.json()
        if (data?.data) {
          setDeployment(data.data)
          if (data.data.buildLogs) {
            setLogs(data.data.buildLogs)
          }
          if (!BUILDING_STATUSES.includes(data.data.status)) {
            clearInterval(timer)
          }
        }
      } catch (err) {
        console.warn("Error polling deployment status:", err)
      }
    }, 3500)

    return () => clearInterval(timer)
  }, [deployment.id, isBuilding])

  // Fetch runs for this deployment if not loaded
  useEffect(() => {
    async function fetchDeploymentRuns() {
      try {
        const res = await fetch(`/api/runs?deploymentId=${deployment.id}&limit=10`)
        if (res.ok) {
          const data = await res.json()
          if (data?.data) {
            setRuns(data.data)
          }
        }
      } catch (err) {
        console.warn("Failed to fetch runs for deployment:", err)
      }
    }
    fetchDeploymentRuns()
  }, [deployment.id])

  const handleTabChange = (v: string) => {
    const params = new URLSearchParams(searchParams.toString())
    if (v === "overview") {
      params.delete("tab")
    } else {
      params.set("tab", v)
    }
    const qs = params.toString()
    router.push(`/projects/${project.id}/deployments/${deployment.id}${qs ? `?${qs}` : ""}`)
  }

  const logLinesCount = useMemo(() => {
    if (!logs) return 0
    return logs.split("\n").length
  }, [logs])

  const isConstrainedHeight = activeTab === "logs"

  return (
    <div
      className={cn(
        "space-y-4 w-full",
        isConstrainedHeight && "h-[calc(100vh-6.5rem)] max-h-[calc(100vh-6.5rem)] overflow-hidden flex flex-col"
      )}
    >
      {/* 1. Header Banner */}
      <div className={cn(headerBanner, "shrink-0")}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <Link
                href={`/projects/${project.id}?tab=deployments`}
                className="inline-flex items-center text-xs text-muted-foreground hover:text-foreground font-medium transition-colors cursor-pointer rounded p-1 hover:bg-muted/50"
                title="Back to Deployments"
              >
                <ArrowLeft className="size-4" />
              </Link>

              <h1 className={cn(pageTitle, "flex items-center gap-2 truncate")}>
                <Layers className="size-5 text-primary shrink-0" />
                <span className="truncate">
                  {deployment.crawlerName || deployment.spiderName || "Deployment"}{" "}
                  <span className="font-mono">{deployment.version || ""}</span>
                </span>
              </h1>

              {deployment.isLatest && (
                <Badge variant="info">
                  Latest
                </Badge>
              )}

              <Badge
                variant="outline"
                className={cn(
                  "text-xs capitalize font-semibold px-2 py-0.5 gap-1.5",
                  getStatusPillStyle(deployment.status).bgClass,
                  getStatusPillStyle(deployment.status).textClass,
                  getStatusPillStyle(deployment.status).borderClass
                )}
              >
                {isBuilding ? (
                  <RotateCw className="size-3 shrink-0 animate-spin text-amber-500" />
                ) : isReady ? (
                  <CheckCircle2 className="size-3 shrink-0" />
                ) : isFailed ? (
                  <XCircle className="size-3 shrink-0" />
                ) : null}
                <span>{deployment.status}</span>
              </Badge>
            </div>

            <div className="flex items-center gap-2 text-xs text-muted-foreground font-mono">
              <span>
                ID: <span className="text-foreground font-semibold">{deployment.id.slice(0, 8)}</span>
              </span>
              <CopyButton value={deployment.id} label="Deployment ID copied" />
              <span>•</span>
              <RelativeTime date={deployment.createdAt} className="font-mono text-muted-foreground" />
            </div>
          </div>
        </div>
      </div>

      {/* 2. Main Tab Controls & Hoisted Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 shrink-0">
        <Tabs value={activeTab} onValueChange={handleTabChange}>
          <TabsList className="bg-muted/50 p-1 border border-border rounded-md h-9">
            <TabsTrigger value="overview" className="gap-1.5">
              <LayoutDashboard className="size-3.5" />
              <span>Overview</span>
            </TabsTrigger>
            <TabsTrigger value="logs" className="gap-1.5">
              <FileText className="size-3.5" />
              <span>Build Logs</span>
              {logLinesCount > 0 && (
                <span className="text-[11px] px-1.5 py-0.2 rounded-full font-mono bg-muted text-muted-foreground group-data-active/tab:bg-primary/20 group-data-active/tab:text-primary group-data-[state=active]/tab:bg-primary/20 group-data-[state=active]/tab:text-primary ml-1 transition-colors">
                  {logLinesCount}
                </span>
              )}
            </TabsTrigger>
          </TabsList>
        </Tabs>

        {/* Hoisted Tab-Level Toolbar for Logs */}
        {activeTab === "logs" && (
          <DeploymentLogsToolbar
            logs={logs}
            search={search}
            onSearchChange={setSearch}
            levelFilter={levelFilter}
            onLevelFilterChange={setLevelFilter}
            sortOrder={sortOrder}
            onToggleSortOrder={() => setSortOrder((prev) => (prev === "desc" ? "asc" : "desc"))}
            deploymentId={deployment.id}
            version={deployment.version}
            isBuilding={isBuilding}
            isConnected={isConnected}
          />
        )}
      </div>

      {/* 3. Tab Content Viewport */}
      {activeTab === "overview" && (
        <DeploymentOverview
          deployment={deployment}
          projectId={project.id}
          runs={runs}
          onSelectTab={handleTabChange}
        />
      )}

      {activeTab === "logs" && (
        <DeploymentLogsTab
          logs={logs}
          search={search}
          levelFilter={levelFilter}
          sortOrder={sortOrder}
          isBuilding={isBuilding}
        />
      )}
    </div>
  )
}
