"use client"

import { useState, useEffect } from "react"
import {
  Layers,
  CheckCircle2,
  AlertCircle,
  Clock,
  RefreshCw,
  Loader2,
  GitBranch,
  ExternalLink,
  Code2,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { tableShell } from "@/lib/ui-classes"

interface ZyteDeploymentsViewProps {
  projectId: string
  zyteProjectId: string
}

export function ZyteDeploymentsView({
  projectId,
  zyteProjectId,
}: ZyteDeploymentsViewProps) {
  const [deployments, setDeployments] = useState<any[]>([])
  const [loading, setLoading] = useState(true)

  const fetchDeployments = async () => {
    setLoading(true)
    try {
      const res = await fetch(`/api/projects/${projectId}/deployments`)
      const data = await res.json()
      if (data && Array.isArray(data.data)) {
        setDeployments(data.data)
      } else {
        setDeployments([])
      }
    } catch {
      setDeployments([])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchDeployments()
  }, [projectId])

  const getStateBadge = (state: string) => {
    if (state === "success") {
      return (
        <Badge variant="success">
          <CheckCircle2 className="size-3" />
          Success
        </Badge>
      )
    }
    if (state === "failed") {
      return (
        <Badge variant="destructive">
          <AlertCircle className="size-3" />
          Failed
        </Badge>
      )
    }
    return (
      <Badge variant="outline" className="text-xs">
        {state}
      </Badge>
    )
  }

  return (
    <div className="space-y-4 w-full">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-foreground tracking-tight flex items-center gap-2">
            <Layers className="size-4 text-primary" />
            <span>Zyte Cloud Deployments ({deployments.length})</span>
          </h3>
          <p className="text-sm text-muted-foreground">
            Project code versions and spider packages deployed on Zyte Scrapy Cloud.
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={fetchDeployments}
          disabled={loading}
          className="gap-1.5 cursor-pointer self-start sm:self-auto"
        >
          {loading ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
          <span>Refresh</span>
        </Button>
      </div>

      <div className={`${tableShell} w-full`}>
        <div className="overflow-x-auto w-full">
          <table className="w-full text-sm text-left">
            <thead className="bg-muted/40 text-muted-foreground font-semibold border-b border-border">
              <tr>
                <th className="px-4 py-3">Deploy ID</th>
                <th className="px-4 py-3">Git Version</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Spiders</th>
                <th className="px-4 py-3">Stack / Runtime</th>
                <th className="px-4 py-3">Source</th>
                <th className="px-4 py-3">Deployed At</th>
                <th className="px-4 py-3 text-right">Link</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {loading ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-muted-foreground text-xs">
                    <Loader2 className="size-4 animate-spin inline mr-2 text-primary" />
                    Loading Zyte Cloud deployments...
                  </td>
                </tr>
              ) : deployments.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-muted-foreground text-xs">
                    No Zyte deployments recorded for this project.
                  </td>
                </tr>
              ) : (
                deployments.map((d) => (
                  <tr key={d.id} className="hover:bg-muted/30 transition-colors">
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-foreground">
                      #{d.deployId || d.id}
                    </td>
                    <td className="px-4 py-3">
                      {d.version ? (
                        <Badge variant="outline" className="font-mono text-xs font-medium">
                          {d.version}
                        </Badge>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {getStateBadge(d.state)}
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">
                      <span className="font-mono">{d.spidersCount ?? 1} spider(s)</span>
                    </td>
                    <td className="px-4 py-3">
                      {d.stack ? (
                        <Badge variant="secondary" className="font-mono text-xs">
                          {d.stack}
                        </Badge>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">
                      <span className="capitalize">{d.source || "dashboard"}</span>
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">
                      {d.createdAt ? new Date(d.createdAt).toLocaleDateString() : "—"}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <a
                        href={`https://app.zyte.com/p/${zyteProjectId}/deploy`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs text-primary hover:underline inline-flex items-center gap-1 font-medium"
                      >
                        <span>Zyte Deploy</span>
                        <ExternalLink className="size-3" />
                      </a>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
