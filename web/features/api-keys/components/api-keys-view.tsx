"use client"

import { useState } from "react"
import { Key, Trash2, Check, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { toast } from "sonner"
import { PageHeader } from "@/components/layout/page-header"
import { CopyButton } from "@/components/shared/copy-button"
import { EmptyState } from "@/components/shared/empty-state"
import { createApiKeyAction, revokeApiKeyAction } from "@/features/api-keys/actions/api-key-actions"
import type { ApiKeyRecord } from "@/lib/services/api-key-service"

interface ApiKeysViewProps {
  initialKeys: ApiKeyRecord[]
  canManage?: boolean
}

export function ApiKeysView({
  initialKeys = [],
  canManage = true,
}: ApiKeysViewProps) {
  const [keys, setKeys] = useState<ApiKeyRecord[]>(initialKeys)
  const [createKeyOpen, setCreateKeyOpen] = useState(false)
  const [keyName, setKeyName] = useState("")
  const [keyRole, setKeyRole] = useState("admin")
  const [keyExpiry, setKeyExpiry] = useState("0")
  const [submittingKey, setSubmittingKey] = useState(false)
  const [createdKeyData, setCreatedKeyData] = useState<{ rawKey: string; name: string } | null>(null)
  const [revokingKeyId, setRevokingKeyId] = useState<string | null>(null)

  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!keyName.trim()) {
      toast.error("Please provide a name for the API key")
      return
    }

    setSubmittingKey(true)
    try {
      const expiresInDays = Number(keyExpiry) > 0 ? Number(keyExpiry) : undefined
      const res = await createApiKeyAction({
        name: keyName.trim(),
        role: keyRole,
        expiresInDays,
      })

      if (res.success && res.data) {
        setKeys((prev) => [res.data!.apiKey, ...prev])
        setCreatedKeyData({
          rawKey: res.data.rawKey,
          name: res.data.apiKey.name,
        })
        setCreateKeyOpen(false)
        setKeyName("")
        toast.success("API Key generated successfully")
      } else {
        toast.error(res.error || "Failed to generate API key")
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to create API key")
    } finally {
      setSubmittingKey(false)
    }
  }

  const handleRevokeKey = async (id: string, name: string) => {
    setRevokingKeyId(id)
    try {
      const res = await revokeApiKeyAction(id)
      if (res.success) {
        setKeys((prev) => prev.filter((k) => k.id !== id))
        toast.success(`Revoked API key "${name}"`)
      } else {
        toast.error(res.error || "Failed to revoke key")
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to revoke key")
    } finally {
      setRevokingKeyId(null)
    }
  }

  return (
    <div className="space-y-6 w-full">
      <PageHeader
        title="API Keys"
        description="Manage scoped bearer tokens for CI/CD pipelines, SDK scripts, webhooks, and headless MCP clients."
        actions={
          canManage && (
            <Button
              size="sm"
              onClick={() => setCreateKeyOpen(true)}
              className="gap-1.5 font-medium cursor-pointer"
            >
              <Plus className="size-4" />
              <span>Create API Key</span>
            </Button>
          )
        }
      />

      <Card className="rounded-sm border-border/80">
        <CardHeader className="py-4 border-b">
          <CardTitle className="text-base flex items-center gap-2">
            <Key className="size-4 text-primary" />
            <span>API Keys</span>
            <Badge variant="secondary" className="font-mono text-xs ml-1">
              {keys.length}
            </Badge>
          </CardTitle>
          <CardDescription className="text-xs mt-1">
            Scoped bearer tokens for CI/CD pipelines, SDK scripts, webhooks, and headless MCP clients.
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-4">
          {keys.length === 0 ? (
            <EmptyState
              icon={Key}
              title="No API keys yet"
              description="Generate an API key to authenticate scripts, CI pipelines, or headless integrations."
              action={
                canManage ? (
                  <Button size="sm" onClick={() => setCreateKeyOpen(true)} className="gap-1.5 cursor-pointer">
                    <Plus className="size-4" />
                    <span>Create API Key</span>
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <div className="overflow-x-auto border rounded-md">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b bg-muted/40 text-muted-foreground font-medium">
                    <th className="py-2.5 px-3">Name</th>
                    <th className="py-2.5 px-3">Prefix</th>
                    <th className="py-2.5 px-3">Role</th>
                    <th className="py-2.5 px-3">Created</th>
                    <th className="py-2.5 px-3">Last Used</th>
                    {canManage && <th className="py-2.5 px-3 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {keys.map((k) => (
                    <tr key={k.id} className="hover:bg-muted/20 transition-colors">
                      <td className="py-2.5 px-3 font-medium text-foreground">{k.name}</td>
                      <td className="py-2.5 px-3 font-mono text-muted-foreground">{k.keyPrefix}...</td>
                      <td className="py-2.5 px-3">
                        <Badge variant="outline" className="text-[10px] capitalize font-normal">
                          {k.role}
                        </Badge>
                      </td>
                      <td className="py-2.5 px-3 text-muted-foreground">
                        {new Date(k.createdAt).toLocaleDateString()}
                      </td>
                      <td className="py-2.5 px-3 text-muted-foreground">
                        {k.lastUsedAt ? new Date(k.lastUsedAt).toLocaleString() : "Never"}
                      </td>
                      {canManage && (
                        <td className="py-2.5 px-3 text-right">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 px-2 text-destructive hover:text-destructive hover:bg-destructive/10 cursor-pointer"
                            onClick={() => handleRevokeKey(k.id, k.name)}
                            disabled={revokingKeyId === k.id}
                          >
                            <Trash2 className="size-3.5 mr-1" />
                            <span>{revokingKeyId === k.id ? "Revoking..." : "Revoke"}</span>
                          </Button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Create API Key Dialog */}
      <Dialog open={createKeyOpen} onOpenChange={setCreateKeyOpen}>
        <DialogContent className="sm:max-w-md">
          <form onSubmit={handleCreateKey}>
            <DialogHeader className="pb-4 pr-8">
              <DialogTitle>Generate API Key</DialogTitle>
              <DialogDescription className="text-xs">
                Create a bearer token for programmatic access, CI workflows, or headless clients.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-2">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold">Key Name</label>
                <Input
                  placeholder="e.g. Production CI Pipeline"
                  value={keyName}
                  onChange={(e) => setKeyName(e.target.value)}
                  className="text-xs"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold">Role & Permissions</label>
                <Select value={keyRole} onValueChange={setKeyRole}>
                  <SelectTrigger className="text-xs">
                    <SelectValue placeholder="Select role" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="admin" className="text-xs">Admin (Full Control)</SelectItem>
                    <SelectItem value="developer" className="text-xs">Developer (Trigger runs, inspect crawlers)</SelectItem>
                    <SelectItem value="viewer" className="text-xs">Viewer (Read-only status & logs)</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold">Expiration</label>
                <Select value={keyExpiry} onValueChange={setKeyExpiry}>
                  <SelectTrigger className="text-xs">
                    <SelectValue placeholder="Select expiration" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="0" className="text-xs">Never expires</SelectItem>
                    <SelectItem value="30" className="text-xs">30 days</SelectItem>
                    <SelectItem value="90" className="text-xs">90 days</SelectItem>
                    <SelectItem value="365" className="text-xs">1 year</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <DialogFooter className="pt-4">
              <Button type="button" variant="outline" size="sm" onClick={() => setCreateKeyOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={submittingKey || !keyName.trim()} className="cursor-pointer">
                {submittingKey ? "Generating..." : "Generate Key"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Newly Created Key Modal */}
      <Dialog open={Boolean(createdKeyData)} onOpenChange={() => setCreatedKeyData(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader className="pb-4 pr-8">
            <DialogTitle className="flex items-center gap-2 text-foreground">
              <Check className="size-4 text-emerald-600" />
              <span>API Key Generated</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-destructive font-medium pt-1">
              Copy your API key below. For security, the secret cannot be displayed again.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2">
            <div className="space-y-1">
              <span className="text-xs font-semibold text-muted-foreground">API Key ({createdKeyData?.name}):</span>
              <div className="p-2.5 bg-muted rounded-md border font-mono text-xs text-foreground break-all flex items-center justify-between gap-2">
                <span className="select-all font-semibold">{createdKeyData?.rawKey}</span>
                <CopyButton value={createdKeyData?.rawKey || ""} label="API Key copied" />
              </div>
            </div>

            <div className="space-y-1 pt-1">
              <span className="text-xs font-semibold text-muted-foreground">Authorization Header:</span>
              <div className="p-2.5 bg-muted rounded-md border font-mono text-xs text-foreground break-all flex items-center justify-between gap-2">
                <span className="select-all">Authorization: Bearer {createdKeyData?.rawKey}</span>
                <CopyButton
                  value={`Authorization: Bearer ${createdKeyData?.rawKey || ""}`}
                  label="Authorization header copied"
                />
              </div>
            </div>
          </div>

          <DialogFooter className="pt-2">
            <Button size="sm" onClick={() => setCreatedKeyData(null)} className="cursor-pointer">
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
