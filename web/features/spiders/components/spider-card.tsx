"use client"

import Link from "next/link"
import { Bug, ArrowRight, Play, Calendar } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { RelativeTime } from "@/components/shared/relative-time"
import { cn } from "@/lib/utils"
import { cardPanel } from "@/lib/ui-classes"
import { useBreadcrumbTitle } from "@/components/layout/breadcrumb-context"
import type { Spider } from "../types"

interface SpiderCardProps {
  spider: Spider
  projectId: string
  onRunSpider?: (spider: Spider) => void
}

export function SpiderCard({ spider, projectId, onRunSpider }: SpiderCardProps) {
  useBreadcrumbTitle(spider.id, spider.spiderName || spider.name)

  const isZyte = spider.path?.startsWith("zyte://") || spider.latestDeployment?.image?.includes("zyte")
  const isReady = spider.enabled && (isZyte || spider.latestDeployment?.status === "READY")
  const commitShort = spider.latestDeployment?.gitCommit ? spider.latestDeployment.gitCommit.slice(0, 7) : null

  return (
    <div className={cn(cardPanel, "p-4 space-y-4 hover:border-primary/40 transition-all flex flex-col justify-between group")}>
      <div className="space-y-3">
        {/* Header: Name and Status */}
        <div className="flex items-start justify-between gap-2">
          <div className="space-y-1">
            <Link
              href={`/projects/${projectId}/spiders/${spider.id}`}
              className="text-base font-bold text-foreground group-hover:text-primary transition-colors flex items-center gap-1.5"
            >
              <Bug className="size-4 text-primary" />
              <span>{spider.name}</span>
            </Link>
            <p className="text-xs font-mono text-muted-foreground">{spider.spiderName}</p>
          </div>

          <Badge
            variant={isReady ? "success" : !spider.enabled ? "muted" : "warning"}
            className="capitalize select-none shrink-0"
          >
            {spider.enabled ? (isReady ? "Ready" : "Building") : "Disabled"}
          </Badge>
        </div>

        {/* Operational Specs */}
        <div className="grid grid-cols-2 gap-2 pt-2 border-t border-border/60 text-xs">
          <div>
            <span className="text-xs uppercase font-semibold text-muted-foreground tracking-wider block">
              {isZyte ? "Platform" : "Version / Image"}
            </span>
            <span className="font-mono text-foreground font-medium truncate block">
              {isZyte
                ? "Zyte Scrapy Cloud"
                : commitShort
                ? `v-${commitShort}`
                : spider.latestDeployment
                ? "v-latest"
                : "No build"}
            </span>
          </div>

          <div>
            <span className="text-xs uppercase font-semibold text-muted-foreground tracking-wider block">
              Last Run
            </span>
            <span className="text-foreground font-medium">
              <RelativeTime date={spider.lastRun?.startedAt} fallback="Never executed" />
            </span>
          </div>
        </div>

        {/* Schedule Badge if configured */}
        {spider.schedule && spider.schedule.enabled && (
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground font-mono bg-muted/40 px-2.5 py-1.5 rounded-sm border border-border/50">
            <Calendar className="size-3 text-primary shrink-0" />
            <span className="truncate">{spider.schedule.cron}</span>
            <span className="text-xs opacity-70">({spider.schedule.timezone})</span>
          </div>
        )}
      </div>

      {/* Footer Actions */}
      <div className="flex items-center justify-between gap-2 pt-3 border-t border-border/60">
        <Link
          href={`/projects/${projectId}/spiders/${spider.id}`}
          className="text-xs font-semibold text-muted-foreground group-hover:text-primary hover:text-primary transition-colors flex items-center gap-1"
        >
          <span>Open Spider</span>
          <ArrowRight className="size-3 group-hover:translate-x-0.5 transition-transform" />
        </Link>

        {onRunSpider && isReady && (
          <Button
            size="xs"
            onClick={() => onRunSpider(spider)}
            className="gap-1 shadow-xs cursor-pointer"
          >
            <Play className="size-3 fill-current" />
            <span>Run</span>
          </Button>
        )}
      </div>
    </div>
  )
}
