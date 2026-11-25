"use client"

import { notFound } from "next/navigation"
import { useEffect, useState } from "react"
import { Loader2 } from "lucide-react"
import { DeploymentDetailsView } from "@/features/deployments/components/deployment-details-view"
import { useBreadcrumbs } from "@/components/layout/breadcrumb-context"
import type { Deployment } from "@/features/deployments/types"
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

export default function DeploymentDetailPage({
  params,
}: {
  params: Promise<{ projectId: string; deploymentId: string }>
}) {
  const [project, setProject] = useState<Project | null>(null)
  const [deployment, setDeployment] = useState<Deployment | null>(null)
  const [spiders, setSpiders] = useState<Spider[]>([])
  const [storages, setStorages] = useState<Storage[]>([])
  const [runs, setRuns] = useState<CrawlRun[]>([])
  const [loading, setLoading] = useState(true)
  const { setTitle } = useBreadcrumbs()

  useEffect(() => {
    async function fetchData() {
      const { projectId, deploymentId } = await params
      try {
        const [projectRes, deploymentRes, spidersRes, storagesRes, runsRes] = await Promise.all([
          fetch(`/api/projects/${projectId}`),
          fetch(`/api/deployments/${deploymentId}`),
          fetch(`/api/projects/${projectId}/spiders`),
          fetch(`/api/projects/${projectId}/storages`),
          fetch(`/api/runs?deploymentId=${deploymentId}&limit=10`),
        ])

        const [projectData, deploymentData, spidersData, storagesData, runsData] = await Promise.all([
          projectRes.json(),
          deploymentRes.json(),
          spidersRes.json(),
          storagesRes.json(),
          runsRes.ok ? runsRes.json() : { data: [] },
        ])

        setProject(projectData.data)
        setDeployment(deploymentData.data)
        if (deploymentData?.data) {
          const d = deploymentData.data
          const label = d.version
            ? (String(d.version).startsWith("v") || String(d.version).startsWith("V") ? String(d.version) : `v${d.version}`)
            : d.image
          document.title = `${label} - Deployments - Maakura`
          setTitle(deploymentId, label)
        }
        setSpiders(spidersData.data || [])
        setStorages(storagesData.data || [])
        setRuns(runsData.data || [])
      } catch (error) {
        console.error("Failed to fetch deployment details:", error)
      } finally {
        setLoading(false)
      }
    }
    fetchData()
  }, [params])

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

  return (
    <DeploymentDetailsView
      initialDeployment={deployment}
      project={project}
      spiders={spiders}
      storages={storages}
      initialRuns={runs}
    />
  )
}