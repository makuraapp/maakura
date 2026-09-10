import Link from "next/link"
import { ChevronRight, Cloud } from "lucide-react"
import { Card } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { RelativeTime } from "@/components/shared/relative-time"
import type { ProjectWithCounts } from "../types"

interface ProjectCardProps {
  project: ProjectWithCounts
}

export function ProjectCard({ project }: ProjectCardProps) {
  return (
    <Link href={`/projects/${project.id}`} className="group block">
      <Card className="p-4 border-border/80 bg-card hover:border-border hover:bg-muted/20 transition-colors">
        <div className="space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                <h3 className="text-xs font-bold text-foreground group-hover:text-primary transition-colors tracking-tight">
                  {project.name}
                </h3>
                {project.provider === "zyte" && (
                  <Badge variant="success">
                    <Cloud className="size-2.5" />
                    Zyte
                  </Badge>
                )}
              </div>
              <p className="text-xs text-muted-foreground line-clamp-1">
                {project.description || "No description provided"}
              </p>
            </div>
            {project.activeRunsCount > 0 && (
              <Badge variant="info">
                <span>{project.activeRunsCount} active</span>
              </Badge>
            )}
          </div>

          <div className="flex items-center gap-4 pt-2 border-t border-border/60 text-xs font-mono text-muted-foreground">
            <span>
              <strong className="text-foreground font-semibold">{project.deploymentsCount}</strong> deployments
            </span>
            <span>•</span>
            <span>
              <strong className="text-foreground font-semibold">{project.runsCount}</strong> runs
            </span>
          </div>

          <div className="flex items-center justify-between pt-1 text-xs text-muted-foreground font-mono">
            <span>
              {project.lastRunAt ? (
                <>Last run <RelativeTime date={project.lastRunAt} /></>
              ) : (
                "No runs yet"
              )}
            </span>
            <ChevronRight className="size-3 text-muted-foreground group-hover:text-primary group-hover:translate-x-0.5 transition-transform" />
          </div>
        </div>
      </Card>
    </Link>
  )
}
