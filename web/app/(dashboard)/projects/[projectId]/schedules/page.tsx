import { redirect } from "next/navigation"

interface SchedulesPageProps {
  params: Promise<{ projectId: string }>
}

export default async function ProjectSchedulesRedirect({ params }: SchedulesPageProps) {
  const { projectId } = await params
  redirect(`/projects/${projectId}/spiders`)
}
