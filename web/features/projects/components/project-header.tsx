"use client"

import { useState } from "react"
import Link from "next/link"
import { Cloud, ArrowLeft, RotateCcw } from "lucide-react"
import { CopyButton } from "@/components/shared/copy-button"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { headerBanner, pageTitle, pageDescription } from "@/lib/ui-classes"
import { truncateId } from "@/lib/utils"
import { useBreadcrumbTitle } from "@/components/layout/breadcrumb-context"
import { ZyteMigrationDialog } from "@/features/integrations/components/zyte-migration-dialog"
import type { ProjectWithCounts } from "../types"

interface ProjectHeaderProps {
  project: ProjectWithCounts
  actionSlot?: React.ReactNode
  backHref?: string
}

export function ProjectHeader({ project, actionSlot, backHref = "/projects" }: ProjectHeaderProps) {
  useBreadcrumbTitle(project.id, project.name)
  const [migrationOpen, setMigrationOpen] = useState(false)

  return (
    <div className="space-y-3 w-full">
      <div className={headerBanner}>
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href={backHref}
              className="inline-flex items-center text-xs text-muted-foreground hover:text-foreground font-medium transition-colors cursor-pointer rounded hover:bg-muted/50"
            >
              <ArrowLeft className="size-4" />
            </Link>
            <h1 className={pageTitle}>{project.name}</h1>
            {project.provider === "zyte" ? (
              <Badge variant="success">
                <Cloud className="size-3.5" />
                Zyte Scrapy Cloud {project.zyteProjectId ? `(#${project.zyteProjectId})` : ""}
              </Badge>
            ) : null}
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-sm bg-muted text-xs font-mono text-muted-foreground">
              <span>{truncateId(project.id, 8)}</span>
              <CopyButton value={project.id} size="icon-xs" label="Project ID copied" />
            </div>
          </div>
          {project.description && (
            <p className={pageDescription}>
              {project.description}
            </p>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {project.provider === "zyte" && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setMigrationOpen(true)}
              className="gap-1.5 text-xs font-medium cursor-pointer"
              title="Migrate spiders, deployments, schedules, runs, and items from Zyte"
            >
              <RotateCcw className="size-3.5 text-muted-foreground" />
              <span>Migrate from Zyte</span>
            </Button>
          )}
          {actionSlot}
        </div>
      </div>

      {project.provider === "zyte" && (
        <ZyteMigrationDialog
          open={migrationOpen}
          onOpenChange={setMigrationOpen}
          targets={[
            {
              id: project.zyteProjectId || project.id,
              name: project.name,
              zyteProjectId: project.zyteProjectId,
              platformProjectId: project.id,
              isImported: true,
            },
          ]}
        />
      )}
    </div>
  )
}

