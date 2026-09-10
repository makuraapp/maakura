import { NextRequest, NextResponse } from "next/server"
import { db } from "@/lib/prisma"
import { hashDeployToken } from "@/lib/tokens"
import { DeploymentService } from "@/lib/services/deployment-service"
import { z } from "zod"

const ciDeploymentSchema = z.object({
  projectId: z.string().uuid("Invalid projectId format"),
  image: z.string().min(1, "Docker image reference is required"),
  imageDigest: z.string().optional().nullable(),
  gitCommit: z.string().optional().nullable(),
  gitBranch: z.string().optional().nullable(),
  repositoryUrl: z.string().optional().nullable(),
  status: z.string().optional(),
  metadata: z.record(z.string(), z.any()).optional(),
})

export async function POST(req: NextRequest) {
  try {
    // 1. Extract Bearer Authorization Token
    const authHeader = req.headers.get("authorization") || req.headers.get("Authorization")
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return NextResponse.json(
        {
          error: {
            code: "UNAUTHORIZED",
            message: "Missing or invalid Authorization header. Expected 'Authorization: Bearer <PROJECT_DEPLOY_TOKEN>'.",
          },
        },
        { status: 401 }
      )
    }

    const rawToken = authHeader.replace(/^Bearer\s+/i, "").trim()
    if (!rawToken) {
      return NextResponse.json(
        {
          error: {
            code: "UNAUTHORIZED",
            message: "Empty deployment token provided in Authorization header.",
          },
        },
        { status: 401 }
      )
    }

    // 2. Parse & Validate Payload
    let body: any
    try {
      body = await req.json()
    } catch {
      return NextResponse.json(
        {
          error: {
            code: "INVALID_JSON",
            message: "Failed to parse JSON request body.",
          },
        },
        { status: 400 }
      )
    }

    const parseResult = ciDeploymentSchema.safeParse(body)
    if (!parseResult.success) {
      return NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: "Invalid deployment payload",
            details: parseResult.error.flatten().fieldErrors,
          },
        },
        { status: 422 }
      )
    }

    const { projectId, image, imageDigest, gitCommit, gitBranch, repositoryUrl, status, metadata } =
      parseResult.data

    // 3. Authenticate Bearer Token Against Project
    const projectRows = await db.sql<{
      id: string
      name: string
      repository_url: string | null
      deploy_token_hash: string | null
    }>`
      SELECT id, name, repository_url, deploy_token_hash
      FROM projects
      WHERE id = ${projectId}::uuid
      LIMIT 1
    `

    if (projectRows.length === 0) {
      return NextResponse.json(
        {
          error: {
            code: "PROJECT_NOT_FOUND",
            message: `Project with ID "${projectId}" does not exist.`,
          },
        },
        { status: 404 }
      )
    }

    const project = projectRows[0]
    if (!project.deploy_token_hash) {
      return NextResponse.json(
        {
          error: {
            code: "DEPLOY_TOKEN_NOT_CONFIGURED",
            message: `Project "${project.name}" does not have an active deployment token configured. Generate one in Project Settings.`,
          },
        },
        { status: 403 }
      )
    }

    const computedHash = hashDeployToken(rawToken)
    if (computedHash !== project.deploy_token_hash) {
      return NextResponse.json(
        {
          error: {
            code: "INVALID_TOKEN",
            message: `Invalid deployment token for project "${project.name}". Ensure you are using the correct secret for this repository.`,
          },
        },
        { status: 403 }
      )
    }

    // 4. Create or Re-Use Deployment via DeploymentService
    const result = await DeploymentService.create({
      projectId,
      image,
      imageDigest: imageDigest || undefined,
      gitCommit: gitCommit || undefined,
      gitBranch: gitBranch || undefined,
      status: status || "READY",
      metadata: {
        ...(metadata || {}),
        source: metadata?.source || "github-actions",
        repositoryUrl: repositoryUrl || project.repository_url || null,
        registeredAt: new Date().toISOString(),
      },
    })

    return NextResponse.json(
      {
        success: true,
        isNew: result.isNew,
        deployment: result.deployment,
        message: result.isNew
          ? "Deployment registered successfully."
          : "Deployment already registered (idempotent response).",
      },
      { status: result.isNew ? 201 : 200 }
    )
  } catch (error: any) {
    console.error("Error in /api/integrations/deployments:", error)
    return NextResponse.json(
      {
        error: {
          code: "INTERNAL_ERROR",
          message: error.message || "An unexpected error occurred during deployment registration.",
        },
      },
      { status: 500 }
    )
  }
}
