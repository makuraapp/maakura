import { NextRequest } from "next/server"
import { serveSharedExport } from "@/features/exports/download-handler"

interface RouteParams {
  params: Promise<{ token: string }>
}

export async function GET(req: NextRequest, { params }: RouteParams) {
  const { token } = await params
  return serveSharedExport(token)
}
