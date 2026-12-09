"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { ChevronRight, Home } from "lucide-react"
import { truncateId } from "@/lib/utils"
import { useBreadcrumbs } from "./breadcrumb-context"

const ROUTE_LABELS: Record<string, string> = {
  projects: "Projects",
  crawlers: "Spiders",
  spiders: "Spiders",
  deployments: "Deployments",
  schedules: "Schedules",
  storage: "Storage",
  settings: "Settings",
  "api-keys": "API Keys",
  users: "Team & Users",
  integrations: "Integrations",
  github: "GitHub",
  zyte: "Zyte Cloud",
  workflows: "Workflows",
  mcp: "AI Agents (MCP)",
  email: "Email (SMTP)",
  telegram: "Telegram",
  notifications: "Notifications",
}

interface CrumbItem {
  label: string
  href: string
  isLast: boolean
  isId?: boolean
}

interface RunMeta {
  id: string
  spiderName: string
  projectId: string
  projectName?: string
}

// Global in-memory cache to prevent flashing UUIDs across navigation
const globalTitleCache: Record<string, string> = {}
const globalRunMetaCache: Record<string, RunMeta> = {}

export function Breadcrumbs() {
  const pathname = usePathname()
  const { titles, setTitle } = useBreadcrumbs()
  const [fetchedTitles, setFetchedTitles] = useState<Record<string, string>>(() => ({ ...globalTitleCache }))
  const [runMetaMap, setRunMetaMap] = useState<Record<string, RunMeta>>(() => ({ ...globalRunMetaCache }))

  const segments = pathname.split("/").filter(Boolean)

  // Fetch title for UUID segments in background if not known
  useEffect(() => {
    async function resolveTitles() {
      for (let i = 0; i < segments.length; i++) {
        const seg = segments[i]
        const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(seg)
        if (!isUuid) continue
        if (titles[seg] || fetchedTitles[seg] || globalTitleCache[seg]) continue

        const prevSeg = i > 0 ? segments[i - 1] : ""
        try {
          if (prevSeg === "projects") {
            const res = await fetch(`/api/projects/${seg}`)
            if (res.ok) {
              const json = await res.json()
              const name = json.data?.name || json.name
              if (name) {
                globalTitleCache[seg] = name
                setTitle(seg, name)
                setFetchedTitles((p) => ({ ...p, [seg]: name }))
              }
            }
          } else if (prevSeg === "spiders") {
            const spidersIdx = segments.indexOf("spiders")
            const projectId = spidersIdx >= 1 ? segments[spidersIdx - 1] : ""
            const isProjectUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(projectId)
            if (isProjectUuid) {
              const res = await fetch(`/api/projects/${projectId}/spiders`)
              if (res.ok) {
                const json = await res.json()
                const list = json.data || json
                if (Array.isArray(list)) {
                  list.forEach((s: any) => {
                    if (s.id) {
                      const sName = s.spiderName || s.name
                      if (sName) {
                        globalTitleCache[s.id] = sName
                        setTitle(s.id, sName)
                      }
                    }
                  })
                  const found = list.find((s: any) => s.id === seg || s.spiderName === seg || s.name === seg)
                  const label = found?.spiderName || found?.name || "Spider"
                  globalTitleCache[seg] = label
                  setTitle(seg, label)
                  setFetchedTitles((p) => ({ ...p, [seg]: label }))
                }
              }
            }
          } else if (prevSeg === "deployments") {
            const res = await fetch(`/api/deployments/${seg}`)
            if (res.ok) {
              const json = await res.json()
              const d = json.data || json
              let label = d.crawlerName || d.spiderName || "Deployment"
              if (d.version) {
                const vStr = String(d.version)
                label = vStr.startsWith("v") || vStr.startsWith("V") ? vStr : `v${vStr}`
              }
              globalTitleCache[seg] = label
              setTitle(seg, label)
              setFetchedTitles((p) => ({ ...p, [seg]: label }))
            }
          } else if (prevSeg === "workflows") {
            const res = await fetch(`/api/workflows/${seg}`)
            if (res.ok) {
              const json = await res.json()
              const w = json.data || json
              const label = w.name || "Workflow"
              globalTitleCache[seg] = label
              setTitle(seg, label)
              setFetchedTitles((p) => ({ ...p, [seg]: label }))
            }
          } else if (prevSeg === "runs") {
            const res = await fetch(`/api/runs/${seg}`)
            if (res.ok) {
              const json = await res.json()
              const r = json.data || json
              const label = `Run #${truncateId(seg, 6)} (${r.spiderName || "Spider"})`
              globalTitleCache[seg] = label
              setTitle(seg, label)
              setFetchedTitles((p) => ({ ...p, [seg]: label }))
              if (r.projectId) {
                const meta = {
                  id: seg,
                  spiderName: r.spiderName,
                  projectId: r.projectId,
                  projectName: r.projectName,
                }
                globalRunMetaCache[seg] = meta
                setRunMetaMap((prev) => ({
                  ...prev,
                  [seg]: meta,
                }))
                if (r.projectName) {
                  globalTitleCache[r.projectId] = r.projectName
                  setTitle(r.projectId, r.projectName)
                }
              }
            }
          }
        } catch {
          // ignore background fetch failures
        }
      }
    }

    resolveTitles()
  }, [pathname, segments, titles, fetchedTitles, setTitle])

  if (segments.length === 0) {
    return (
      <div className="flex items-center gap-1.5 text-sm text-muted-foreground font-medium">
        <Home className="size-3.5" />
        <span>Dashboard</span>
      </div>
    )
  }

  // Special handling for /runs/[runId] to backtrack to Project & Spider
  if (segments[0] === "runs" && segments.length === 2) {
    const runId = segments[1]
    const meta = runMetaMap[runId] || globalRunMetaCache[runId]
    const runLabel = titles[runId] || fetchedTitles[runId] || globalTitleCache[runId] || `Run #${truncateId(runId, 6)}`

    if (meta && meta.projectId) {
      const projectLabel = titles[meta.projectId] || meta.projectName || globalTitleCache[meta.projectId] || "Project"
      const spiderLabel = meta.spiderName || "Spider"

      return (
        <nav aria-label="Breadcrumbs" className="flex items-center gap-1.5 text-sm text-muted-foreground font-medium flex-wrap">
          <Link href="/" className="flex items-center gap-1 hover:text-foreground transition-colors" title="Dashboard">
            <Home className="size-3.5" />
          </Link>
          <div className="flex items-center gap-1.5">
            <ChevronRight className="size-3 text-muted-foreground/60 shrink-0" />
            <Link href="/projects" className="hover:text-foreground transition-colors">
              Projects
            </Link>
          </div>
          <div className="flex items-center gap-1.5">
            <ChevronRight className="size-3 text-muted-foreground/60 shrink-0" />
            <Link href={`/projects/${meta.projectId}`} className="hover:text-foreground transition-colors max-w-[180px] truncate">
              {projectLabel}
            </Link>
          </div>
          <div className="flex items-center gap-1.5">
            <ChevronRight className="size-3 text-muted-foreground/60 shrink-0" />
            <Link href={`/projects/${meta.projectId}/spiders`} className="hover:text-foreground transition-colors">
              Spiders
            </Link>
          </div>
          <div className="flex items-center gap-1.5">
            <ChevronRight className="size-3 text-muted-foreground/60 shrink-0" />
            <span className="text-muted-foreground font-mono truncate max-w-[160px]">
              {spiderLabel}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <ChevronRight className="size-3 text-muted-foreground/60 shrink-0" />
            <span className="text-foreground font-semibold truncate max-w-[240px]">
              {runLabel}
            </span>
          </div>
        </nav>
      )
    }
  }

  // Standard breadcrumb items
  const items: CrumbItem[] = segments.map((segment, idx) => {
    const isLast = idx === segments.length - 1
    const href = "/" + segments.slice(0, idx + 1).join("/")
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(segment)
    const prevSeg = idx > 0 ? segments[idx - 1] : ""

    let displayLabel = ROUTE_LABELS[segment.toLowerCase()]
    if (!displayLabel) {
      if (titles[segment]) {
        displayLabel = titles[segment]
      } else if (fetchedTitles[segment]) {
        displayLabel = fetchedTitles[segment]
      } else if (globalTitleCache[segment]) {
        displayLabel = globalTitleCache[segment]
      } else if (isUuid) {
        // Use human-friendly placeholder instead of raw UID to avoid ugly flashing
        if (prevSeg === "projects") displayLabel = "Project"
        else if (prevSeg === "deployments") displayLabel = "Deployment"
        else if (prevSeg === "workflows") displayLabel = "Workflow"
        else if (prevSeg === "runs") displayLabel = "Run"
        else if (prevSeg === "spiders") displayLabel = "Spider"
        else if (prevSeg === "schedules") displayLabel = "Schedule"
        else if (prevSeg === "storage") displayLabel = "Storage"
        else displayLabel = truncateId(segment, 6)
      } else {
        displayLabel = decodeURIComponent(segment).replace(/[-_]/g, " ")
        displayLabel = displayLabel.charAt(0).toUpperCase() + displayLabel.slice(1)
      }
    }

    return {
      label: displayLabel,
      href,
      isLast,
      isId: isUuid,
    }
  })

  return (
    <nav aria-label="Breadcrumbs" className="flex items-center gap-1.5 text-sm text-muted-foreground font-medium flex-wrap">
      <Link
        href="/"
        className="flex items-center gap-1 hover:text-foreground transition-colors"
        title="Dashboard"
      >
        <Home className="size-3.5" />
      </Link>

      {items.map((item) => (
        <div key={item.href} className="flex items-center gap-1.5 min-w-0">
          <ChevronRight className="size-3 text-muted-foreground/60 shrink-0" />
          {item.isLast ? (
            <span className="text-foreground font-semibold truncate max-w-[200px] sm:max-w-[320px]">
              {item.label}
            </span>
          ) : (
            <Link
              href={item.href}
              className="hover:text-foreground transition-colors truncate max-w-[160px] sm:max-w-[240px]"
            >
              {item.label}
            </Link>
          )}
        </div>
      ))}
    </nav>
  )
}
