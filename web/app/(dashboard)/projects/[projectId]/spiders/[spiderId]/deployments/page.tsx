import { redirect } from "next/navigation"

interface RouteProps {
  params: Promise<{ projectId: string; spiderId: string }>
}

export default async function SpiderDeploymentsRedirect({ params }: RouteProps) {
  const { projectId, spiderId } = await params
  redirect(`/projects/${projectId}/spiders/${spiderId}?tab=deployments`)
}
