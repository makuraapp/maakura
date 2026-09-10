import { notFound, redirect } from "next/navigation"
import { auth } from "@/auth"
import { db } from "@/lib/prisma"
import { getRunById } from "@/features/runs/queries/get-runs"
import { RunDetailsView } from "@/features/runs/components/run-details-view"

export const dynamic = "force-dynamic"

interface RunDetailsPageProps {
  params: Promise<{ runId: string }>
}

export default async function RunDetailsPage({ params }: RunDetailsPageProps) {
  const { runId } = await params
  const session = await auth()
  if (!session?.user?.id) redirect("/login")

  const run = await getRunById(runId)

  if (!run) {
    notFound()
  }

  const crawler = await db.sql<{ id: string }>`
    SELECT id FROM crawlers 
    WHERE project_id = ${run.projectId}::uuid AND spider_name = ${run.spiderName}
    LIMIT 1
  `
  const backHref = crawler[0] 
    ? `/projects/${run.projectId}/spiders/${crawler[0].id}`
    : `/projects/${run.projectId}`

  return <RunDetailsView initialRun={run} backHref={backHref} />
}
