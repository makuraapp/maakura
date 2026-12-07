"use client"

import { useState, useEffect } from "react"
import { Server, Cloud, Loader2, AlertCircle, Lock } from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { toast } from "sonner"
import {
  createComputeTargetAction,
  updateComputeTargetAction,
} from "../actions/compute-actions"
import type { ComputeTarget, ComputeTargetType } from "../types"

interface ComputeTargetDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  targetToEdit?: ComputeTarget | null
  onSuccess?: () => void
}

export function ComputeTargetDialog({
  open,
  onOpenChange,
  targetToEdit,
  onSuccess,
}: ComputeTargetDialogProps) {
  const isEditing = Boolean(targetToEdit)

  const [name, setName] = useState("")
  const [description, setDescription] = useState("")
  const [type, setType] = useState<ComputeTargetType>("aws_ecs")
  const [enabled, setEnabled] = useState(true)

  // AWS ECS Fargate fields
  const [awsRegion, setAwsRegion] = useState("us-east-1")
  const [awsCluster, setAwsCluster] = useState("")
  const [awsTaskDef, setAwsTaskDef] = useState("")
  const [awsContainerName, setAwsContainerName] = useState("crawler")
  const [awsSubnets, setAwsSubnets] = useState("")
  const [awsSecurityGroups, setAwsSecurityGroups] = useState("")
  const [awsAssignPublicIp, setAwsAssignPublicIp] = useState(true)
  const [awsLaunchType, setAwsLaunchType] = useState<"FARGATE" | "FARGATE_SPOT">("FARGATE")
  const [awsLogGroup, setAwsLogGroup] = useState("")
  const [awsAccessKeyId, setAwsAccessKeyId] = useState("")
  const [awsSecretAccessKey, setAwsSecretAccessKey] = useState("")
  const [awsSessionToken, setAwsSessionToken] = useState("")

  // GCP Cloud Run Jobs fields
  const [gcpProjectId, setGcpProjectId] = useState("")
  const [gcpRegion, setGcpRegion] = useState("us-central1")
  const [gcpJobName, setGcpJobName] = useState("")
  const [gcpContainerName, setGcpContainerName] = useState("")
  const [gcpServiceAccountJson, setGcpServiceAccountJson] = useState("")

  // Shared optional ingest callback URL (for streaming items/logs back to Maakura)
  const [ingestBaseUrl, setIngestBaseUrl] = useState("")

  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setError(null)
    setAwsAccessKeyId("")
    setAwsSecretAccessKey("")
    setAwsSessionToken("")
    setGcpServiceAccountJson("")

    if (targetToEdit) {
      setName(targetToEdit.name)
      setDescription(targetToEdit.description || "")
      setType(targetToEdit.type)
      setEnabled(targetToEdit.enabled)
      const cfg = targetToEdit.config || {}
      setIngestBaseUrl(cfg.ingestBaseUrl || "")

      if (targetToEdit.type === "aws_ecs") {
        setAwsRegion(cfg.region || "us-east-1")
        setAwsCluster(cfg.cluster || "")
        setAwsTaskDef(cfg.taskDefinition || "")
        setAwsContainerName(cfg.containerName || "crawler")
        setAwsSubnets(Array.isArray(cfg.subnets) ? cfg.subnets.join(", ") : "")
        setAwsSecurityGroups(
          Array.isArray(cfg.securityGroups) ? cfg.securityGroups.join(", ") : ""
        )
        setAwsAssignPublicIp(cfg.assignPublicIp !== false)
        setAwsLaunchType(cfg.launchType === "FARGATE_SPOT" ? "FARGATE_SPOT" : "FARGATE")
        setAwsLogGroup(cfg.logGroup || "")
      } else {
        setGcpProjectId(cfg.projectId || "")
        setGcpRegion(cfg.region || "us-central1")
        setGcpJobName(cfg.jobName || "")
        setGcpContainerName(cfg.containerName || "")
      }
    } else {
      setName("")
      setDescription("")
      setType("aws_ecs")
      setEnabled(true)
      setAwsRegion("us-east-1")
      setAwsCluster("")
      setAwsTaskDef("")
      setAwsContainerName("crawler")
      setAwsSubnets("")
      setAwsSecurityGroups("")
      setAwsAssignPublicIp(true)
      setAwsLaunchType("FARGATE")
      setAwsLogGroup("")
      setGcpProjectId("")
      setGcpRegion("us-central1")
      setGcpJobName("")
      setGcpContainerName("")
      setIngestBaseUrl(
        typeof window !== "undefined" ? window.location.origin : ""
      )
    }
  }, [open, targetToEdit])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)

    const config: Record<string, any> =
      type === "aws_ecs"
        ? {
            region: awsRegion.trim(),
            cluster: awsCluster.trim(),
            taskDefinition: awsTaskDef.trim(),
            containerName: awsContainerName.trim(),
            subnets: awsSubnets
              .split(/[,\n]/)
              .map((s) => s.trim())
              .filter(Boolean),
            securityGroups: awsSecurityGroups
              .split(/[,\n]/)
              .map((s) => s.trim())
              .filter(Boolean),
            assignPublicIp: awsAssignPublicIp,
            launchType: awsLaunchType,
            logGroup: awsLogGroup.trim() || undefined,
            ingestBaseUrl: ingestBaseUrl.trim() || undefined,
          }
        : {
            projectId: gcpProjectId.trim(),
            region: gcpRegion.trim(),
            jobName: gcpJobName.trim(),
            containerName: gcpContainerName.trim() || undefined,
            ingestBaseUrl: ingestBaseUrl.trim() || undefined,
          }

    const credentials =
      type === "aws_ecs"
        ? awsAccessKeyId.trim() || awsSecretAccessKey.trim()
          ? {
              accessKeyId: awsAccessKeyId.trim(),
              secretAccessKey: awsSecretAccessKey.trim(),
              sessionToken: awsSessionToken.trim() || undefined,
            }
          : null
        : gcpServiceAccountJson.trim()
          ? { serviceAccountJson: gcpServiceAccountJson.trim() }
          : null

    setSaving(true)
    try {
      const payload = {
        name: name.trim(),
        description: description.trim() || null,
        type,
        config,
        credentials,
        enabled,
      }

      const res =
        isEditing && targetToEdit
          ? await updateComputeTargetAction(targetToEdit.id, payload)
          : await createComputeTargetAction(payload)

      if (res.success) {
        toast.success(isEditing ? "Compute target updated." : "Compute target created.")
        onOpenChange(false)
        onSuccess?.()
      } else {
        setError(res.error || "Failed to save compute target.")
      }
    } catch (err: any) {
      setError(err?.message || "Failed to save compute target.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <form onSubmit={handleSubmit}>
          <DialogHeader className="space-y-1 pb-2">
            <div className="flex items-center gap-2">
              <Server className="size-4 text-primary shrink-0" />
              <DialogTitle className="text-base font-semibold">
                {isEditing ? "Edit Compute Target" : "New Remote Compute Target"}
              </DialogTitle>
            </div>
            <DialogDescription className="text-xs">
              Configure AWS ECS Fargate or Google Cloud Run Jobs to execute spider containers remotely. Credentials are encrypted with AES-256-GCM.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-3">
            {error && (
              <div className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                <AlertCircle className="size-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {/* Provider Selector */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setType("aws_ecs")}
                className={`flex items-center gap-2.5 p-3 rounded-lg border text-left transition-all cursor-pointer ${
                  type === "aws_ecs"
                    ? "border-primary bg-primary/5 ring-1 ring-primary/30"
                    : "border-border bg-card hover:bg-muted/40"
                }`}
              >
                <Cloud className="size-4 text-amber-500 shrink-0" />
                <div>
                  <p className="text-xs font-semibold">AWS ECS Fargate</p>
                  <p className="text-[11px] text-muted-foreground">
                    Serverless containers on AWS
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setType("gcp_cloud_run")}
                className={`flex items-center gap-2.5 p-3 rounded-lg border text-left transition-all cursor-pointer ${
                  type === "gcp_cloud_run"
                    ? "border-primary bg-primary/5 ring-1 ring-primary/30"
                    : "border-border bg-card hover:bg-muted/40"
                }`}
              >
                <Cloud className="size-4 text-blue-500 shrink-0" />
                <div>
                  <p className="text-xs font-semibold">Google Cloud Run Jobs</p>
                  <p className="text-[11px] text-muted-foreground">
                    Serverless containers on GCP
                  </p>
                </div>
              </button>
            </div>

            {/* Name & Description */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="ct-name" className="text-xs font-semibold">
                  Target Name
                </Label>
                <Input
                  id="ct-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={type === "aws_ecs" ? "e.g. AWS Fargate US-East" : "e.g. GCP Cloud Run US-Central"}
                  className="text-xs h-9"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ct-desc" className="text-xs font-semibold">
                  Description (Optional)
                </Label>
                <Input
                  id="ct-desc"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Production remote container runner"
                  className="text-xs h-9"
                />
              </div>
            </div>

            {type === "aws_ecs" ? (
              <div className="space-y-3 rounded-lg border border-border bg-muted/20 p-3.5">
                <p className="text-xs font-semibold">AWS ECS Fargate Configuration</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs">AWS Region</Label>
                    <Input
                      value={awsRegion}
                      onChange={(e) => setAwsRegion(e.target.value)}
                      placeholder="us-east-1"
                      className="font-mono text-xs h-8"
                      required
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">ECS Cluster</Label>
                    <Input
                      value={awsCluster}
                      onChange={(e) => setAwsCluster(e.target.value)}
                      placeholder="maakura-cluster"
                      className="font-mono text-xs h-8"
                      required
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Task Definition (family or ARN)</Label>
                    <Input
                      value={awsTaskDef}
                      onChange={(e) => setAwsTaskDef(e.target.value)}
                      placeholder="maakura-crawler:1"
                      className="font-mono text-xs h-8"
                      required
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Container Name (in Task Def)</Label>
                    <Input
                      value={awsContainerName}
                      onChange={(e) => setAwsContainerName(e.target.value)}
                      placeholder="crawler"
                      className="font-mono text-xs h-8"
                      required
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs">VPC Subnets (comma-separated)</Label>
                    <Input
                      value={awsSubnets}
                      onChange={(e) => setAwsSubnets(e.target.value)}
                      placeholder="subnet-0123456789abcdef0, subnet-..."
                      className="font-mono text-xs h-8"
                      required
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Security Groups (optional)</Label>
                    <Input
                      value={awsSecurityGroups}
                      onChange={(e) => setAwsSecurityGroups(e.target.value)}
                      placeholder="sg-0123456789abcdef0"
                      className="font-mono text-xs h-8"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                  <div className="space-y-1">
                    <Label className="text-xs">Capacity / Launch Type</Label>
                    <Select
                      value={awsLaunchType}
                      onValueChange={(v) => setAwsLaunchType(v as "FARGATE" | "FARGATE_SPOT")}
                    >
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="FARGATE" className="text-xs">Fargate (On-Demand)</SelectItem>
                        <SelectItem value="FARGATE_SPOT" className="text-xs">Fargate Spot</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">CloudWatch Log Group (opt)</Label>
                    <Input
                      value={awsLogGroup}
                      onChange={(e) => setAwsLogGroup(e.target.value)}
                      placeholder="/ecs/maakura-crawler"
                      className="font-mono text-xs h-8"
                    />
                  </div>
                  <div className="flex items-center gap-2 h-8">
                    <Switch
                      id="aws-pub-ip"
                      checked={awsAssignPublicIp}
                      onCheckedChange={setAwsAssignPublicIp}
                      size="sm"
                    />
                    <Label htmlFor="aws-pub-ip" className="text-xs cursor-pointer">
                      Assign Public IP
                    </Label>
                  </div>
                </div>

                {/* AWS Credentials */}
                <div className="pt-2 border-t border-border/60 space-y-2">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-semibold flex items-center gap-1.5">
                      <Lock className="size-3 text-muted-foreground" />
                      <span>AWS IAM Credentials</span>
                    </Label>
                    {isEditing && targetToEdit?.hasCredentials && (
                      <span className="text-[11px] text-emerald-600 dark:text-emerald-400">
                        Saved ({targetToEdit.credentialsPreview}) — leave blank to keep
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <Input
                      value={awsAccessKeyId}
                      onChange={(e) => setAwsAccessKeyId(e.target.value)}
                      placeholder="AWS Access Key ID (optional if worker uses IAM role)"
                      className="font-mono text-xs h-8"
                    />
                    <Input
                      type="password"
                      value={awsSecretAccessKey}
                      onChange={(e) => setAwsSecretAccessKey(e.target.value)}
                      placeholder="AWS Secret Access Key"
                      className="font-mono text-xs h-8"
                    />
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-3 rounded-lg border border-border bg-muted/20 p-3.5">
                <p className="text-xs font-semibold">Google Cloud Run Jobs Configuration</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs">GCP Project ID</Label>
                    <Input
                      value={gcpProjectId}
                      onChange={(e) => setGcpProjectId(e.target.value)}
                      placeholder="my-gcp-project-123"
                      className="font-mono text-xs h-8"
                      required
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Region</Label>
                    <Input
                      value={gcpRegion}
                      onChange={(e) => setGcpRegion(e.target.value)}
                      placeholder="us-central1"
                      className="font-mono text-xs h-8"
                      required
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Cloud Run Job Name</Label>
                    <Input
                      value={gcpJobName}
                      onChange={(e) => setGcpJobName(e.target.value)}
                      placeholder="maakura-crawler-job"
                      className="font-mono text-xs h-8"
                      required
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Container Name (optional)</Label>
                    <Input
                      value={gcpContainerName}
                      onChange={(e) => setGcpContainerName(e.target.value)}
                      placeholder="crawler"
                      className="font-mono text-xs h-8"
                    />
                  </div>
                </div>

                {/* GCP Service Account JSON */}
                <div className="pt-2 border-t border-border/60 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-semibold flex items-center gap-1.5">
                      <Lock className="size-3 text-muted-foreground" />
                      <span>GCP Service Account Key (JSON)</span>
                    </Label>
                    {isEditing && targetToEdit?.hasCredentials && (
                      <span className="text-[11px] text-emerald-600 dark:text-emerald-400">
                        Saved ({targetToEdit.credentialsPreview}) — leave blank to keep
                      </span>
                    )}
                  </div>
                  <textarea
                    value={gcpServiceAccountJson}
                    onChange={(e) => setGcpServiceAccountJson(e.target.value)}
                    rows={4}
                    placeholder='{"type": "service_account", "project_id": "...", "client_email": "...", "private_key": "-----BEGIN PRIVATE KEY-----\n..."}'
                    className="w-full rounded-md border border-border bg-background p-2 font-mono text-[11px] text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                  />
                </div>
              </div>
            )}

            {/* Ingest Base URL */}
            <div className="space-y-1.5">
              <Label htmlFor="ct-ingest-url" className="text-xs font-semibold">
                Maakura Public URL (for remote item &amp; log streaming)
              </Label>
              <Input
                id="ct-ingest-url"
                value={ingestBaseUrl}
                onChange={(e) => setIngestBaseUrl(e.target.value)}
                placeholder="https://maakura.example.com"
                className="font-mono text-xs h-9"
              />
              <p className="text-[11px] text-muted-foreground">
                Remote containers stream scraped items, logs, and stats back to{" "}
                <code className="font-mono">/api/runs/&lt;id&gt;/ingest</code> using a signed per-run token.
              </p>
            </div>

            {/* Enabled Toggle */}
            <div className="flex items-center justify-between rounded-lg border border-border bg-muted/20 p-3">
              <div className="flex items-center gap-3">
                <Switch
                  id="ct-enabled"
                  checked={enabled}
                  onCheckedChange={setEnabled}
                  size="sm"
                />
                <Label htmlFor="ct-enabled" className="text-xs font-medium cursor-pointer">
                  Compute Target Enabled
                </Label>
              </div>
              <span className="text-[11px] text-muted-foreground">
                Assign per spider in Spider Settings or per run
              </span>
            </div>
          </div>

          <DialogFooter className="pt-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenChange(false)}
              disabled={saving}
              className="cursor-pointer"
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={saving} className="gap-1.5 cursor-pointer">
              {saving && <Loader2 className="size-3.5 animate-spin" />}
              <span>{isEditing ? "Save Changes" : "Create Target"}</span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
