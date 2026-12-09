import { auth } from "@/auth"
import { NextResponse } from "next/server"

export default auth((req) => {
  const isLoggedIn = !!req.auth
  const { pathname } = req.nextUrl

  // Public API routes that don't need auth (or handle their own token/key auth)
  const isPublicApi =
    pathname.startsWith("/api/auth") ||
    pathname === "/api/health" ||
    pathname.startsWith("/api/mcp") ||
    pathname.startsWith("/api/oauth") ||
    pathname.startsWith("/api/integrations/deployments") ||
    pathname.startsWith("/api/integrations/github/webhook") ||
    pathname.startsWith("/api/cron") ||
    pathname.startsWith("/api/exports/shared") ||
    /^\/api\/runs\/[^/]+\/ingest$/.test(pathname)

  // API routes: require session, return 401 if missing
  if (pathname.startsWith("/api")) {
    if (isPublicApi) return NextResponse.next()
    if (!isLoggedIn) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }
    return NextResponse.next()
  }

  // Server actions (POST to /_next/action) — prevent stale action IDs after deploy
  const isServerAction = req.method === "POST" && pathname.startsWith("/_next/action")

  // Public non-API share, export download, OAuth discovery & authorize routes
  if (
    pathname.startsWith("/share") ||
    pathname.startsWith("/export") ||
    pathname.startsWith("/.well-known/") ||
    pathname.startsWith("/oauth/")
  ) {
    return NextResponse.next()
  }

  // Login page: redirect to dashboard if already logged in
  if (pathname === "/login") {
    if (isLoggedIn) {
      return NextResponse.redirect(new URL("/", req.nextUrl))
    }
    return NextResponse.next()
  }

  // All other page routes: redirect to login if not logged in
  if (!isLoggedIn) {
    return NextResponse.redirect(new URL("/login", req.nextUrl))
  }

  const res = NextResponse.next()

  // Prevent caching of server actions — avoids "Failed to find Server Action" after deploy
  if (isServerAction) {
    res.headers.set("Cache-Control", "no-store, must-revalidate")
    res.headers.set("Pragma", "no-cache")
    res.headers.set("Expires", "0")
  }

  return res
})

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.*|.*\\.(?:ico|svg|png|jpg|jpeg|gif|webp)$).*)"],
}
