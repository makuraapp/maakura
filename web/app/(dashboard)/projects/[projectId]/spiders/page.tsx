import { notFound } from "next/navigation"
import { Bug } from "lucide-react"

import { getProjectById } from "@/features/projects/queries/get-projects"
import { getSpidersByProject } from "@/features/spiders/queries/get-spiders"
import { getDeploymentsByProject } from "@/features/deployments/queries/get-deployments"
import { getStoragesByProject } from "@/features/storage/queries/get-storages"
import { getSchedulesByProject } from "@/features/schedules/queries/get-schedules"
import { ProjectHeader } from "@/features/projects/components/project-header"
import { ProjectTabs } from "@/features/projects/components/project-tabs"
import { SpidersList } from "@/features/spiders/components/spiders-list"
import { CreateSpiderDialog } from "@/features/spiders/components/create-spider-dialog"
import { RunSpiderDialog } from "@/features/runs/components/run-spider-dialog"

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

      {/* Spiders Grid with Search & Pagination */}
      <SpidersList
        spiders={spiders}
        projectId={projectId}
        emptyAction={
          <CreateSpiderDialog
            projectId={projectId}
            githubRepositoryId={project.githubRepositoryId}
            branch={project.branch}
          />
        }
      />
    </div>
  )
}
