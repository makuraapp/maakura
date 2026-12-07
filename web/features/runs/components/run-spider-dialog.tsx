"use client"

import { useState, useEffect } from "react"
import { useRouter } from "next/navigation"
import {
  Play,
  Loader2,
  Layers,
  Cpu,
  Shield,
  Clock,
  Plus,
  Trash2,
  Sliders,
  HardDrive,
  AlertTriangle,
  Workflow as WorkflowIcon,
} from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Switch } from "@/components/ui/switch"
import { Label } from "@/components/ui/label"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { createRunAction } from "../actions/run-actions"
import {
  getWorkflowsForSpiderAction,
  runWorkflowAction,
} from "@/features/workflows/actions/workflow-actions"

export interface RunSpiderDialogProps {
  projectId: string
  deployments?: any[]
  crawlers?: any[]
  storages?: any[]
  defaultDeploymentId?: string
  initialSpiderName?: string
  defaultSpiderName?: string
  initialSpiderArgs?: Record<string, any>
  initialStorageId?: string
  initialCpuLimit?: string
  initialMemoryLimit?: string
  initialTimeoutMinutes?: number
  initialProxyUrl?: string
  provider?: string
  triggerLabel?: string
  trigger?: React.ReactNode
  onSuccess?: (runId: string) => void
}

