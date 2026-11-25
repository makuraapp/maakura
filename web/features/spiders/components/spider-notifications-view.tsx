"use client"

import { useState, useEffect } from "react"
import Link from "next/link"
import {
  Loader2,
  Save,
  Mail,
  Send,
  ExternalLink,
  CheckCircle2,
  AlertTriangle,
} from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Switch } from "@/components/ui/switch"
import { cardPanel, sectionHeader } from "@/lib/ui-classes"
import { cn } from "@/lib/utils"
import {
  getProjectNotificationSettingsAction,
  saveProjectNotificationSettingsAction,
  testProjectNotificationAction,
} from "@/features/projects/actions/project-actions"
import { getPlatformNotificationStatusAction } from "@/features/settings/actions/settings-actions"
import type {
  ProjectNotificationSettings,
  NotificationChannel,
  NotificationEvent,
} from "@/lib/notifications/types"
import type { Spider } from "../types"

const RUN_EVENTS: { value: NotificationEvent; label: string; description: string }[] = [
  { value: "run_started", label: "Run Started", description: "When a crawl run begins execution" },
  { value: "run_finished", label: "Run Succeeded", description: "When a crawl run completes successfully" },
  { value: "run_failed", label: "Run Failed", description: "When a crawl run errors out or crashes" },
  { value: "run_timeout", label: "Run Timed Out", description: "When a run exceeds its execution timeout" },
  { value: "run_cancelled", label: "Run Cancelled", description: "When a run is manually cancelled" },
]

const DEPLOYMENT_EVENTS: { value: NotificationEvent; label: string; description: string }[] = [
  { value: "deployment_finished", label: "Deploy Succeeded", description: "When a new container build completes" },
  { value: "deployment_failed", label: "Deploy Failed", description: "When a build or packaging fails" },
]

const QA_EVENTS: { value: NotificationEvent; label: string; description: string }[] = [
  { value: "qa_passed", label: "QA Passed", description: "When crawl data passes all QA validation rules" },
  { value: "qa_failed", label: "QA Failed", description: "When crawl data fails one or more QA rules" },
  { value: "qa_warning", label: "QA Warning", description: "When crawl data passes with rule warnings" },
]

const ALL_SPIDER_EVENTS = [...RUN_EVENTS, ...DEPLOYMENT_EVENTS, ...QA_EVENTS].map((e) => e.value)

function EventSwitchRow({
  label,
  description,
  checked,
  onCheckedChange,
}: {
  label: string
  description: string
  checked: boolean
  onCheckedChange: (v: boolean) => void
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-2">
      <div className="min-w-0 pr-2">
        <div className="text-xs font-medium text-foreground">{label}</div>
        <div className="text-[11px] text-muted-foreground truncate">{description}</div>
      </div>
      <Switch
        checked={checked}
        onCheckedChange={onCheckedChange}
        aria-label={label}
        className="shrink-0 cursor-pointer"
      />
    </div>
  )
}

function Reveal({ open, children }: { open: boolean; children: React.ReactNode }) {
  if (!open) return null
  return <div className="pt-3 mt-3 border-t border-border/60 space-y-2">{children}</div>
}

interface SpiderNotificationsViewProps {
  projectId: string
  spider: Spider
}

