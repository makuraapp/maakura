import { NextResponse } from "next/server"
import { db } from "@/lib/prisma"

export async function GET() {
  try {
    const res = await db.sql<{ now: string }>`SELECT NOW() as now`
    return NextResponse.json({
      status: "ok",
      timestamp: res[0]?.now || new Date().toISOString(),
      service: "maakura-control-plane",
      database: "connected",
    })
  } catch (error: any) {
    return NextResponse.json(
      {
        status: "error",
        error: error.message || "Database connectivity issue",
      },
      { status: 500 }
    )
  }
}