export function RunSpiderDialog({
  projectId,
  deployments: passedDeployments,
  crawlers: passedCrawlers,
  storages: passedStorages,
  defaultDeploymentId,
  initialSpiderName,
  defaultSpiderName,
  initialSpiderArgs,
  initialStorageId,
  initialCpuLimit,
  initialMemoryLimit,
  initialTimeoutMinutes,
  initialProxyUrl,
  provider,
  triggerLabel,
  trigger,
  onSuccess,
}: RunSpiderDialogProps) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Form State
  const defaultName = initialSpiderName || defaultSpiderName || ""
  const [spiderName, setSpiderName] = useState(defaultName)
  const [deploymentId, setDeploymentId] = useState(defaultDeploymentId || "")
  const [storageId, setStorageId] = useState(initialStorageId || "")
  const [cpuLimit, setCpuLimit] = useState(initialCpuLimit || "1.0")
  const [memoryLimit, setMemoryLimit] = useState(initialMemoryLimit || "512m")
  const [timeoutMinutes, setTimeoutMinutes] = useState<string>(
    initialTimeoutMinutes ? String(initialTimeoutMinutes) : "30"
  )

  // Arguments state
  const [argsMode, setArgsMode] = useState<"kv" | "json">("kv")
  const [argPairs, setArgPairs] = useState<{ key: string; value: string }[]>([])
  const [rawArgsJson, setRawArgsJson] = useState("")

  // Proxy state
  const [proxyProfiles, setProxyProfiles] = useState<
    Array<{
      id: string
      name: string
      rotationStrategy: "round_robin" | "random" | "sticky"
      isDefault: boolean
      activeProxies: number
      sampleProxy: string | null
    }>
  >([])
  const [proxyMode, setProxyMode] = useState<"none" | "profile" | "custom">(
    initialProxyUrl ? "custom" : "none"
  )
  const [selectedProxyProfileId, setSelectedProxyProfileId] = useState<string>("")
  const [proxyPoolText, setProxyPoolText] = useState(initialProxyUrl || "")
  const [customRotationStrategy, setCustomRotationStrategy] = useState<
    "round_robin" | "random" | "sticky"
  >("round_robin")

  // Compute target state
  const [computeTargets, setComputeTargets] = useState<
    Array<{ id: string; name: string; type: string; region: string }>
  >([])
  const [computeTargetId, setComputeTargetId] = useState<string>("__local__")

  // Project data
  const [isZyte, setIsZyte] = useState(provider === "zyte")
  const [deployments, setDeployments] = useState<any[]>(passedDeployments || [])
  const [crawlers, setCrawlers] = useState<any[]>(passedCrawlers || [])
  const [storages, setStorages] = useState<any[]>(passedStorages || [])

  // Image availability state
  const [imageStatuses, setImageStatuses] = useState<
    Record<string, { exists: boolean; location: "local" | "registry" | "none"; error?: string }>
  >({})

  // Workflows related to current spider
  const [spiderWorkflows, setSpiderWorkflows] = useState<
    Array<{
      id: string
      name: string
      enabled: boolean
      isStartStep: boolean
      stepIndex: number
      totalSteps: number
    }>
  >([])
  const [enableWorkflow, setEnableWorkflow] = useState(false)
  const [selectedWorkflowId, setSelectedWorkflowId] = useState<string>("")

  // Determine effective spider name — auto-select first when only 1 spider, or when explicitly provided
  const effectiveSpiderName =
    defaultName || (crawlers.length === 1 ? crawlers[0].spiderName : "")

  // Check if spider is part of any enabled workflow
  useEffect(() => {
    const targetName = spiderName || effectiveSpiderName
    if (!open || !projectId || !targetName?.trim()) {
      setSpiderWorkflows([])
      setEnableWorkflow(false)
      setSelectedWorkflowId("")
      return
    }

    let active = true
    getWorkflowsForSpiderAction({ projectId, spiderName: targetName.trim() })
      .then((res) => {
        if (active && res.success && res.data) {
          setSpiderWorkflows(res.data)
          if (res.data.length > 0) {
            setSelectedWorkflowId(res.data[0].id)
          }
        }
      })
      .catch(() => {})

    return () => {
      active = false
    }
  }, [open, projectId, spiderName, effectiveSpiderName])

  // Filter deployments by selected spider; fallback to all deployments if none match
  const selectedCrawler = crawlers.find((c) => c.spiderName === spiderName)
  const spiderSpecificDeployments = spiderName && selectedCrawler
    ? deployments.filter((d) => !d.crawlerId || d.crawlerId === selectedCrawler.id)
    : deployments
  const filteredDeployments = spiderSpecificDeployments.length > 0 ? spiderSpecificDeployments : deployments

  const selectedDep =
    filteredDeployments.find((d) => d.id === deploymentId) ||
    deployments.find((d) => d.id === deploymentId)
  const isSelectedImageMissing = Boolean(
    selectedDep && imageStatuses[selectedDep.id]?.exists === false
  )

  // Auto-select the spider's default proxy profile when the selected spider changes (unless initialProxyUrl was passed)
  useEffect(() => {
    if (!open || initialProxyUrl) return
    const defId = selectedCrawler?.defaultProxyProfileId
    if (defId) {
      setProxyMode("profile")
      setSelectedProxyProfileId(defId)
    } else {
      setProxyMode("none")
      setSelectedProxyProfileId("")
    }
  }, [open, spiderName, selectedCrawler?.defaultProxyProfileId, initialProxyUrl])

  // Auto-select the spider's default compute target when the selected spider changes
  useEffect(() => {
    if (!open) return
    const defComputeId = selectedCrawler?.defaultComputeTargetId
    setComputeTargetId(defComputeId || "__local__")
  }, [open, spiderName, selectedCrawler?.defaultComputeTargetId])

  // Auto-select latest deployment when spider changes or when image check completes
  useEffect(() => {
    if (filteredDeployments.length === 0) return
    const currentValid = filteredDeployments.find((d) => d.id === deploymentId)
    const isCurrentMissing = currentValid && imageStatuses[currentValid.id]?.exists === false

    if (!currentValid || !deploymentId || isCurrentMissing) {
      const preferred =
        filteredDeployments.find(
          (d: any) => (d.isLatest || d.status === "READY") && imageStatuses[d.id]?.exists !== false
        ) ||
        filteredDeployments.find((d: any) => d.isLatest || d.status === "READY") ||
        filteredDeployments[0]
      if (preferred && preferred.id !== deploymentId) {
        setDeploymentId(preferred.id)
      }
    }
  }, [spiderName, filteredDeployments, imageStatuses, deploymentId])

  // Check image existence for deployments
  useEffect(() => {
    if (!open || !projectId || isZyte || deployments.length === 0) return
    let active = true
    fetch(`/api/projects/${projectId}/deployments/check-images`)
      .then((r) => r.json())
      .then((data) => {
        if (active && data.success && data.data) {
          setImageStatuses(data.data)
        }
      })
      .catch((err) => console.error("Error checking deployment images:", err))
    return () => {
      active = false
    }
  }, [open, projectId, isZyte, deployments.length])

  // Load project metadata when dialog opens if not passed
  useEffect(() => {
    if (!open || !projectId) return

    setError(null)
    // Auto-select first spider if none selected and crawlers are available
    if (crawlers.length > 0 && !spiderName) {
      setSpiderName(crawlers[0].spiderName)
    } else if (effectiveSpiderName && !spiderName) {
      setSpiderName(effectiveSpiderName)
    }

    if (storages.length > 0 && !storageId) {
      const def = storages.find((st: any) => st.isDefault) || storages[0]
      if (def) setStorageId(def.id)
    }

    // Prefill initial args if provided
    if (initialSpiderArgs && Object.keys(initialSpiderArgs).length > 0) {
      const pairs = Object.entries(initialSpiderArgs).map(([k, v]) => ({
        key: k,
        value: typeof v === "string" ? v : JSON.stringify(v),
      }))
      setArgPairs(pairs)
      setRawArgsJson(JSON.stringify(initialSpiderArgs, null, 2))
    } else if (argPairs.length === 0) {
      setArgPairs([{ key: "", value: "" }])
    }

    async function loadMeta() {
      try {
        const promises: Promise<any>[] = [
          fetch(`/api/projects/${projectId}`),
          fetch(`/api/proxies?enabledOnly=true`),
          fetch(`/api/compute?enabledOnly=true`),
        ]
        if (!passedDeployments) promises.push(fetch(`/api/projects/${projectId}/deployments`))
        if (!passedStorages) promises.push(fetch(`/api/projects/${projectId}/storages`))
        if (!passedCrawlers) promises.push(fetch(`/api/projects/${projectId}/spiders`))

        const results = await Promise.all(promises)
        const projRes = results[0]
        const proxyRes = results[1]
        const computeRes = results[2]

        if (projRes.ok) {
          const p = await projRes.json()
          const data = p.data || p
          if (data.provider === "zyte" || Boolean(data.zyte_project_id)) {
            setIsZyte(true)
          }
        }

        if (proxyRes && proxyRes.ok) {
          const pr = await proxyRes.json()
          const pList = (pr.data || []) as any[]
          setProxyProfiles(pList)
        }

        if (computeRes && computeRes.ok) {
          const cr = await computeRes.json()
          const cTargets = (cr.data || []) as any[]
          setComputeTargets(cTargets)
        }

        let idx = 3
        if (!passedDeployments && results[idx]) {
          const d = await results[idx].json()
          const list = (d.data?.deployments || d.deployments || d.data || []) as any[]
          setDeployments(list)
          if (list.length > 0 && !deploymentId) {
            const latest = list.find((item: any) => item.isLatest || item.status === "READY") || list[0]
            setDeploymentId(latest.id)
          }
          idx++
        }

        if (!passedStorages && results[idx]) {
          const s = await results[idx].json()
          const sList = (s.data?.storages || s.storages || s.data || []) as any[]
          setStorages(sList)
          if (sList.length > 0 && !storageId) {
            const def = sList.find((st: any) => st.isDefault) || sList[0]
            setStorageId(def.id)
          }
          idx++
        }

        if (!passedCrawlers && results[idx]) {
          const cRes = await results[idx].json()
          const cList = (cRes.data?.crawlers || cRes.crawlers || cRes.data || []) as any[]
          setCrawlers(cList)
          // Auto-select first spider if none selected
          if (cList.length > 0 && !spiderName) {
            setSpiderName(cList[0].spiderName)
          }
        }
      } catch (e: any) {
        console.error("Failed to load project metadata:", e)
      }
    }

    loadMeta()
  }, [open, projectId, effectiveSpiderName])

  const addArgPair = () => setArgPairs([...argPairs, { key: "", value: "" }])
  const removeArgPair = (index: number) => setArgPairs(argPairs.filter((_, i) => i !== index))
  const updateArgPair = (index: number, field: "key" | "value", val: string) => {
    const next = [...argPairs]
    next[index][field] = val
    setArgPairs(next)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!spiderName.trim()) {
      setError("Please select or enter a spider name.")
      return
    }

    // Build final arguments object
    let finalArgs: Record<string, any> = {}
    if (argsMode === "kv") {
      for (const pair of argPairs) {
        if (pair.key.trim()) {
          finalArgs[pair.key.trim()] = pair.value
        }
      }
    } else {
      if (rawArgsJson.trim()) {
        try {
          finalArgs = JSON.parse(rawArgsJson)
        } catch {
          setError("Invalid JSON format in Spider Arguments.")
          return
        }
      }
    }

    // If workflow execution is enabled
    if (enableWorkflow && selectedWorkflowId) {
      setLoading(true)
      setError(null)
      try {
        const res = await runWorkflowAction(selectedWorkflowId, finalArgs)
        if (res.success && res.data?.id) {
          const matchedWf = spiderWorkflows.find((w) => w.id === selectedWorkflowId)
          toast.success(`Workflow "${matchedWf?.name || "Workflow"}" queued for execution!`)
          setOpen(false)
          router.push(`/workflows/${selectedWorkflowId}?tab=runs`)
        } else {
          setError(res.error || "Failed to trigger workflow run")
        }
      } catch (err: any) {
        setError(err.message || "Failed to trigger workflow run")
      } finally {
        setLoading(false)
      }
      return
    }

    const cpu = cpuLimit ? parseFloat(cpuLimit) : undefined
    const timeoutSec = timeoutMinutes ? parseInt(timeoutMinutes, 10) * 60 : undefined
    const isZyteDeployment = isZyte || !deploymentId || deploymentId.startsWith("zyte") || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(deploymentId)

    let customProxyUrls: string[] | undefined = undefined
    if (proxyMode === "custom") {
      customProxyUrls = proxyPoolText
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
      if (customProxyUrls.length === 0) {
        setError("Enter at least one proxy URL or switch proxy mode to None.")
        return
      }
    } else if (proxyMode === "profile" && !selectedProxyProfileId) {
      setError("Please select a proxy profile or switch proxy mode to None.")
      return
    }

    setLoading(true)
    setError(null)

    try {
      const res = await createRunAction({
        projectId,
        spiderName: spiderName.trim(),
        deploymentId: isZyteDeployment ? undefined : deploymentId || undefined,
        storageId: storageId || undefined,
        spiderArgs: finalArgs,
        cpuLimit: cpu,
        memoryLimit: memoryLimit.trim() || undefined,
        timeoutSeconds: timeoutSec,
        proxyProfileId: proxyMode === "profile" ? selectedProxyProfileId : undefined,
        proxyUrls: proxyMode === "custom" ? customProxyUrls : undefined,
        proxyRotationStrategy: proxyMode === "custom" ? customRotationStrategy : undefined,
        skipDefaultProxy: proxyMode === "none" ? true : undefined,
        computeTargetId: computeTargetId && computeTargetId !== "__local__" ? computeTargetId : undefined,
        skipDefaultCompute: computeTargetId === "__local__" ? true : undefined,
      })

      if (res.success && res.data?.id) {
        toast.success(`Crawl run queued for "${spiderName}"!`)
        setOpen(false)
        if (onSuccess) {
          onSuccess(res.data.id)
        } else {
          router.push(`/runs/${res.data.id}`)
        }
      } else {
        setError(res.error || "Failed to trigger run")
      }
    } catch (err: any) {
      setError(err.message || "Failed to trigger run")
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          trigger ? (
            (trigger as any)
          ) : (
            <Button size="sm" className="gap-1.5 font-semibold cursor-pointer">
              <Play className="size-3.5 fill-current" />
              <span>{triggerLabel || "Run Spider"}</span>
            </Button>
          )
        }
      />
      <DialogContent className="sm:max-w-lg max-h-[88vh] overflow-y-auto">
        <form onSubmit={handleSubmit}>
          <DialogHeader className="space-y-1 pb-1">
            <div className="flex items-center gap-2">
              <Play className="size-4 text-primary shrink-0" />
              <DialogTitle className="text-base font-semibold">Run Spider</DialogTitle>
            </div>
            <DialogDescription className="text-xs">
              Start a new spider crawl execution job with custom arguments, resources, and storage.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-5 py-3.5">
            {error && (
              <div className="p-3.5 text-xs rounded-md bg-destructive/10 text-destructive border border-destructive/20 font-medium">
                {error}
              </div>
            )}

            {/* Target Spider */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-foreground block">
                Target Spider
              </label>
              {initialSpiderName ? (
                // Explicitly pinned spider (from spider detail page) — read-only
                <div className="flex items-center justify-between p-2.5 rounded-md border border-border bg-muted/30 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-foreground">
                      {spiderName}
                    </span>
                    <Badge variant="info" className="text-xs px-1.5 py-0">
                      Selected
                    </Badge>
                  </div>
                </div>
              ) : crawlers.length > 0 ? (
                <Select value={spiderName} onValueChange={(val: any) => setSpiderName(val || "")}>
                  <SelectTrigger className="font-mono text-xs h-9">
                    <SelectValue placeholder="Select a spider..." />
                  </SelectTrigger>
                  <SelectContent>
                    {crawlers.map((c) => (
                      <SelectItem key={c.id} value={c.spiderName} className="font-mono text-xs">
                        {c.name || c.spiderName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <Input
                  id="spider-name"
                  placeholder="e.g. quotes, products, bbc"
                  value={spiderName}
                  onChange={(e) => setSpiderName(e.target.value)}
                  disabled={loading}
                  className="font-mono text-xs h-9"
                  required
                />
              )}
            </div>

            {/* Workflow Trigger Option (if spider belongs to an enabled workflow) */}
            {spiderWorkflows.length > 0 && (() => {
              const currentWf = spiderWorkflows.find((w) => w.id === selectedWorkflowId) || spiderWorkflows[0]
              return (
                <div className="p-3 rounded-lg border border-primary/30 bg-primary/5 space-y-2.5 transition-all">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="p-1.5 rounded-md bg-primary/10 text-primary shrink-0">
                        <WorkflowIcon className="size-4" />
                      </div>
                      <div className="min-w-0">
                        <Label
                          htmlFor="enable-workflow-switch"
                          className="text-xs font-semibold cursor-pointer flex items-center gap-1.5"
                        >
                          <span>Enable Workflow</span>
                          <Badge variant="outline" className="text-[10px] h-4 px-1 font-normal text-primary border-primary/30">
                            {currentWf?.isStartStep ? "Start Step" : `Step ${currentWf?.stepIndex + 1}`}
                          </Badge>
                        </Label>
                        <p className="text-[11px] text-muted-foreground truncate">
                          {enableWorkflow
                            ? `Running this spider will execute the full "${currentWf?.name}" pipeline.`
                            : `Execute full "${currentWf?.name}" workflow instead of running this spider alone.`}
                        </p>
                      </div>
                    </div>

                    <Switch
                      id="enable-workflow-switch"
                      checked={enableWorkflow}
                      onCheckedChange={setEnableWorkflow}
                      className="cursor-pointer shrink-0"
                    />
                  </div>

                  {enableWorkflow && spiderWorkflows.length > 1 && (
                    <div className="pt-2 border-t border-border/40 space-y-1">
                      <label className="text-[11px] font-medium text-muted-foreground block">
                        Select Workflow to Execute
                      </label>
                      <Select
                        value={selectedWorkflowId}
                        onValueChange={setSelectedWorkflowId}
                      >
                        <SelectTrigger className="h-8 text-xs bg-background">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {spiderWorkflows.map((wf) => (
                            <SelectItem key={wf.id} value={wf.id} className="text-xs">
                              {wf.name} {wf.isStartStep ? "(Start Step)" : `(Step ${wf.stepIndex + 1})`}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  )}
                </div>
              )
            })()}

            {/* Execution Target: Zyte info or Local Docker Select */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                <Layers className="size-3.5 text-muted-foreground" />
                <span>Execution Target</span>
              </label>
              {isZyte ? (
                <div className="p-2.5 text-xs rounded-md border border-border bg-muted/30 text-foreground flex items-center justify-between">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold">Zyte Scrapy Cloud</span>
                      <Badge variant="info" className="text-xs px-1.5 py-0">
                        Latest Deployment
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground font-mono">
                      Executes on Zyte Cloud infrastructure.
                    </p>
                  </div>
                </div>
              ) : filteredDeployments.length === 0 ? (
                <div className="p-2.5 text-xs rounded-md border border-destructive/20 bg-destructive/5 text-destructive">
                  No deployments available for this spider. Please deploy a spider first.
                </div>
              ) : (
                <div className="space-y-2">
                  <Select value={deploymentId} onValueChange={(val: any) => setDeploymentId(val || "")}>
                    <SelectTrigger className="font-mono text-xs">
                      <SelectValue placeholder="Select Docker image...">
                        {(value: any) => {
                          const d = filteredDeployments.find((dep) => dep.id === value)
                          if (!d) return "Select Docker image..."
                          const commitShort = d.gitCommit ? String(d.gitCommit).slice(0, 7) : ""
                          const imgCheck = imageStatuses[d.id]
                          const statusTag = imgCheck
                            ? imgCheck.exists === true
                              ? imgCheck.location === "local"
                                ? " · Local"
                                : " · Registry"
                              : imgCheck.exists === false
                                ? " · Image Missing!"
                                : ""
                            : ""
                          return (
                            `${d.version || "v-latest"}` +
                            (commitShort ? ` (${commitShort})` : "") +
                            (d.isLatest ? " · Latest" : "") +
                            statusTag
                          )
                        }}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {filteredDeployments.map((d) => {
                        const commitShort = d.gitCommit ? String(d.gitCommit).slice(0, 7) : ""
                        const imgCheck = imageStatuses[d.id]
                        const statusTag = imgCheck
                          ? imgCheck.exists === true
                            ? imgCheck.location === "local"
                              ? " [✓ Local]"
                              : " [✓ In Registry]"
                            : imgCheck.exists === false
                              ? " [✗ Missing]"
                              : ""
                          : ""
                        const itemLabel =
                          `${d.version || "v-latest"}` +
                          (commitShort ? ` (${commitShort})` : "") +
                          (d.isLatest ? " · Latest" : "") +
                          statusTag
                        return (
                          <SelectItem
                            key={d.id}
                            value={d.id}
                            label={itemLabel}
                            className="font-mono text-xs"
                          >
                            <span className="truncate max-w-full">{itemLabel}</span>
                          </SelectItem>
                        )
                      })}
                    </SelectContent>
                  </Select>

                  {/* Warning banner if selected deployment's image is missing */}
                  {isSelectedImageMissing && selectedDep && (
                    <div className="p-2.5 rounded-md border border-destructive/30 bg-destructive/10 text-destructive text-xs space-y-1">
                      <div className="flex items-center gap-1.5 font-semibold">
                        <AlertTriangle className="size-3.5 shrink-0" />
                        <span>Docker Image Not Found</span>
                      </div>
                      <p className="text-[11px] leading-relaxed text-muted-foreground font-sans">
                        The image <code className="font-mono text-destructive">{selectedDep.image}</code> was not found in the local Docker daemon or connected registry. Starting this run will fail. Please build or deploy this spider first.
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Storage Destination Selector (if configured) */}
            {storages.length > 0 && (
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                  <HardDrive className="size-3.5 text-muted-foreground" />
                  <span>Output Storage Destination</span>
                </label>
                <Select value={storageId} onValueChange={(val: any) => setStorageId(val || "")}>
                  <SelectTrigger className="text-xs">
                    <SelectValue placeholder="Select storage destination...">
                      {(value: any) => {
                        const s = storages.find((st) => st.id === value)
                        if (!s) return "Select storage destination..."
                        return `${s.name} (${s.type.toUpperCase()})${s.isDefault ? " — Default" : ""}`
                      }}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {storages.map((s) => (
                      <SelectItem key={s.id} value={s.id} className="text-xs">
                        {s.name} ({s.type.toUpperCase()}) {s.isDefault ? "— Default" : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {/* Compute Target Selector (Local Docker vs AWS ECS / GCP Cloud Run) */}
            {!isZyte && computeTargets.length > 0 && (
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                  <Layers className="size-3.5 text-muted-foreground" />
                  <span>Compute Target</span>
                </label>
                <Select
                  value={computeTargetId}
                  onValueChange={(val: any) => setComputeTargetId(val || "__local__")}
                >
                  <SelectTrigger className="text-xs">
                    <SelectValue placeholder="Local Docker">
                      {(value: any) => {
                        if (!value || value === "__local__") return "Local Docker"
                        const ct = computeTargets.find((t) => t.id === value)
                        if (!ct) return selectedCrawler?.defaultComputeTargetName || "Remote Compute"
                        const label = ct.type === "aws_ecs" ? "AWS ECS" : "GCP Cloud Run"
                        const isDef = selectedCrawler?.defaultComputeTargetId === ct.id
                        return `${ct.name} (${label}${ct.region ? ` · ${ct.region}` : ""})${isDef ? " — Spider Default" : ""}`
                      }}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__local__" className="text-xs">
                      Local Docker
                    </SelectItem>
                    {computeTargets.map((ct) => {
                      const label = ct.type === "aws_ecs" ? "AWS ECS" : "GCP Cloud Run"
                      const isDef = selectedCrawler?.defaultComputeTargetId === ct.id
                      return (
                        <SelectItem key={ct.id} value={ct.id} className="text-xs">
                          {ct.name} ({label}{ct.region ? ` · ${ct.region}` : ""})
                          {isDef ? " — Spider Default" : ""}
                        </SelectItem>
                      )
                    })}
                  </SelectContent>
                </Select>
              </div>
            )}

            {/* Proxy Profile / Pool Selector */}
            {!isZyte && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                    <Shield className="size-3.5 text-muted-foreground" />
                    <span>Proxy Configuration</span>
                  </label>
                  <div className="flex items-center gap-1 bg-muted/60 p-0.5 rounded-md text-[11px]">
                    <button
                      type="button"
                      onClick={() => setProxyMode("none")}
                      className={`px-2 py-0.5 rounded cursor-pointer ${
                        proxyMode === "none" ? "bg-card font-semibold shadow-xs" : "text-muted-foreground"
                      }`}
                    >
                      None
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setProxyMode("profile")
                        if (!selectedProxyProfileId && proxyProfiles.length > 0) {
                          const spiderDef = selectedCrawler?.defaultProxyProfileId
                          const def =
                            (spiderDef && proxyProfiles.find((p) => p.id === spiderDef)) ||
                            proxyProfiles[0]
                          setSelectedProxyProfileId(def.id)
                        }
                      }}
                      className={`px-2 py-0.5 rounded cursor-pointer ${
                        proxyMode === "profile" ? "bg-card font-semibold shadow-xs" : "text-muted-foreground"
                      }`}
                    >
                      Profile
                    </button>
                    <button
                      type="button"
                      onClick={() => setProxyMode("custom")}
                      className={`px-2 py-0.5 rounded cursor-pointer ${
                        proxyMode === "custom" ? "bg-card font-semibold shadow-xs" : "text-muted-foreground"
                      }`}
                    >
                      Custom Pool
                    </button>
                  </div>
                </div>

                {proxyMode === "profile" && (
                  proxyProfiles.length > 0 ? (
                    <Select
                      value={selectedProxyProfileId}
                      onValueChange={(val: any) => setSelectedProxyProfileId(val || "")}
                    >
                      <SelectTrigger className="text-xs">
                        <SelectValue placeholder="Select proxy profile...">
                          {(value: any) => {
                            const p = proxyProfiles.find((pr) => pr.id === value)
                            if (!p) return selectedCrawler?.defaultProxyProfileName || "Select proxy profile..."
                            const isSpiderDefault = selectedCrawler?.defaultProxyProfileId === p.id
                            return `${p.name} (${p.activeProxies} ${p.activeProxies === 1 ? "proxy" : "proxies"} · ${p.rotationStrategy})${isSpiderDefault ? " — Spider Default" : ""}`
                          }}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        {proxyProfiles.map((p) => {
                          const isSpiderDefault = selectedCrawler?.defaultProxyProfileId === p.id
                          return (
                            <SelectItem key={p.id} value={p.id} className="text-xs">
                              {p.name} ({p.activeProxies} {p.activeProxies === 1 ? "proxy" : "proxies"} · {p.rotationStrategy})
                              {isSpiderDefault ? " — Spider Default" : ""}
                            </SelectItem>
                          )
                        })}
                      </SelectContent>
                    </Select>
                  ) : (
                    <p className="text-[11px] text-muted-foreground rounded-md border border-dashed border-border p-2.5">
                      No proxy profiles configured yet. Create one in{" "}
                      <a href="/proxies" className="text-primary underline font-medium">
                        Proxies
                      </a>{" "}
                      or use Custom Pool.
                    </p>
                  )
                )}

                {proxyMode === "custom" && (
                  <div className="space-y-2 rounded-md border border-border bg-muted/20 p-2.5">
                    <textarea
                      value={proxyPoolText}
                      onChange={(e) => setProxyPoolText(e.target.value)}
                      rows={3}
                      placeholder={"http://user:pass@proxy1.example.com:8080\nhttp://user:pass@proxy2.example.com:8080"}
                      className="w-full p-2 text-xs font-mono rounded-md border border-border bg-card text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                    />
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-muted-foreground">
                        One proxy URL per line
                      </span>
                      <Select
                        value={customRotationStrategy}
                        onValueChange={(v: any) => v && setCustomRotationStrategy(v)}
                      >
                        <SelectTrigger className="h-7 w-36 text-[11px]">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="round_robin" className="text-xs">Round Robin</SelectItem>
                          <SelectItem value="random" className="text-xs">Random</SelectItem>
                          <SelectItem value="sticky" className="text-xs">Sticky</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Advanced Settings in a Collapsible Container to reduce clutter */}
            <details className="group rounded-md border border-border/70 bg-muted/20 p-3 text-xs transition-colors">
              <summary className="font-semibold text-foreground cursor-pointer flex items-center justify-between list-none select-none">
                <span className="flex items-center gap-1.5">
                  <Sliders className="size-3.5 text-primary" />
                  <span>Advanced Settings (Arguments & Limits)</span>
                </span>
                <span className="text-muted-foreground text-xs group-open:rotate-180 transition-transform">
                  ▼
                </span>
              </summary>

              <div className="space-y-3.5 pt-3 mt-2 border-t border-border/50">
                {/* Spider Arguments */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-foreground">
                      Spider Arguments (-a key=value)
                    </label>
                    <div className="flex items-center gap-1 bg-muted/60 p-0.5 rounded-md text-xs">
                      <button
                        type="button"
                        onClick={() => setArgsMode("kv")}
                        className={`px-2 py-0.5 rounded cursor-pointer ${argsMode === "kv" ? "bg-card font-semibold shadow-xs" : "text-muted-foreground"
                          }`}
                      >
                        Form
                      </button>
                      <button
                        type="button"
                        onClick={() => setArgsMode("json")}
                        className={`px-2 py-0.5 rounded cursor-pointer ${argsMode === "json" ? "bg-card font-semibold shadow-xs" : "text-muted-foreground"
                          }`}
                      >
                        JSON
                      </button>
                    </div>
                  </div>

                  {argsMode === "kv" ? (
                    <div className="space-y-2">
                      {argPairs.map((pair, idx) => (
                        <div key={idx} className="flex items-center gap-2">
                          <Input
                            placeholder="key"
                            value={pair.key}
                            onChange={(e) => updateArgPair(idx, "key", e.target.value)}
                            className="font-mono text-xs flex-1 h-8"
                          />
                          <Input
                            placeholder="value"
                            value={pair.value}
                            onChange={(e) => updateArgPair(idx, "value", e.target.value)}
                            className="font-mono text-xs flex-1 h-8"
                          />
                          {argPairs.length > 1 && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-xs"
                              onClick={() => removeArgPair(idx)}
                              className="text-muted-foreground hover:text-destructive cursor-pointer h-8 w-8"
                            >
                              <Trash2 className="size-3" />
                            </Button>
                          )}
                        </div>
                      ))}
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        onClick={addArgPair}
                        className="gap-1 text-xs text-muted-foreground cursor-pointer"
                      >
                        <Plus className="size-3" />
                        <span>Add Argument</span>
                      </Button>
                    </div>
                  ) : (
                    <textarea
                      value={rawArgsJson}
                      onChange={(e) => setRawArgsJson(e.target.value)}
                      placeholder='{"category": "books", "start_page": 1}'
                      rows={3}
                      className="w-full p-2 text-xs font-mono rounded-md border border-border bg-card text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                    />
                  )}
                </div>

                {/* Container Limits */}
                <div className="grid grid-cols-3 gap-2.5 pt-2 border-t border-border/40">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-muted-foreground flex items-center gap-1">
                      <Cpu className="size-2.5" />
                      <span>CPU Limit</span>
                    </label>
                    <Input
                      value={cpuLimit}
                      onChange={(e) => setCpuLimit(e.target.value)}
                      placeholder="1.0"
                      className="font-mono text-xs h-8"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-muted-foreground flex items-center gap-1">
                      <Layers className="size-2.5" />
                      <span>Memory</span>
                    </label>
                    <Input
                      value={memoryLimit}
                      onChange={(e) => setMemoryLimit(e.target.value)}
                      placeholder="512m"
                      className="font-mono text-xs h-8"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-muted-foreground flex items-center gap-1">
                      <Clock className="size-2.5" />
                      <span>Timeout (min)</span>
                    </label>
                    <Input
                      type="number"
                      value={timeoutMinutes}
                      onChange={(e) => setTimeoutMinutes(e.target.value)}
                      placeholder="30"
                      className="font-mono text-xs h-8"
                    />
                  </div>
                </div>

              </div>
            </details>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setOpen(false)}
              disabled={loading}
              className="cursor-pointer"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={loading || !spiderName.trim()}
              className="gap-1.5 font-semibold cursor-pointer"
            >
              {loading ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Play className="size-3.5 fill-current" />
              )}
              <span>Start Crawl Run</span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
