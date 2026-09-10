"use client"

import { notFound } from "next/navigation"
import { useEffect, useState } from "react"
import Link from "next/link"
import {
  ArrowLeft,
  Layers,
  GitCommit,
  GitBranch,
  Clock,
  CheckCircle2,
  XCircle,
  Loader2,
  Hash,
  FileCode,
  Calendar,
  Shield,
  ExternalLink,
  PlayCircle,
  Bug,
} from "lucide-react"

import { RunSpiderDialog } from "@/features/runs/components/run-spider-dialog"
import { RetryDeploymentButton } from "@/features/deployments/components/retry-deployment-button"
import { DeploymentBuildLogs } from "@/features/deployments/components/deployment-build-logs"
import { CopyButton } from "@/components/shared/copy-button"
import { Breadcrumbs } from "@/components/shared/breadcrumbs"
import { headerBanner, pageTitle, sectionLabel, cardPanel } from "@/lib/ui-classes"
import { getStatusPillStyle } from "@/lib/status-styles"
import { cn } from "@/lib/utils"
import { Badge } from "@/components/ui/badge"
import { RelativeTime } from "@/components/shared/relative-time"
import { formatDate, formatRelativeTime, truncateId } from "@/lib/utils"

interface Deployment {
  id: string
  projectId: string
  crawlerId: string | null
  crawlerName: string | null
  spiderName: string | null
  image: string
  imageDigest: string | null
  gitCommit: string | null
  gitBranch: string | null
  status: string
  buildLogs: string | null
  error: string | null
  metadata: Record<string, unknown>
  buildStartedAt: string | null
  buildFinishedAt: string | null
  createdAt: string
  updatedAt: string
  runsCount: number
  version?: string
  versionSeq?: number
  isLatest?: boolean
}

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
  createdAt: string
  updatedAt: string
  runsCount: number
  itemsCount: number
  successRate: number | null
  latestDeployment: {
    id: string
    projectId: string
    image: string
    imageDigest: string | null
    gitCommit: string | null
    gitBranch: string | null
    status: string
    metadata: Record<string, unknown>
    createdAt: string
  } | null
  schedule: {
    id: string
    projectId: string
    spiderName: string
    name: string
    cron: string
    timezone: string
    spiderArgs: Record<string, unknown>
    maxRetries: number
    timeoutSeconds: number | null
    misfirePolicy: string
    enabled: boolean
    nextRunAt: string
    lastRunAt: string | null
    createdAt: string
    updatedAt: string
  } | null
  lastRun: {
    id: string
    projectId: string
    deploymentId: string
    spiderName: string
    status: string
    containerId: string | null
    workerId: string | null
    startedAt: string | null
    finishedAt: string | null
    exitCode: number | null
    error: string | null
    retryCount: number
    maxRetries: number
    timeoutSeconds: number | null
    itemCount: number
    resourceLimits: Record<string, unknown>
    proxyConfig: Record<string, unknown> | null
    spiderArgs: Record<string, unknown>
    createdAt: string
    updatedAt: string
  } | null
}

interface Storage {
  id: string
  name: string
  type: string
  config: Record<string, unknown>
  credentials: Record<string, unknown> | null
  enabled: boolean
  isDefault: boolean
  createdAt: string
  updatedAt: string
}

function formatDuration(startedAt?: string | null, finishedAt?: string | null): string {
  if (!startedAt) return "—"
  const start = new Date(startedAt).getTime()
  const end = finishedAt ? new Date(finishedAt).getTime() : Date.now()
  const sec = Math.max(0, Math.floor((end - start) / 1000))
  if (sec < 60) return `${sec}s`
  const min = Math.floor(sec / 60)
  const remSec = sec % 60
  return `${min}m ${remSec}s`
}

