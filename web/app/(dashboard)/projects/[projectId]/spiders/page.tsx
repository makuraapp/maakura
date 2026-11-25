import { notFound } from "next/navigation"
import { Bug } from "lucide-react"

import { getProjectById } from "@/features/projects/queries/get-projects"
import { getSpidersByProject } from "@/features/spiders/queries/get-spiders"
import { ProjectHeader } from "@/features/projects/components/project-header"
import { ProjectTabs } from "@/features/projects/components/project-tabs"
import { SpidersList } from "@/features/spiders/components/spiders-list"
import { CreateSpiderDialog } from "@/features/spiders/components/create-spider-dialog"

export const dynamic = "force-dynamic"

interface SpidersListPageProps {
  params: Promise<{ projectId: string }>
}

export async function generateMetadata({ params }: SpidersListPageProps) {
  const { projectId } = await params
  const project = await getProjectById(projectId)
  return {
    title: project ? `Spiders - ${project.name}` : "Spiders",
  }
}

export default async function SpidersListPage({ params }: SpidersListPageProps) {
  const { projectId } = await params

  const [project, spiders] = await Promise.all([
    getProjectById(projectId),
    getSpidersByProject(projectId),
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
              triggerVariant="default"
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
