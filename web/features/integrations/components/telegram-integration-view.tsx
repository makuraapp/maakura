"use client"

import { useState, useEffect } from "react"
import { useRouter } from "next/navigation"
import { Save, Loader2, Send, CheckCircle2, AlertCircle } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { PageHeader } from "@/components/layout/page-header"
import {
  getNotificationSettingsAction,
  saveNotificationSettingsAction,
  testTelegramSettingsAction,
} from "@/features/settings/actions/settings-actions"
import { NotificationTemplatesEditor } from "./notification-templates"
import type { TelegramConfig } from "@/lib/notifications/types"

export function TelegramIntegrationView({ canManage = true }: { canManage?: boolean }) {
  const router = useRouter()

  const [telegram, setTelegram] = useState<TelegramConfig>({
    enabled: false,
    botToken: "",
    chatIds: [],
    chatId: "",
    messageThreadId: "",
  })
  const [publicUrl, setPublicUrl] = useState("")
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)

  useEffect(() => {
    getNotificationSettingsAction()
      .then((res) => {
        if (res.success) {
          if (res.publicUrl) setPublicUrl(res.publicUrl)
          if (res.telegram) {
            const rawChatId =
              res.telegram.chatId ||
              (Array.isArray(res.telegram.chatIds) && res.telegram.chatIds[0]) ||
              ""
            setTelegram({
              enabled: Boolean(res.telegram.enabled),
              botToken: res.telegram.botToken || "",
              chatIds: Array.isArray(res.telegram.chatIds) ? res.telegram.chatIds : (rawChatId ? [rawChatId] : []),
              chatId: rawChatId,
              messageThreadId: (res.telegram as any).messageThreadId || "",
            })
          }
        }
      })
      .finally(() => setLoading(false))
  }, [])

  const handleTest = async () => {
    if (!telegram.botToken) {
      toast.error("Please enter Bot Token first")
      return
    }
    const targetChat = (telegram.chatId || "").trim()
    if (!targetChat) {
      toast.error("Please enter Chat ID first")
      return
    }
    setTesting(true)
    try {
      const res = await testTelegramSettingsAction({
        telegram: {
          enabled: telegram.enabled,
          botToken: telegram.botToken,
          chatIds: [targetChat],
          chatId: targetChat,
        },
      })
      if (res.success) {
        toast.success(res.message)
      } else {
        toast.error(res.message || "Failed to test Telegram connection")
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to test Telegram connection")
    } finally {
      setTesting(false)
    }
  }

  const handleSave = async () => {
    setSaving(true)
    try {
      const cleanChatId = (telegram.chatId || "").trim()
      const res = await saveNotificationSettingsAction({
        publicUrl: publicUrl.trim(),
        telegram: {
          enabled: true,
          botToken: telegram.botToken.trim(),
          chatId: cleanChatId,
          chatIds: cleanChatId ? [cleanChatId] : [],
          messageThreadId: telegram.messageThreadId?.trim() || undefined,
        },
      })
      if (res.success) {
        toast.success("Telegram integration saved")
        router.refresh()
      } else {
        toast.error(res.error || "Failed to save Telegram integration")
      }
    } catch {
      toast.error("Failed to save Telegram integration")
    } finally {
      setSaving(false)
    }
  }

  const isConfigured = Boolean(telegram.botToken && telegram.chatId)

  return (
    <div className="space-y-6 w-full">
      <PageHeader
        title="Telegram Integration"
        description="Connect a Telegram bot to deliver deployment and crawl-run notifications to your chat or channel."
      />

      <Card className="w-full">
        <CardHeader>
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-start gap-2.5">
              <Send className="size-5 text-primary shrink-0 mt-0.5" />
              <div>
                <CardTitle className="text-base">Telegram Bot</CardTitle>
                <CardDescription className="mt-0.5">
                  Single Telegram Bot token and target Chat ID for all platform and project notifications.
                </CardDescription>
              </div>
            </div>
            {isConfigured ? (
              <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-xs font-medium shrink-0">
                <CheckCircle2 className="size-3.5" />
                <span>Ready</span>
              </div>
            ) : (
              <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 text-xs font-medium shrink-0">
                <AlertCircle className="size-3.5" />
                <span>Not configured</span>
              </div>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          {loading ? (
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" />
              <span>Loading Telegram configuration...</span>
            </div>
          ) : (
            <>
              <div className="space-y-2">
                <label className="text-xs font-semibold text-foreground block">Bot Token</label>
                <Input
                  value={telegram.botToken || ""}
                  onChange={(e) => setTelegram((t) => ({ ...t, botToken: e.target.value }))}
                  placeholder="123456789:ABC-DEF1234ghIkl-zyx57W2v1u123ew11"
                  className="h-9 text-xs font-mono"
                />
                <p className="text-xs text-muted-foreground">
                  Obtain a bot token by talking to{" "}
                  <a
                    href="https://t.me/BotFather"
                    target="_blank"
                    rel="noreferrer"
                    className="text-primary hover:underline"
                  >
                    @BotFather
                  </a>{" "}
                  on Telegram.
                </p>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-semibold text-foreground block">Chat ID</label>
                <Input
                  value={telegram.chatId || ""}
                  onChange={(e) => setTelegram((t) => ({ ...t, chatId: e.target.value.trim() }))}
                  placeholder="e.g. 123456789 or -100123456789"
                  className="h-9 text-xs font-mono"
                />

              </div>

              <div className="space-y-2">
                <label className="text-xs font-semibold text-foreground block">
                  Message Thread ID <span className="text-muted-foreground font-normal">(optional)</span>
                </label>
                <Input
                  value={telegram.messageThreadId || ""}
                  onChange={(e) => setTelegram((t) => ({ ...t, messageThreadId: e.target.value }))}
                  placeholder="e.g. 123 (for forum topics)"
                  className="h-9 text-xs font-mono"
                />
              </div>

              <div className="space-y-2">
                <label className="text-xs font-semibold text-foreground block">
                  Platform Public URL <span className="text-muted-foreground font-normal">(optional)</span>
                </label>
                <Input
                  value={publicUrl}
                  onChange={(e) => setPublicUrl(e.target.value)}
                  placeholder="e.g. http://localhost:3000 or https://platform.example.com"
                  className="h-9 text-xs font-mono"
                />
                <p className="text-xs text-muted-foreground">
                  Base URL used to generate clickable &quot;View run ↗&quot; and &quot;View deployment ↗&quot; buttons in Telegram messages.
                </p>
              </div>

              <div className="pt-3 border-t border-border flex items-center justify-between gap-3">
                <p className="text-xs text-muted-foreground">
                  Sends a test message to the configured Chat ID to verify the bot connection.
                </p>
                {canManage !== false && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={testing || !telegram.botToken || !(telegram.chatId || "").trim()}
                    onClick={handleTest}
                    className="h-8 text-xs gap-1.5 cursor-pointer shrink-0"
                  >
                    {testing && <Loader2 className="size-3 animate-spin" />}
                    <span>Send Test Message</span>
                  </Button>
                )}
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {canManage !== false && (
        <div>
          <Button
            type="button"
            size="sm"
            disabled={saving || loading}
            onClick={handleSave}
            className="gap-2 font-medium cursor-pointer rounded-sm"
          >
            {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
            <span>Save Integration</span>
          </Button>
        </div>
      )}

      <NotificationTemplatesEditor channel="telegram" formatHint="HTML (Telegram)" canManage={canManage} />
    </div>
  )
}