export default function DeploymentDetailPage({ params }: { params: Promise<{ projectId: string; deploymentId: string }> }) {
  const [project, setProject] = useState<Project | null>(null)
  const [deployment, setDeployment] = useState<Deployment | null>(null)
  const [spiders, setSpiders] = useState<Spider[]>([])
  const [storages, setStorages] = useState<Storage[]>([])
  const [loading, setLoading] = useState(true)

  const BUILDING_STATUSES = ["QUEUED", "CLONING", "BUILDING", "STORING"]

  // Fetch initial data
  useEffect(() => {
    async function fetchData() {
      const { projectId, deploymentId } = await params
      try {
        const [projectRes, deploymentRes, spidersRes, storagesRes] = await Promise.all([
          fetch(`/api/projects/${projectId}`),
          fetch(`/api/deployments/${deploymentId}`),
          fetch(`/api/projects/${projectId}/spiders`),
          fetch(`/api/projects/${projectId}/storages`),
        ])

        const [projectData, deploymentData, spidersData, storagesData] = await Promise.all([
          projectRes.json(),
          deploymentRes.json(),
          spidersRes.json(),
          storagesRes.json(),
        ])

        setProject(projectData.data)
        setDeployment(deploymentData.data)
        setSpiders(spidersData.data || [])
        setStorages(storagesData.data || [])
      } catch (error) {
        console.error("Failed to fetch data:", error)
      } finally {
        setLoading(false)
      }
    }
    fetchData()
  }, [params])

  // Poll deployment status while a build is in-flight so status/errors/actions
  // update automatically without a manual page refresh.
  useEffect(() => {
    if (!deployment || !BUILDING_STATUSES.includes(deployment.status)) return

    const timer = setInterval(async () => {
      const res = await fetch(`/api/deployments/${deployment.id}`)
      const data = await res.json()
      if (data?.data) {
        setDeployment(data.data)
        if (!BUILDING_STATUSES.includes(data.data.status)) {
          clearInterval(timer)
        }
      }
    }, 4000)

    return () => clearInterval(timer)
  }, [deployment?.status, deployment?.id])

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="size-8 animate-spin text-primary" />
      </div>
    )
  }

  if (!project || !deployment) {
    notFound()
  }

  const isReady = deployment.status === "READY"
  const isBuilding = ["QUEUED", "CLONING", "BUILDING", "STORING"].includes(deployment.status)
  const isFailed = deployment.status === "FAILED"
  const isCancelled = deployment.status === "CANCELLED"

  const changedFiles: string[] = (deployment.metadata?.changedFiles as string[]) || []
  const commitMessage: string = (deployment.metadata?.commitMessage as string) || ""
  const pusher: string = (deployment.metadata?.pusher as string) || ""

  return (
    <div className="space-y-6 w-full">
      {/* Header Summary */}
      <div className={headerBanner}>
        <div className="space-y-1.5">

          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              href={`/projects/${deployment.projectId}`}
              className="inline-flex items-center text-xs text-muted-foreground hover:text-foreground font-medium transition-colors cursor-pointer rounded hover:bg-muted/50"
            >
              <ArrowLeft className="size-4" />
            </Link>
            <h1 className={cn(pageTitle, "flex items-center gap-2")}>
              <Layers className="size-5 text-primary" />
              <span>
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
                <Loader2 className="size-3 animate-spin" />
              ) : isReady ? (
                <CheckCircle2 className="size-3" />
              ) : isFailed ? (
                <XCircle className="size-3" />
              ) : null}
              <span>{deployment.status}</span>
            </Badge>
          </div>

          <p className="text-xs text-muted-foreground font-mono">
            ID: <span className="text-foreground font-semibold">{deployment.id}</span>
            <CopyButton value={deployment.id} label="Deployment ID copied" />
          </p>
        </div>

        {/* Action Button */}
        {isReady ? (
          <div className="flex flex-wrap items-center gap-2">
            <RunSpiderDialog
              projectId={project.id}
              deployments={[deployment]}
              crawlers={spiders}
              storages={storages}
            />
          </div>
        ) : (
          (isFailed || isBuilding) && (
            <div>
              <RetryDeploymentButton deploymentId={deployment.id} projectId={project.id} />
            </div>
          )
        )}
      </div>

      {/* Error Alert if any */}
      {deployment.error && (
        <div className="p-4 rounded-sm border border-destructive/30 bg-destructive/10 text-destructive text-xs space-y-1">
          <div className="flex items-center gap-2 font-semibold text-sm">
            <XCircle className="size-4" />
            <span>Build Failure Error</span>
          </div>
          <pre className="font-mono text-xs whitespace-pre-wrap mt-1 leading-relaxed opacity-90">
            {deployment.error}
          </pre>
        </div>
      )}

      {/* Grid: Details & Changed Files */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* Metadata Details Card */}
        <div className={cn(cardPanel, "md:col-span-1 p-5 space-y-4")}>
          <h3 className={sectionLabel}>
            Deployment Specs
          </h3>

          <div className="space-y-3 text-xs">
            <div>
              <span className="text-muted-foreground block mb-0.5">Docker Image:</span>
              <div className="flex items-center gap-1 font-mono text-foreground font-semibold break-all">
                <span>{deployment.image}</span>
                <CopyButton value={deployment.image} label="Image copied" />
              </div>
            </div>

            {deployment.imageDigest && (
              <div>
                <span className="text-muted-foreground block mb-0.5">Image Digest:</span>
                <div className="flex items-center gap-1 font-mono text-muted-foreground break-all">
                  <Hash className="size-3 text-primary shrink-0" />
                  <span>{truncateId(deployment.imageDigest, 28)}</span>
                  <CopyButton value={deployment.imageDigest} label="Digest copied" />
                </div>
              </div>
            )}

            <div>
              <span className="text-muted-foreground block mb-0.5">Git Commit:</span>
              {deployment.gitCommit ? (
                <div className="flex items-center gap-1.5 font-mono text-foreground font-semibold">
                  <GitCommit className="size-3.5 text-primary" />
                  <span>{deployment.gitCommit.slice(0, 10)}</span>
                  <CopyButton value={deployment.gitCommit} label="Commit SHA copied" />
                </div>
              ) : (
                <span className="text-muted-foreground">Manual build (no commit)</span>
              )}
            </div>

            {deployment.gitBranch && (
              <div>
                <span className="text-muted-foreground block mb-0.5">Branch:</span>
                <div className="flex items-center gap-1 font-mono text-foreground">
                  <GitBranch className="size-3.5 text-primary" />
                  <span>{deployment.gitBranch}</span>
                </div>
              </div>
            )}

            {commitMessage && (
              <div>
                <span className="text-muted-foreground block mb-0.5">Commit Message:</span>
                <p className="text-foreground italic">{commitMessage}</p>
              </div>
            )}

            {pusher && (
              <div>
                <span className="text-muted-foreground block mb-0.5">Pushed By:</span>
                <span className="text-foreground font-medium">{pusher}</span>
              </div>
            )}

            <div className="pt-2 border-t border-border space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Build Duration:</span>
                <span
                  className="font-mono font-semibold text-foreground"
                  suppressHydrationWarning
                >
                  {formatDuration(deployment.buildStartedAt || deployment.createdAt, deployment.buildFinishedAt)}
                </span>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Triggered:</span>
                <RelativeTime date={deployment.createdAt} className="text-muted-foreground" />
              </div>

              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Crawl Runs Used:</span>
                <span className="font-mono font-bold text-foreground">{deployment.runsCount ?? 0}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Build Logs Terminal & Changed Files */}
        <div className="md:col-span-2 space-y-6">
          {/* Changed Files */}
          {changedFiles.length > 0 && (
            <div className={cn(cardPanel, "p-5 space-y-3")}>
              <h3 className={cn(sectionLabel, "flex items-center gap-2")}>
                <FileCode className="size-3.5 text-primary" />
                <span>Changed Files in Push ({changedFiles.length})</span>
              </h3>
              <div className="max-h-36 overflow-y-auto space-y-1 font-mono text-xs rounded-md bg-muted/30 p-2.5 border border-border">
                {changedFiles.map((file, idx) => (
                  <div key={idx} className="text-muted-foreground hover:text-foreground truncate">
                    • {file}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Build Logs Terminal */}
          <DeploymentBuildLogs
            deploymentId={deployment.id}
            projectId={project.id}
            initialLogs={deployment.buildLogs}
            initialStatus={deployment.status}
            maxHeight="max-h-[500px]"
            hideViewLink
            onStatusComplete={(status) =>
              setDeployment((prev) => (prev ? { ...prev, status } : prev))
            }
          />
        </div>
      </div>
    </div>
  )
}