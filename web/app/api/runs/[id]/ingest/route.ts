import crypto from "crypto"
import { NextRequest, NextResponse } from "next/server"
import { db } from "@/lib/prisma"

export const dynamic = "force-dynamic"

function getIngestSecret(): string {
  return (
    process.env.ENCRYPTION_KEY ||
    process.env.NEXTAUTH_SECRET ||
    process.env.SECRET_KEY ||
    "maakura-default-secure-secret-key-32b"
  )
}

function verifyIngestToken(runId: string, token: string | null): boolean {
  if (!token) return false
  const expected = crypto
    .createHmac("sha256", getIngestSecret())
    .update(`run-ingest:${runId}`)
    .digest("hex")
  try {
    return crypto.timingSafeEqual(Buffer.from(token), Buffer.from(expected))
  } catch {
    return false
  }
}

interface RouteParams {
  params: Promise<{ id: string }>
}

/**
 * Receives batched items, logs, request telemetry, and stats from remote
 * cloud containers (AWS ECS Fargate / Google Cloud Run Jobs).
 */
export async function POST(req: NextRequest, { params }: RouteParams) {
  try {
    const { id: runId } = await params
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    if (!uuidRegex.test(runId)) {
      return NextResponse.json({ error: "Invalid run ID" }, { status: 400 })
    }

    const token =
      req.headers.get("x-platform-ingest-token") ||
      req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ||
      null

    if (!verifyIngestToken(runId, token)) {
      return NextResponse.json({ error: "Invalid ingest token" }, { status: 401 })
    }

    const body = await req.json()
    let itemsInserted = 0
    let logsInserted = 0

    // 1. Ingest scraped items
    if (Array.isArray(body.items) && body.items.length > 0) {
      for (const item of body.items) {
        if (item && typeof item === "object") {
          await db.sql`
            INSERT INTO crawl_items (run_id, item, created_at)
            VALUES (${runId}::uuid, ${JSON.stringify(item)}::jsonb, NOW())
          `
          itemsInserted++
        }
      }
      if (itemsInserted > 0) {
        await db.sql`
          UPDATE crawl_runs
          SET item_count = COALESCE(item_count, 0) + ${itemsInserted}, updated_at = NOW()
          WHERE id = ${runId}::uuid
        `
      }
    }

    // 2. Ingest log lines
    if (Array.isArray(body.logs) && body.logs.length > 0) {
      for (const entry of body.logs) {
        const stream = typeof entry === "object" && entry?.stream ? String(entry.stream) : "stdout"
        const message = typeof entry === "string" ? entry : String(entry?.message || "")
        if (!message) continue
        await db.sql`
          INSERT INTO crawl_logs (run_id, stream, message, timestamp)
          VALUES (${runId}::uuid, ${stream}, ${message}, NOW())
        `
        logsInserted++
      }
    }

    // 3. Ingest stats snapshot
    if (body.stats && typeof body.stats === "object") {
      const statId = crypto.randomUUID()
      await db.sql`
        INSERT INTO crawl_stats (id, run_id, stats, created_at, updated_at)
        VALUES (${statId}::uuid, ${runId}::uuid, ${JSON.stringify(body.stats)}::jsonb, NOW(), NOW())
        ON CONFLICT (run_id)
        DO UPDATE SET stats = EXCLUDED.stats, updated_at = NOW()
      `
    }

    return NextResponse.json({
      success: true,
      itemsInserted,
      logsInserted,
    })
  } catch (err: any) {
    console.error("Remote ingest error:", err)
    return NextResponse.json(
      { error: err?.message || "Ingest failed" },
      { status: 500 }
    )
  }
}
