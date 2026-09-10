"use client"

import { useState, useEffect } from "react"
import { useRouter } from "next/navigation"
import { Save, Loader2, Server } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { PasswordInput } from "@/components/ui/password-input"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Switch } from "@/components/ui/switch"
import { PageHeader } from "@/components/layout/page-header"
import {
  getNotificationSettingsAction,
  saveNotificationSettingsAction,
  testSmtpSettingsAction,
} from "@/features/settings/actions/settings-actions"
import { NotificationTemplatesEditor } from "./notification-templates"
import type { SmtpConfig } from "@/lib/notifications/types"

export function EmailIntegrationView({ canManage = true }: { canManage?: boolean }) {
  const router = useRouter()

  const [smtp, setSmtp] = useState<SmtpConfig>({
    enabled: false,
    host: "",
    port: 587,
    username: "",
    password: "",
    fromAddress: "",
    useTls: true,
  })
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)

  useEffect(() => {
    getNotificationSettingsAction()
      .then((res) => {
        if (res.success && res.smtp) setSmtp(res.smtp)
      })
      .finally(() => setLoading(false))
  }, [])

  const handleTest = async () => {
    if (!smtp.host) {
      toast.error("Please enter SMTP Host first")
      return
    }
    setTesting(true)
    try {
      const res = await testSmtpSettingsAction({ smtp })
      if (res.success) toast.success(res.message)
      else toast.error(res.message || "Failed to test SMTP connection")
    } catch (err: any) {
      toast.error(err.message || "Failed to test SMTP connection")
    } finally {
      setTesting(false)
    }
  }

  const handleSave = async () => {
    setSaving(true)
    try {
      const res = await saveNotificationSettingsAction({ smtp: { ...smtp, enabled: true } })
      if (res.success) {
        toast.success("Email (SMTP) integration saved")
        router.refresh()
      } else {
        toast.error(res.error || "Failed to save email integration")
      }
    } catch {
      toast.error("Failed to save email integration")
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-6 w-full">
      <PageHeader
        title="Email (SMTP) Integration"
        description="Connect an SMTP server to deliver deployment and crawl-run notifications by email."
      />

      <Card className="w-full">
        <CardHeader>
          <div className="flex items-start gap-2.5">
            <Server className="size-5 text-primary shrink-0 mt-0.5" />
            <div>
              <CardTitle className="text-base">SMTP Server</CardTitle>
              <CardDescription className="mt-0.5">
                Outbound SMTP credentials used to send notification emails.
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          {loading ? (
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" />
              <span>Loading...</span>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div className="space-y-2">
                  <label className="text-xs font-semibold text-foreground block">Host</label>
                  <Input
                    value={smtp.host || ""}
                    onChange={(e) => setSmtp((s) => ({ ...s, host: e.target.value }))}
                    placeholder="smtp.example.com"
                    className="h-9 text-xs"
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-xs font-semibold text-foreground block">Port</label>
                  <Input
                    type="number"
                    value={smtp.port || 587}
                    onChange={(e) => setSmtp((s) => ({ ...s, port: Number(e.target.value) }))}
                    className="h-9 text-xs"
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-xs font-semibold text-foreground block">Username</label>
                  <Input
                    value={smtp.username || ""}
                    onChange={(e) => setSmtp((s) => ({ ...s, username: e.target.value }))}
                    className="h-9 text-xs"
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-xs font-semibold text-foreground block">Password</label>
                  <PasswordInput
                    value={smtp.password || ""}
                    onChange={(e) => setSmtp((s) => ({ ...s, password: e.target.value }))}
                    placeholder="••••••••"
                    className="h-9 text-xs"
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-xs font-semibold text-foreground block">From Address</label>
                  <Input
                    value={smtp.fromAddress || ""}
                    onChange={(e) => setSmtp((s) => ({ ...s, fromAddress: e.target.value }))}
                    placeholder="MAAKURA <noreply@example.com>"
                    className="h-9 text-xs"
                  />
                  <p className="text-xs text-muted-foreground">The sender email address appearing in the From header.</p>
                </div>
                <div className="space-y-2">
                  <label className="text-xs font-semibold text-foreground block">Default Alert Recipient</label>
                  <Input
                    value={smtp.defaultRecipient || ""}
                    onChange={(e) => setSmtp((s) => ({ ...s, defaultRecipient: e.target.value }))}
                    placeholder="alerts@yourdomain.com"
                    className="h-9 text-xs"
                  />
                  <p className="text-xs text-muted-foreground">The email address that receives deployment and crawl notifications.</p>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
                <Switch
                  checked={Boolean(smtp.useTls)}
                  onCheckedChange={(v) => setSmtp((s) => ({ ...s, useTls: v }))}
                  aria-label="Use TLS"
                />
                <span>Use TLS / STARTTLS</span>
              </label>

              <div className="pt-3 border-t border-border flex items-center justify-between gap-3">
                <p className="text-xs text-muted-foreground">
                  Sends a test email using the configured SMTP settings and default recipient.
                </p>
                {canManage !== false && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={testing || !smtp.host}
                    onClick={handleTest}
                    className="h-8 text-xs gap-1.5 cursor-pointer shrink-0"
                  >
                    {testing && <Loader2 className="size-3 animate-spin" />}
                    <span>Send Test Email</span>
                  </Button>
                )}
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {canManage !== false && (
        <div>
          <Button type="button" size="sm" disabled={saving || loading} onClick={handleSave} className="gap-2 font-medium cursor-pointer rounded-sm">
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
            <span>Save Integration</span>
          </Button>
        </div>
      )}

      <NotificationTemplatesEditor channel="email" formatHint="HTML" canManage={canManage} />
    </div>
  )
}
