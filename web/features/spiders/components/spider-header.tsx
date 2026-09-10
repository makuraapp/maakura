"use client"

import Link from "next/link"
import { ArrowLeft } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { CopyButton } from "@/components/shared/copy-button"
import { headerBanner, pageTitle } from "@/lib/ui-classes"
import { getStatusPillStyle } from "@/lib/status-styles"

import { cn } from "@/lib/utils"
import { useBreadcrumbTitle } from "@/components/layout/breadcrumb-context"
import type { Spider } from "../types"
import type { Project } from "@/features/projects/types"

interface SpiderHeaderProps {
  spider: Spider
  project: Project
  actionSlot?: React.ReactNode
  backHref?: string
}

export function SpiderHeader({ spider, project, actionSlot, backHref }: SpiderHeaderProps) {
  useBreadcrumbTitle(spider.id, spider.spiderName || spider.name)
  useBreadcrumbTitle(project?.id, project?.name)

  const isReady = spider.enabled && spider.latestDeployment?.status === "READY"
  const pillStyle = getStatusPillStyle(isReady ? "READY" : !spider.enabled ? "CANCELLED" : "BUILDING")

  return (
    <div className="space-y-3">
      <div className={headerBanner}>
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            {backHref && (
              <Link
                href={backHref}
                className="inline-flex items-center text-xs text-muted-foreground hover:text-foreground font-medium transition-colors cursor-pointer rounded hover:bg-muted/50"
              >
                <ArrowLeft className="size-4" />
              </Link>
            )}
            <h1 className={cn(pageTitle)}>
              <span>{spider.name}</span>
            </h1>

            <Badge
              className={cn(
                "text-xs capitalize font-medium px-2 py-0.5 select-none rounded-sm",
                pillStyle.bgClass,
                pillStyle.textClass,
                pillStyle.borderClass
              )}
            >
              <span>{spider.enabled ? (isReady ? "Ready" : "No Ready Image") : "Disabled"}</span>
            </Badge>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <div className="flex items-center gap-1 font-mono">
              <span>Spider:</span>
              <span className="text-foreground font-semibold">{spider.spiderName}</span>
              <CopyButton value={spider.spiderName} size="icon-xs" label="Spider identifier copied" />
            </div>

            <div className="flex items-center gap-1 font-mono">
              <span>{spider.path}</span>
            </div>
          </div>
        </div>

        {actionSlot && <div className="flex items-center gap-2 shrink-0">{actionSlot}</div>}
      </div>
    </div>
  )
}
