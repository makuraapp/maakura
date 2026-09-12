import { NextRequest, NextResponse } from "next/server"
import { db } from "@/lib/prisma"
import { DockerImageService } from "@/lib/services/docker-image-service"

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params

    const deployments = await db.sql<{ id: string; image: string; image_digest: string | null }>`
      SELECT id, image, image_digest
      FROM deployments
      WHERE project_id = ${id}::uuid
      ORDER BY created_at DESC
      LIMIT 50
    `

    const checkResults = await DockerImageService.checkDeployments(
      deployments.map((d) => ({
        id: d.id,
        image: d.image,
        imageDigest: d.image_digest,
      }))
    )

    return NextResponse.json({
      success: true,
      data: checkResults,
    })
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err.message || "Failed to check deployment images" },
      { status: 500 }
    )
  }
}
