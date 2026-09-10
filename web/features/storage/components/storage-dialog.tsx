"use client"

import { useState } from "react"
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
import { PasswordInput } from "@/components/ui/password-input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Database, HardDrive, Cloud, Loader2, CheckCircle2, AlertCircle } from "lucide-react"
import { toast } from "sonner"
import { createStorageAction, updateStorageAction, testStorageConnectionAction } from "../actions/storage-actions"
import type { Storage, StorageType, OutputFormat } from "../types"

interface StorageDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  projectId: string
  storageToEdit?: Storage | null
  onSuccess?: () => void
}

export function StorageDialog({
  open,
  onOpenChange,
  projectId,
  storageToEdit,
  onSuccess,
}: StorageDialogProps) {
  const isEditing = Boolean(storageToEdit)

  const [name, setName] = useState(storageToEdit?.name || "")
  const [type, setType] = useState<StorageType>(storageToEdit?.type || "s3")
  const [format, setFormat] = useState<OutputFormat>(
    (storageToEdit?.config?.format as OutputFormat) || "JSONL"
  )
  const [isDefault, setIsDefault] = useState(storageToEdit?.isDefault || false)

  // S3 fields
  const [bucket, setBucket] = useState(storageToEdit?.config?.bucket || "")
  const [region, setRegion] = useState(storageToEdit?.config?.region || "us-east-1")
  const [endpoint, setEndpoint] = useState(storageToEdit?.config?.endpoint || "")
  const [prefix, setPrefix] = useState(storageToEdit?.config?.prefix || "")
  const [accessKeyId, setAccessKeyId] = useState("")
  const [secretAccessKey, setSecretAccessKey] = useState("")

  // Filesystem fields
  const [basePath, setBasePath] = useState(storageToEdit?.config?.basePath || "./data/crawls")

  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<{ success: boolean; message: string } | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const handleTestConnection = async () => {
    setTesting(true)
    setTestResult(null)
    try {
      const configPayload: any = { format }
      const credsPayload: any = {}

      if (type === "s3") {
        configPayload.bucket = bucket
        configPayload.region = region
        configPayload.endpoint = endpoint || undefined
        configPayload.prefix = prefix || undefined
        if (accessKeyId) credsPayload.accessKeyId = accessKeyId
        if (secretAccessKey) credsPayload.secretAccessKey = secretAccessKey
      } else if (type === "filesystem") {
        configPayload.basePath = basePath
      }

      const res = await testStorageConnectionAction({
        type,
        config: configPayload,
        credentials: Object.keys(credsPayload).length > 0 ? credsPayload : undefined,
      })

      if (res.success) {
        setTestResult({ success: true, message: res.message || "Connection verified!" })
        toast.success(res.message || "Storage connection verified")
      } else {
        setTestResult({ success: false, message: res.error || "Connection failed" })
        toast.error(res.error || "Storage test failed")
      }
    } catch (e: any) {
      setTestResult({ success: false, message: e.message })
      toast.error(e.message)
    } finally {
      setTesting(false)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) {
      toast.error("Please enter a name for this storage destination")
      return
    }

    if (type === "s3" && !bucket.trim()) {
      toast.error("Please provide an S3 bucket name")
      return
    }

    setSubmitting(true)
    try {
      const configPayload: any = { format }
      const credsPayload: any = {}

      if (type === "s3") {
        configPayload.bucket = bucket.trim()
        configPayload.region = region.trim() || "us-east-1"
        if (endpoint.trim()) configPayload.endpoint = endpoint.trim()
        if (prefix.trim()) configPayload.prefix = prefix.trim()
        if (accessKeyId.trim()) credsPayload.accessKeyId = accessKeyId.trim()
        if (secretAccessKey.trim()) credsPayload.secretAccessKey = secretAccessKey.trim()
      } else if (type === "filesystem") {
        configPayload.basePath = basePath.trim() || "./data/crawls"
      }

      let res
      if (isEditing && storageToEdit) {
        res = await updateStorageAction(storageToEdit.id, projectId, {
          name: name.trim(),
          config: configPayload,
          credentials: Object.keys(credsPayload).length > 0 ? credsPayload : undefined,
          isDefault,
        })
      } else {
        res = await createStorageAction(projectId, {
          name: name.trim(),
          type,
          config: configPayload,
          credentials: Object.keys(credsPayload).length > 0 ? credsPayload : undefined,
          isDefault,
        })
      }

      if (res.success) {
        toast.success(isEditing ? "Storage destination updated" : "Storage destination created")
        onOpenChange(false)
        onSuccess?.()
      } else {
        toast.error(res.error || "Failed to save storage")
      }
    } catch (err: any) {
      toast.error(err.message || "An error occurred")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader className="space-y-1 pb-1">
          <div className="flex items-center gap-2">
            <Database className="size-4 text-primary shrink-0" />
            <DialogTitle className="text-base font-semibold">
              {isEditing ? "Edit Storage Destination" : "Add Storage Destination"}
            </DialogTitle>
          </div>
          <DialogDescription className="text-xs">
            Configure where Scrapy crawler output items are automatically streamed and stored.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-5 py-3">
          {/* Storage Type Selector */}
          {!isEditing && (
            <div className="space-y-2.5">
              <Label>Storage Provider</Label>
              <div className="grid grid-cols-3 gap-3">
                <button
                  type="button"
                  onClick={() => setType("s3")}
                  className={`flex flex-col items-center justify-center p-3 rounded-sm border text-center transition-all cursor-pointer ${type === "s3"
                    ? "border-primary bg-primary/10 text-primary font-semibold shadow-xs"
                    : "border-border bg-card hover:bg-muted/50 text-muted-foreground"
                    }`}
                >
                  <Cloud className="size-5 mb-1.5" />
                  <span className="text-xs">S3 / Object Store</span>
                </button>

                <button
                  type="button"
                  onClick={() => setType("postgres")}
                  className={`flex flex-col items-center justify-center p-3 rounded-sm border text-center transition-all cursor-pointer ${type === "postgres"
                    ? "border-primary bg-primary/10 text-primary font-semibold shadow-xs"
                    : "border-border bg-card hover:bg-muted/50 text-muted-foreground"
                    }`}
                >
                  <Database className="size-5 mb-1.5" />
                  <span className="text-xs">PostgreSQL DB</span>
                </button>

                <button
                  type="button"
                  onClick={() => setType("filesystem")}
                  className={`flex flex-col items-center justify-center p-3 rounded-sm border text-center transition-all cursor-pointer ${type === "filesystem"
                    ? "border-primary bg-primary/10 text-primary font-semibold shadow-xs"
                    : "border-border bg-card hover:bg-muted/50 text-muted-foreground"
                    }`}
                >
                  <HardDrive className="size-5 mb-1.5" />
                  <span className="text-xs">Local Filesystem</span>
                </button>
              </div>
            </div>
          )}

          {/* Storage Name */}
          <div className="space-y-2">
            <Label htmlFor="storage-name">Destination Name</Label>
            <Input
              id="storage-name"
              placeholder="e.g. Production Data Lake (S3)"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="h-9"
              required
            />
          </div>

          {/* Output Format */}
          <div className="space-y-2">
            <Label htmlFor="output-format">Output Format</Label>
            <Select
              value={format}
              onValueChange={(val: any) => val && setFormat(val as OutputFormat)}
            >
              <SelectTrigger id="output-format" className="w-full h-9 text-xs font-sans">
                <SelectValue placeholder="Select format" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="JSONL" className="text-xs">
                  JSON Lines (.jsonl) — Recommended for large streams
                </SelectItem>
                <SelectItem value="JSON" className="text-xs">
                  Standard JSON Array (.json)
                </SelectItem>
                <SelectItem value="CSV" className="text-xs">
                  CSV Tabular (.csv)
                </SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* S3 Specific Configuration */}
          {type === "s3" && (
            <div className="space-y-3 p-3.5 rounded-sm border border-border bg-muted/20">
              <div className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                <Cloud className="size-3.5 text-primary" />
                <span>S3 & Compatible Object Storage Settings</span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="s3-bucket" className="text-xs">
                    Bucket Name *
                  </Label>
                  <Input
                    id="s3-bucket"
                    placeholder="my-crawl-bucket"
                    value={bucket}
                    onChange={(e) => setBucket(e.target.value)}
                    required
                  />
                </div>

                <div className="space-y-1">
                  <Label htmlFor="s3-region" className="text-xs">
                    Region
                  </Label>
                  <Input
                    id="s3-region"
                    placeholder="us-east-1"
                    value={region}
                    onChange={(e) => setRegion(e.target.value)}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="s3-endpoint" className="text-xs">
                    Endpoint URL (Optional)
                  </Label>
                  <Input
                    id="s3-endpoint"
                    placeholder="https://s3.amazonaws.com or MinIO"
                    value={endpoint}
                    onChange={(e) => setEndpoint(e.target.value)}
                  />
                </div>

                <div className="space-y-1">
                  <Label htmlFor="s3-prefix" className="text-xs">
                    Object Key Prefix (Optional)
                  </Label>
                  <Input
                    id="s3-prefix"
                    placeholder="crawls/data"
                    value={prefix}
                    onChange={(e) => setPrefix(e.target.value)}
                  />
                </div>
              </div>

              <div className="border-t border-border/60 pt-2 space-y-2">
                <div className="text-xs text-muted-foreground">
                  Credentials are encrypted at rest with AES-256-GCM and never exposed via APIs.
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label htmlFor="s3-access-key" className="text-xs">
                      Access Key ID
                    </Label>
                    <Input
                      id="s3-access-key"
                      placeholder={storageToEdit?.credentials?.accessKeyId || "AKIA..."}
                      value={accessKeyId}
                      onChange={(e) => setAccessKeyId(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="s3-secret-key" className="text-xs">
                      Secret Access Key
                    </Label>
                    <PasswordInput
                      id="s3-secret-key"
                      placeholder={storageToEdit?.credentials?.hasSecretKey ? "••••••••••••" : "Secret..."}
                      value={secretAccessKey}
                      onChange={(e) => setSecretAccessKey(e.target.value)}
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Filesystem Specific Configuration */}
          {type === "filesystem" && (
            <div className="space-y-3 p-3.5 rounded-sm border border-border bg-muted/20">
              <div className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                <HardDrive className="size-3.5 text-primary" />
                <span>Local Filesystem Settings</span>
              </div>
              <div className="space-y-1">
                <Label htmlFor="fs-base-path" className="text-xs">
                  Base Storage Directory
                </Label>
                <Input
                  id="fs-base-path"
                  placeholder="./data/crawls or /var/crawls"
                  value={basePath}
                  onChange={(e) => setBasePath(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  Output will be saved deterministically to <code>projects/&#123;projectId&#125;/runs/&#123;runId&#125;/items.{format.toLowerCase()}</code>.
                </p>
              </div>
            </div>
          )}

          {/* PostgreSQL Specific Info */}
          {type === "postgres" && (
            <div className="p-3.5 rounded-sm border border-border bg-muted/20 text-xs text-muted-foreground leading-relaxed">
              Items will be ingested in batches directly into the PostgreSQL database (<code>crawl_items</code>) and can be browsed in real-time in the web UI.
            </div>
          )}

          {/* Default Toggle */}
          <div className="flex items-center justify-between p-3 rounded-sm border border-border bg-card">
            <div>
              <div className="text-xs font-medium text-foreground">Default Project Storage</div>
              <div className="text-xs text-muted-foreground">
                Automatically use this storage destination for all new crawler runs.
              </div>
            </div>
            <Switch checked={isDefault} onCheckedChange={setIsDefault} />
          </div>

          {/* Test Connection Result Banner */}
          {testResult && (
            <div
              className={`p-3 rounded-sm flex items-center gap-2 text-xs ${testResult.success
                ? "bg-emerald-500/10 text-emerald-600 border border-emerald-500/20 dark:text-emerald-400"
                : "bg-destructive/10 text-destructive border border-destructive/20"
                }`}
            >
              {testResult.success ? (
                <CheckCircle2 className="size-4 shrink-0 text-emerald-400" />
              ) : (
                <AlertCircle className="size-4 shrink-0 text-rose-400" />
              )}
              <span>{testResult.message}</span>
            </div>
          )}

          <DialogFooter className="flex items-center justify-between gap-3 pt-3 sm:justify-between">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleTestConnection}
              disabled={testing || submitting}
              className="gap-1.5 cursor-pointer"
            >
              {testing && <Loader2 className="size-3.5 animate-spin" />}
              <span>Test Connection</span>
            </Button>

            <div className="flex items-center gap-3">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onOpenChange(false)}
                disabled={submitting}
                className="cursor-pointer"
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={submitting} className="cursor-pointer">
                {submitting && <Loader2 className="size-3.5 animate-spin mr-1.5" />}
                <span>{isEditing ? "Save Changes" : "Create Storage"}</span>
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
