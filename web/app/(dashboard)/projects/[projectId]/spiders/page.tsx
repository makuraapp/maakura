import { notFound } from "next/navigation"
import { Bug } from "lucide-react"

import { getProjectById } from "@/features/projects/queries/get-projects"
import { getSpidersByProject } from "@/features/spiders/queries/get-spiders"
import { getDeploymentsByProject } from "@/features/deployments/queries/get-deployments"
import { getStoragesByProject } from "@/features/storage/queries/get-storages"
import { getSchedulesByProject } from "@/features/schedules/queries/get-schedules"
import { ProjectHeader } from "@/features/projects/components/project-header"
import { ProjectTabs } from "@/features/projects/components/project-tabs"
import { SpiderCard } from "@/features/spiders/components/spider-card"
import { CreateSpiderDialog } from "@/features/spiders/components/create-spider-dialog"
import { RunSpiderDialog } from "@/features/runs/components/run-spider-dialog"
import { EmptyState } from "@/components/shared/empty-state"

export const dynamic = "force-dynamic"

interface SpidersListPageProps {
  params: Promise<{ projectId: string }>
}

export default async function SpidersListPage({ params }: SpidersListPageProps) {
  const { projectId } = await params

  const [project, spiders, deployments, storages, schedules] = await Promise.all([
    getProjectById(projectId),
    getSpidersByProject(projectId),
    getDeploymentsByProject(projectId),
    getStoragesByProject(projectId),
    getSchedulesByProject(projectId),
  ])

  if (!project) {
    notFound()
  }

  return (
    <div className="space-y-6 w-full">
      <ProjectHeader
        project={project}
        actionSlot={
          <div className="flex items-center gap-2">
            <CreateSpiderDialog
              projectId={projectId}
              githubRepositoryId={project.githubRepositoryId}
              branch={project.branch}
              triggerVariant="outline"
            />
            <RunSpiderDialog
              projectId={projectId}
              deployments={deployments}
              crawlers={spiders}
              storages={storages}
            />
          </div>
        }
      />

      <ProjectTabs projectId={projectId} spidersCount={spiders.length} />

      {/* Spiders Grid */}
      {spiders.length === 0 ? (
        <EmptyState
          icon={Bug}
          title="No spiders registered yet"
          description="Spiders are the actual scrapers that extract data inside this project."
          action={
            <CreateSpiderDialog
              projectId={projectId}
              githubRepositoryId={project.githubRepositoryId}
              branch={project.branch}
            />
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {spiders.map((spider) => (
            <SpiderCard key={spider.id} spider={spider} projectId={projectId} />
          ))}
        </div>
      )}
    </div>
  )
}
