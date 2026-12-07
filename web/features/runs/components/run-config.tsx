import { Cpu, Layers, Shield, Clock, Sliders, Terminal } from "lucide-react"
import { JsonViewer } from "@/components/shared/json-viewer"
import { CopyButton } from "@/components/shared/copy-button"
import { cn, maskProxyUrl } from "@/lib/utils"
import { cardPanel, sectionHeader } from "@/lib/ui-classes"
import type { CrawlRun } from "../types"

interface RunConfigProps {
  run: CrawlRun
}

export function RunConfig({ run }: RunConfigProps) {
  const hasArgs = Object.keys(run.spiderArgs || {}).length > 0

  return (
    <div className="space-y-6">
      {/* Parameter Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className={cn(cardPanel, "p-4 space-y-3")}>
          <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
            <Terminal className="size-4 text-primary" />
            <span>Spider Target</span>
          </div>
          <div className="space-y-1.5 font-mono text-xs">
            <div className="flex items-center justify-between p-2 rounded bg-muted/40 border border-border">
              <span className="text-muted-foreground">Spider Name:</span>
              <span className="font-bold text-foreground">{run.spiderName}</span>
            </div>
            <div className="flex items-center justify-between p-2 rounded bg-muted/40 border border-border">
              <span className="text-muted-foreground">Project:</span>
              <span className="text-foreground">{run.projectName || run.projectId}</span>
            </div>
          </div>
        </div>

        <div className={cn(cardPanel, "p-4 space-y-3")}>
          <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
            <Layers className="size-4 text-primary" />
            <span>Deployment Reference</span>
          </div>
          <div className="space-y-1.5 font-mono text-xs">
            <div className="flex items-center justify-between p-2 rounded bg-muted/40 border border-border">
              <span className="text-muted-foreground">Image:</span>
              <div className="flex items-center gap-1">
                <span className="truncate max-w-[200px] text-foreground font-semibold">{run.deploymentImage || "N/A"}</span>
                {run.deploymentImage && <CopyButton value={run.deploymentImage} />}
              </div>
            </div>
            <div className="flex items-center justify-between p-2 rounded bg-muted/40 border border-border">
              <span className="text-muted-foreground">Deployment ID:</span>
              <span className="text-muted-foreground">{run.deploymentId}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Resource Allocation & Proxy */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className={cn(cardPanel, "p-4 space-y-3")}>
          <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
            <Cpu className="size-4 text-primary" />
            <span>Limits & Constraints</span>
          </div>
          <div className="grid grid-cols-3 gap-2 font-mono text-xs">
            <div className="p-2.5 rounded-sm bg-muted/40 border border-border">
              <span className="text-xs text-muted-foreground block">CPU Cores</span>
              <span className="font-semibold">{run.resourceLimits?.cpu ? `${run.resourceLimits.cpu}` : "Default"}</span>
            </div>
            <div className="p-2.5 rounded-sm bg-muted/40 border border-border">
              <span className="text-xs text-muted-foreground block">Memory</span>
              <span className="font-semibold">{run.resourceLimits?.memory || "Default"}</span>
            </div>
            <div className="p-2.5 rounded-sm bg-muted/40 border border-border">
              <span className="text-xs text-muted-foreground block">Timeout</span>
              <span className="font-semibold">{run.timeoutSeconds === 0 ? "No limit" : run.timeoutSeconds ? `${run.timeoutSeconds}s` : "3600s"}</span>
            </div>
          </div>
        </div>

        <div className={cn(cardPanel, "p-4 space-y-3")}>
          <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
            <Shield className="size-4 text-primary" />
            <span>Network & Proxy</span>
          </div>
          <div className="p-2.5 rounded bg-muted/40 border border-border font-mono text-xs space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Proxy Enabled:</span>
              <span className={run.proxyConfig?.enabled ? "text-emerald-500 font-semibold" : "text-muted-foreground"}>
                {run.proxyConfig?.enabled ? "Yes" : "No"}
              </span>
            </div>
            {run.proxyConfig?.profileName && (
              <div className="flex items-center justify-between pt-1 border-t border-border/60">
                <span className="text-muted-foreground">Profile:</span>
                <span className="text-foreground font-semibold">{run.proxyConfig.profileName}</span>
              </div>
            )}
            {run.proxyConfig?.proxies && run.proxyConfig.proxies.length > 0 ? (
              <>
                <div className="flex items-center justify-between pt-1 border-t border-border/60">
                  <span className="text-muted-foreground">Pool Size:</span>
                  <span className="text-foreground">
                    {run.proxyConfig.proxies.length}{" "}
                    {run.proxyConfig.proxies.length === 1 ? "proxy" : "proxies"}
                    {run.proxyConfig.rotationStrategy ? ` (${run.proxyConfig.rotationStrategy})` : ""}
                  </span>
                </div>
                <div className="pt-1 border-t border-border/60 space-y-0.5">
                  {run.proxyConfig.proxies.slice(0, 4).map((p, idx) => (
                    <div key={idx} className="truncate text-[11px] text-foreground/90">
                      {maskProxyUrl(p)}
                    </div>
                  ))}
                  {run.proxyConfig.proxies.length > 4 && (
                    <div className="text-[10px] text-muted-foreground">
                      +{run.proxyConfig.proxies.length - 4} more
                    </div>
                  )}
                </div>
              </>
            ) : (
              run.proxyConfig?.url && (
                <div className="flex items-center justify-between pt-1 border-t border-border/60">
                  <span className="text-muted-foreground">URL:</span>
                  <span className="text-foreground">{maskProxyUrl(run.proxyConfig.url)}</span>
                </div>
              )
            )}
          </div>
        </div>
      </div>

      {/* Spider Arguments */}
      <div className="space-y-2">
        <div className={sectionHeader}>
          <Sliders className="size-4 text-primary" />
          <span>Spider Injected Arguments</span>
        </div>
        {hasArgs ? (
          <JsonViewer data={run.spiderArgs} defaultExpanded={true} />
        ) : (
          <div className="p-4 rounded-lg border border-dashed border-border bg-muted/20 text-xs text-muted-foreground">
            No custom spider arguments were passed. Default crawler settings were used.
          </div>
        )}
      </div>
    </div>
  )
}
