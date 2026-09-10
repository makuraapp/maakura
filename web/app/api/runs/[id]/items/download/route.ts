import { NextRequest, NextResponse } from "next/server"
import { db } from "@/lib/prisma"
import { ZyteScrapyCloudClient } from "@/lib/zyte/client"
import { requireApiPermission } from "@/lib/api-auth"
import { Permissions } from "@/lib/rbac"

// Page size for batched fetching (both Zyte and DB). Kept small enough to
// avoid huge in-flight payloads while still being efficient.
const BATCH_SIZE = 1000

async function fetchAllItems(
  run: {
    provider: string
    external_job_id: string | null
  },
  runId: string
): Promise<Array<Record<string, any>>> {
  // If Zyte run, paginate through Zyte Storage until fewer than a page remains.
  if (run.provider === "zyte" && run.external_job_id) {
    const items: Array<Record<string, any>> = []
    try {
      let offset = 0
      while (true) {
        const result = await ZyteScrapyCloudClient.getItems(run.external_job_id, {
          offset,
          limit: BATCH_SIZE,
        })
        items.push(...result.items)
        if (result.items.length < BATCH_SIZE) break
        offset += result.items.length
        if (offset > 1_000_000) break // safety cap
      }
      if (items.length > 0) return items
    } catch (err: any) {
      console.warn(`Could not fetch items from Zyte for run:`, err)
    }
  }

  // Fallback / local runs: fetch from crawl_items in paginated batches.
  const items: Array<Record<string, any>> = []
  let offset = 0
  while (true) {
    const rows = await db.sql<{ item: any }>`
      SELECT item FROM crawl_items
      WHERE run_id = ${runId}::uuid
      ORDER BY id ASC
      LIMIT ${BATCH_SIZE}
      OFFSET ${offset}
    `
    const batch = rows.map((r) =>
      typeof r.item === "string" ? JSON.parse(r.item) : r.item
    )
    items.push(...batch)
    if (batch.length < BATCH_SIZE) break
    offset += batch.length
    if (offset > 1_000_000) break // safety cap
  }
  return items
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: runId } = await params

    const { error: authError } = await requireApiPermission(Permissions.RUN_VIEW)
    if (authError) return authError

    const [runCheck] = await db.sql<{ project_id: string }>`SELECT project_id FROM crawl_runs WHERE id = ${runId}::uuid`
    if (!runCheck?.project_id) return NextResponse.json({ error: "Run not found" }, { status: 404 })

    const { error: projError } = await requireApiPermission(Permissions.RUN_VIEW, runCheck.project_id)
    if (projError) return projError

    const { searchParams } = new URL(req.url)
    const format = (searchParams.get("format") || "json").toLowerCase()

    // Fetch run info
    const runRows = await db.sql<{
      id: string
      spider_name: string
      provider: string
      external_job_id: string | null
    }>`
      SELECT id, spider_name, provider, external_job_id
      FROM crawl_runs
      WHERE id = ${runId}::uuid
      LIMIT 1
    `

    if (runRows.length === 0) {
      return NextResponse.json({ error: "Run not found" }, { status: 404 })
    }

    const run = runRows[0]
    const items = await fetchAllItems(run, runId)

    const filename = `${run.spider_name}-run-${runId.slice(0, 8)}`

    if (format === "csv") {
      // Convert JSON items to CSV
      if (items.length === 0) {
        return new NextResponse("", {
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": `attachment; filename="${filename}.csv"`,
          },
        })
      }

      // Collect all keys
      const headerSet = new Set<string>()
      items.forEach((item) => {
        if (typeof item === "object" && item !== null) {
          Object.keys(item).forEach((k) => headerSet.add(k))
        }
      })
      const headers = Array.from(headerSet)

      const csvRows = [headers.map((h) => `"${h.replace(/"/g, '""')}"`).join(",")]

      for (const item of items) {
        const row = headers.map((h) => {
          const val = item[h]
          if (val === undefined || val === null) return '""'
          const str = typeof val === "object" ? JSON.stringify(val) : String(val)
          return `"${str.replace(/"/g, '""')}"`
        })
        csvRows.push(row.join(","))
      }

      return new NextResponse(csvRows.join("\n"), {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="${filename}.csv"`,
        },
      })
    }

    if (format === "jsonl" || format === "jl") {
      const jsonlContent = items.map((item) => JSON.stringify(item)).join("\n")
      return new NextResponse(jsonlContent, {
        headers: {
          "Content-Type": "application/x-ndjson; charset=utf-8",
          "Content-Disposition": `attachment; filename="${filename}.jsonl"`,
        },
      })
    }

    // Default: JSON Array
    return new NextResponse(JSON.stringify(items, null, 2), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}.json"`,
      },
    })
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Failed to download items" },
      { status: 500 }
    )
  }
}
