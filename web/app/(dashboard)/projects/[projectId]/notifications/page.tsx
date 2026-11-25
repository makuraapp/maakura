import { redirect } from "next/navigation"

interface ProjectNotificationsPageProps {
  params: Promise<{ projectId: string }>
}

export default async function ProjectNotificationsRedirect({ params }: ProjectNotificationsPageProps) {
  const { projectId } = await params
  redirect(`/projects/${projectId}/spiders`)
}