export function SpiderNotificationsView({
  projectId,
  spider,
}: SpiderNotificationsViewProps) {
  const [notif, setNotif] = useState<ProjectNotificationSettings>({
    enabled: false,
    channels: [],
    events: [],
    spiders: [],
    spiderEvents: {},
    emailRecipients: [],
    telegramChatIds: [],
  })

  const [platformStatus, setPlatformStatus] = useState({
    telegramConfigured: false,
    telegramChatId: "",
    smtpConfigured: false,
    smtpFromAddress: "",
    smtpDefaultRecipient: "",
  })

  const [spiderEvents, setSpiderEvents] = useState<Set<NotificationEvent>>(new Set())
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [testingChannel, setTestingChannel] = useState<"email" | "telegram" | null>(null)

  useEffect(() => {
    Promise.all([
      getProjectNotificationSettingsAction(projectId),
      getPlatformNotificationStatusAction(),
    ])
      .then(([s, p]) => {
        if (p.success) {
          setPlatformStatus({
            telegramConfigured: p.telegramConfigured ?? false,
            telegramChatId: p.telegramChatId ?? "",
            smtpConfigured: p.smtpConfigured ?? false,
            smtpFromAddress: p.smtpFromAddress ?? "",
            smtpDefaultRecipient: p.smtpDefaultRecipient ?? "",
          })
        }
        if (s.success && s.settings) {
          setNotif(s.settings)
          const eventsForSpider = s.settings.spiderEvents?.[spider.spiderName] || []
          setSpiderEvents(new Set(eventsForSpider))
        }
      })
      .finally(() => setLoading(false))
  }, [projectId, spider.spiderName])

  const toggleChannel = (ch: NotificationChannel) => {
    setNotif((prev) => ({
      ...prev,
      channels: prev.channels.includes(ch)
        ? prev.channels.filter((c) => c !== ch)
        : [...prev.channels, ch],
    }))
  }

  const toggleEvent = (ev: NotificationEvent) => {
    setSpiderEvents((prev) => {
      const next = new Set(prev)
      if (next.has(ev)) {
        next.delete(ev)
      } else {
        next.add(ev)
      }
      return next
    })
  }

  const handleSelectAll = () => {
    setSpiderEvents(new Set(ALL_SPIDER_EVENTS))
  }

  const handleDeselectAll = () => {
    setSpiderEvents(new Set())
  }

  const handleSave = async () => {
    setSaving(true)
    try {
      const updatedSpiderEvents = {
        ...(notif.spiderEvents || {}),
        [spider.spiderName]: Array.from(spiderEvents),
      }

      const activeSpiderKeys = Object.keys(updatedSpiderEvents).filter(
        (k) => (updatedSpiderEvents[k] || []).length > 0
      )

      const payload = {
        enabled: notif.enabled || spiderEvents.size > 0,
        channels: notif.channels,
        events: Array.from(spiderEvents),
        spiders: activeSpiderKeys,
        spiderEvents: updatedSpiderEvents,
        emailRecipients: (notif.emailRecipients || []).filter((r) => r.trim().length > 0),
        telegramChatIds: (notif.telegramChatIds || []).filter((id) => id.trim().length > 0),
      }

      const res = await saveProjectNotificationSettingsAction(projectId, payload)
      if (res.success) {
        toast.success(`Notification settings saved for ${spider.name}`)
        setNotif((prev) => ({
          ...prev,
          enabled: payload.enabled,
          spiderEvents: updatedSpiderEvents,
          spiders: activeSpiderKeys,
        }))
      } else {
        toast.error(res.error || "Failed to save notification settings")
      }
    } catch {
      toast.error("Failed to save notification settings")
    } finally {
      setSaving(false)
    }
  }

  const handleTest = async (channel: "email" | "telegram") => {
    setTestingChannel(channel)
    try {
      const res = await testProjectNotificationAction(projectId, channel)
      if (res.success) {
        toast.success(res.message || `Test ${channel} notification sent`)
      } else {
        toast.error(res.error || `Failed to send test ${channel} notification`)
      }
    } catch {
      toast.error(`Error sending test ${channel} notification`)
    } finally {
      setTestingChannel(null)
    }
  }

  if (loading) {
    return (
      <div className="space-y-4 w-full">
        <div className={cn(cardPanel, "p-5 flex items-center gap-2 text-xs text-muted-foreground")}>
          <Loader2 className="size-4 animate-spin" />
          <span>Loading notification settings...</span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="h-24 bg-muted/40 rounded-sm animate-pulse" />
          <div className="h-24 bg-muted/40 rounded-sm animate-pulse" />
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6 w-full">
      {/* Channels */}
      <div className="space-y-3">
        <div>
          <h3 className={sectionHeader}>Delivery Channels</h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            Configure destinations where alerts will be delivered.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {/* Email Channel */}
          <div className={cn(cardPanel, "p-4 space-y-3")}>
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex size-8 items-center justify-center rounded-md bg-muted text-muted-foreground">
                  <Mail className="size-4" />
                </div>
                <div>
                  <div className="text-xs font-semibold text-foreground">Email (SMTP)</div>
                  <p className="text-xs text-muted-foreground leading-tight">
                    HTML summary emails via platform SMTP
                  </p>
                </div>
              </div>
              <Switch
                checked={notif.channels.includes("email")}
                onCheckedChange={() => toggleChannel("email")}
                aria-label="Enable email channel"
                className="cursor-pointer"
              />
            </div>

            <Reveal open={notif.channels.includes("email")}>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  Recipients
                </label>
                <Textarea
                  value={(notif.emailRecipients || []).join(", ")}
                  onChange={(e) =>
                    setNotif((n) => ({
                      ...n,
                      emailRecipients: e.target.value
                        .split(/[,\n]/)
                        .map((s) => s.trim())
                        .filter(Boolean),
                    }))
                  }
                  placeholder="alerts@example.com, ops@example.com"
                  rows={2}
                  className="text-xs font-mono"
                />
                <p className="text-[11px] text-muted-foreground">
                  Leave empty to use the platform default recipient.
                </p>
              </div>

              <div className="flex items-center justify-between pt-1">
                {platformStatus.smtpConfigured ? (
                  <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                    <CheckCircle2 className="size-3 text-emerald-600 dark:text-emerald-400" />
                    <span>SMTP configured</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                    <AlertTriangle className="size-3 text-amber-600 dark:text-amber-400" />
                    <span>Not set up in Integrations</span>
                  </span>
                )}
                <Link
                  href="/integrations/email"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                >
                  Manage <ExternalLink className="size-2.5" />
                </Link>
              </div>
            </Reveal>
          </div>

          {/* Telegram Channel */}
          <div className={cn(cardPanel, "p-4 space-y-3")}>
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex size-8 items-center justify-center rounded-md bg-muted text-muted-foreground">
                  <Send className="size-4" />
                </div>
                <div>
                  <div className="text-xs font-semibold text-foreground">Telegram</div>
                  <p className="text-xs text-muted-foreground leading-tight">
                    Instant bot alerts to your configured chat
                  </p>
                </div>
              </div>
              <Switch
                checked={notif.channels.includes("telegram")}
                onCheckedChange={() => toggleChannel("telegram")}
                aria-label="Enable telegram channel"
                className="cursor-pointer"
              />
            </div>

            <Reveal open={notif.channels.includes("telegram")}>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  Chat IDs
                </label>
                <Input
                  value={(notif.telegramChatIds || []).join(", ")}
                  onChange={(e) =>
                    setNotif((n) => ({
                      ...n,
                      telegramChatIds: e.target.value
                        .split(/[,\n]/)
                        .map((s) => s.trim())
                        .filter(Boolean),
                    }))
                  }
                  placeholder="-1001234567890, 987654321"
                  className="text-xs font-mono h-8.5"
                />
                <p className="text-[11px] text-muted-foreground">
                  Group chat IDs typically start with a minus sign.
                </p>
              </div>

              <div className="flex items-center justify-between pt-1">
                {platformStatus.telegramConfigured ? (
                  <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground min-w-0">
                    <CheckCircle2 className="size-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span className="truncate font-mono">Chat ID: {platformStatus.telegramChatId || "Default"}</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                    <AlertTriangle className="size-3 text-amber-600 dark:text-amber-400 shrink-0" />
                    <span>Not set up in Integrations</span>
                  </span>
                )}
                <Link
                  href="/integrations/telegram"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline shrink-0"
                >
                  Manage <ExternalLink className="size-2.5" />
                </Link>
              </div>
            </Reveal>
          </div>
        </div>
      </div>

      {/* Spider Event Triggers */}
      <div className={cn(cardPanel, "p-4 space-y-4")}>
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-xs font-semibold text-foreground">Alert Triggers</div>
            <p className="text-xs text-muted-foreground">
              Select which events for {spider.name} will dispatch notifications.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleSelectAll}
              className="text-xs font-semibold text-primary hover:underline cursor-pointer"
            >
              Select all
            </button>
            <span className="text-xs text-muted-foreground">·</span>
            <button
              type="button"
              onClick={handleDeselectAll}
              className="text-xs font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
            >
              Clear all
            </button>
          </div>
        </div>

        <div className="pt-3 border-t border-border/60">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-4">
            {/* Column 1: Runs */}
            <div className="divide-y divide-border/40">
              <div className="text-xs font-semibold text-muted-foreground/80 uppercase tracking-wider py-1.5">
                Runs
              </div>
              {RUN_EVENTS.map((ev) => (
                <EventSwitchRow
                  key={ev.value}
                  label={ev.label}
                  description={ev.description}
                  checked={spiderEvents.has(ev.value)}
                  onCheckedChange={() => toggleEvent(ev.value)}
                />
              ))}
            </div>

            {/* Column 2: Deployments */}
            <div className="divide-y divide-border/40">
              <div className="text-xs font-semibold text-muted-foreground/80 uppercase tracking-wider py-1.5">
                Deployments
              </div>
              {DEPLOYMENT_EVENTS.map((ev) => (
                <EventSwitchRow
                  key={ev.value}
                  label={ev.label}
                  description={ev.description}
                  checked={spiderEvents.has(ev.value)}
                  onCheckedChange={() => toggleEvent(ev.value)}
                />
              ))}
            </div>

            {/* Column 3: Quality Assurance (QA) */}
            <div className="divide-y divide-border/40">
              <div className="text-xs font-semibold text-muted-foreground/80 uppercase tracking-wider py-1.5">
                Quality Assurance (QA)
              </div>
              {QA_EVENTS.map((ev) => (
                <EventSwitchRow
                  key={ev.value}
                  label={ev.label}
                  description={ev.description}
                  checked={spiderEvents.has(ev.value)}
                  onCheckedChange={() => toggleEvent(ev.value)}
                />
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Action Bar */}
      <div className="pt-4 border-t border-border flex flex-wrap items-center justify-between gap-3">
        <Button
          type="button"
          size="sm"
          disabled={saving}
          onClick={handleSave}
          className="gap-2 font-medium cursor-pointer"
        >
          {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
          <span>Save Notification Settings</span>
        </Button>

        <div className="flex items-center gap-2">
          {notif.channels.includes("email") && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={testingChannel === "email"}
              onClick={() => handleTest("email")}
              className="gap-1.5 text-xs cursor-pointer"
            >
              {testingChannel === "email" ? (
                <Loader2 className="size-3 animate-spin" />
              ) : (
                <Mail className="size-3.5" />
              )}
              <span>Test Email</span>
            </Button>
          )}

          {notif.channels.includes("telegram") && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={testingChannel === "telegram"}
              onClick={() => handleTest("telegram")}
              className="gap-1.5 text-xs cursor-pointer"
            >
              {testingChannel === "telegram" ? (
                <Loader2 className="size-3 animate-spin" />
              ) : (
                <Send className="size-3.5" />
              )}
              <span>Test Telegram</span>
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
