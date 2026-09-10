import { NextRequest, NextResponse } from "next/server"
import crypto from "crypto"
import { SettingsService } from "@/lib/settings"
import { db } from "@/lib/prisma"
import { syncInstallationRepositoriesForAnyApp } from "@/lib/github/app-auth"
import { getAffectedCrawlersForRepository } from "@/lib/github/diff-detector"
import { notifyDeploymentEvent } from "@/lib/notifications/dispatcher"

/**
 * Verify GitHub Webhook HMAC SHA256 Signature
 */
export function verifySignature(payload: string, signatureHeader: string | null, secret: string): boolean {
  if (!signatureHeader || !secret) return false
  const parts = signatureHeader.split("=")
  if (parts.length !== 2 || parts[0] !== "sha256") return false

  const expectedSignature = parts[1]
  const hmac = crypto.createHmac("sha256", secret)
  const calculatedSignature = hmac.update(payload).digest("hex")

  try {
    return crypto.timingSafeEqual(
      Buffer.from(expectedSignature, "hex"),
      Buffer.from(calculatedSignature, "hex")
    )
  } catch {
    return false
  }
}

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.text()
    const signature = req.headers.get("x-hub-signature-256")
    const event = req.headers.get("x-github-event")

    const webhookSecret = await SettingsService.get("GITHUB_WEBHOOK_SECRET")

    // 1. Signature Verification
    if (webhookSecret) {
      const isValid = verifySignature(rawBody, signature, webhookSecret)
      if (!isValid) {
        return NextResponse.json(
          { error: { code: "INVALID_SIGNATURE", message: "Webhook HMAC SHA256 signature verification failed." } },
          { status: 401 }
        )
      }
    }

    let payload: any
    try {
      payload = JSON.parse(rawBody)
    } catch {
      return NextResponse.json(
        { error: { code: "INVALID_JSON", message: "Failed to parse JSON webhook payload." } },
        { status: 400 }
      )
    }

    // 2. Handle Installation Events
    if (event === "installation" || event === "installation_repositories") {
      const installationId = payload.installation?.id
      if (installationId) {
        await syncInstallationRepositoriesForAnyApp(installationId)
        return NextResponse.json({
          success: true,
          message: `Synced repositories for installation ${installationId}`,
        })
      }
    }

    // 3. Handle Push Events
    if (event === "push") {
      const githubRepoId = payload.repository?.id
      if (!githubRepoId) {
        return NextResponse.json({ success: true, message: "No repository information in push event" })
      }

      // Check if repository exists in DB
      const repoRows = (await db.sql`
        SELECT id, full_name, owner, name, default_branch 
        FROM github_repositories 
        WHERE github_id = ${githubRepoId}::bigint 
        LIMIT 1
      `) as any[]

      if (repoRows.length === 0) {
        return NextResponse.json({ success: true, message: "Repository is not registered in MAAKURA" })
      }

      const repo = repoRows[0]
      const ref = payload.ref || ""
      const branch = ref.replace("refs/heads/", "")
      const headCommit = payload.head_commit?.id || payload.after || "head"
      const commitShort = headCommit.length > 7 ? headCommit.slice(0, 7) : headCommit
      const commitMessage = payload.head_commit?.message || "Automated push build"
      const pusherName = payload.pusher?.name || payload.sender?.login || "github"

      // Aggregate changed files across pushed commits
      const changedFilesSet = new Set<string>()
      if (Array.isArray(payload.commits)) {
        for (const commit of payload.commits) {
          if (Array.isArray(commit.added)) commit.added.forEach((f: string) => changedFilesSet.add(f))
          if (Array.isArray(commit.modified)) commit.modified.forEach((f: string) => changedFilesSet.add(f))
          if (Array.isArray(commit.removed)) commit.removed.forEach((f: string) => changedFilesSet.add(f))
        }
      }

      if (payload.head_commit) {
        if (Array.isArray(payload.head_commit.added)) payload.head_commit.added.forEach((f: string) => changedFilesSet.add(f))
        if (Array.isArray(payload.head_commit.modified)) payload.head_commit.modified.forEach((f: string) => changedFilesSet.add(f))
        if (Array.isArray(payload.head_commit.removed)) payload.head_commit.removed.forEach((f: string) => changedFilesSet.add(f))
      }

      const changedFiles = Array.from(changedFilesSet)

      // Run diff analysis to find affected crawlers
      const analysis = await getAffectedCrawlersForRepository(repo.id, changedFiles)

      // Get container registry settings
      const config = await SettingsService.getAll()
      const registry = config.containerRegistry || "docker.io"
      const namespace = config.containerImageNamespace || repo.owner.toLowerCase()

      const queuedDeployments: any[] = []

      // For each affected target, verify branch and enqueue a deployment job
      for (const target of analysis.targets) {
        // Query project branch to ensure matching branch
        const projRows = (await db.sql`
          SELECT branch, auto_deploy FROM projects WHERE id = ${target.projectId}::uuid LIMIT 1
        `) as any[]

        if (projRows.length === 0) continue
        const project = projRows[0]

        // 1. Check if push matches project's configured branch
        if (project.branch && project.branch !== branch) {
          continue
        }

        // 2. Check if autoDeploy is enabled
        if (!project.auto_deploy) {
          continue
        }

        // 3. Idempotency check: don't create duplicate deployments for the exact same project + commit SHA
        const existingDeployments = (await db.sql`
          SELECT id, status FROM deployments
          WHERE project_id = ${target.projectId}::uuid 
            AND git_commit = ${headCommit}
            AND status IN ('QUEUED', 'CLONING', 'BUILDING', 'STORING', 'READY')
          LIMIT 1
        `) as any[]

        if (existingDeployments.length > 0) {
          continue // Already queued or built for this exact commit
        }

        // 4. Cancel older queued unstarted deployments for this project
        await db.sql`
          UPDATE deployments
          SET status = 'CANCELLED', error = 'Superseded by newer commit deployment', updated_at = NOW()
          WHERE project_id = ${target.projectId}::uuid AND status = 'QUEUED'
        `

        // 5. Generate deterministic image tag
        const imageName = `${registry === "docker.io" ? "" : registry + "/"}${namespace}/platform-crawler:${target.spiderName}-${commitShort}`
        const deploymentId = crypto.randomUUID()

        const metadata = {
          crawlerName: target.crawlerName,
          spiderName: target.spiderName,
          crawlerPath: target.crawlerPath,
          repository: repo.full_name,
          commitMessage,
          pusher: pusherName,
          changedFiles,
          queuedAt: new Date().toISOString(),
        }

        await db.sql`
          INSERT INTO deployments (
            id,
            project_id,
            crawler_id,
            image,
            git_commit,
            git_branch,
            status,
            build_logs,
            metadata,
            created_at,
            updated_at
          ) VALUES (
            ${deploymentId}::uuid,
            ${target.projectId}::uuid,
            ${target.crawlerId}::uuid,
            ${imageName},
            ${headCommit},
            ${branch},
            'QUEUED',
            ${`[${new Date().toISOString()}] Deployment queued for worker build...\n`},
            ${JSON.stringify(metadata)}::jsonb,
            NOW(),
            NOW()
          )
        `

        queuedDeployments.push({
          deploymentId,
          projectName: target.projectName,
          crawlerName: target.crawlerName,
          spiderName: target.spiderName,
          image: imageName,
        })

        notifyDeploymentEvent(deploymentId, "deployment_queued").catch((err) =>
          console.error(`[Notification] Failed to dispatch deployment_queued for ${deploymentId}:`, err)
        )
      }

      return NextResponse.json({
        success: true,
        repository: repo.full_name,
        branch,
        commit: headCommit,
        affectedAll: analysis.affectedAll,
        affectedPaths: analysis.affectedCrawlerPaths,
        queuedDeployments,
        message: `Processed push webhook. Enqueued ${queuedDeployments.length} automated deployment builds for worker.`,
      })
    }

    return NextResponse.json({ success: true, message: `Ignored GitHub event: ${event}` })
  } catch (error: any) {
    console.error("Error processing GitHub webhook:", error)
    return NextResponse.json(
      { error: { code: "WEBHOOK_ERROR", message: error.message || "Failed to process webhook" } },
      { status: 500 }
    )
  }
}
