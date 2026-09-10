"use client"

import { useState, useEffect, useMemo } from "react"
import Link from "next/link"
import {
  Loader2,
  Save,
  Mail,
  Send,
  ExternalLink,
  Bug,
  Search,
  CheckCircle2,
  AlertTriangle,
} from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Switch } from "@/components/ui/switch"
import { Badge } from "@/components/ui/badge"
import { EmptyState } from "@/components/shared/empty-state"
import { cn } from "@/lib/utils"
import { cardPanel, sectionHeader } from "@/lib/ui-classes"
import {
  getProjectNotificationSettingsAction,
  saveProjectNotificationSettingsAction,
  testProjectNotificationAction,
  getProjectCrawlersAction,
} from "../actions/project-actions"
import { getPlatformNotificationStatusAction } from "@/features/settings/actions/settings-actions"
import type {
  ProjectNotificationSettings,
  NotificationChannel,
  NotificationEvent,
} from "@/lib/notifications/types"

const RUN_EVENTS: { value: NotificationEvent; label: string; description: string }[] = [
  { value: "run_started", label: "Run Started", description: "When a crawl run begins execution" },
  { value: "run_finished", label: "Run Succeeded", description: "When a crawl run completes successfully" },
  { value: "run_failed", label: "Run Failed", description: "When a crawl run errors out or crashes" },
  { value: "run_timeout", label: "Run Timed Out", description: "When a run exceeds its execution timeout" },
  { value: "run_cancelled", label: "Run Cancelled", description: "When a run is manually cancelled" },
]

const DEPLOYMENT_EVENTS: { value: NotificationEvent; label: string; description: string }[] = [
  { value: "deployment_started", label: "Deploy Started", description: "When a new image build begins" },
  { value: "deployment_finished", label: "Deploy Succeeded", description: "When an image build completes" },
  { value: "deployment_failed", label: "Deploy Failed", description: "When a build or validation fails" },
]

const QA_EVENTS: { value: NotificationEvent; label: string; description: string }[] = [
  { value: "qa_passed", label: "QA Passed", description: "When crawl data passes all QA validation rules" },
  { value: "qa_failed", label: "QA Failed", description: "When crawl data fails one or more QA validation rules" },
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
    <div className="flex items-center justify-between gap-4 py-1.5">
      <div className="flex items-baseline gap-2 min-w-0">
        <span className="text-xs font-medium text-foreground shrink-0">{label}</span>
        <span className="text-xs text-muted-foreground truncate">{description}</span>
      </div>
      <Switch checked={checked} onCheckedChange={onCheckedChange} aria-label={label} />
    </div>
  )
}

function Reveal({ open, children }: { open: boolean; children: React.ReactNode }) {
  if (!open) return null
  return <div className="pt-3 mt-3 border-t border-border/60 space-y-1">{children}</div>
}

export function ProjectNotificationsForm({ projectId }: { projectId: string }) {
  const [notif, setNotif] = useState<ProjectNotificationSettings>({
    enabled: false,
    channels: [],
    events: [],
    spiders: [],
    spiderEvents: {},
    emailRecipients: [],
    telegramChatIds: [],
  })

  const [crawlers, setCrawlers] = useState<{ id: string; name: string; spiderName: string }[]>([])
  const [platformStatus, setPlatformStatus] = useState({
    telegramConfigured: false,
    telegramChatId: "",
    smtpConfigured: false,
    smtpFromAddress: "",
    smtpDefaultRecipient: "",
  })

  const [enabledSpiders, setEnabledSpiders] = useState<Set<string>>(new Set())
  const [searchQuery, setSearchQuery] = useState("")
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [testingChannel, setTestingChannel] = useState<"email" | "telegram" | null>(null)

  useEffect(() => {
    Promise.all([
      getProjectNotificationSettingsAction(projectId),
      getProjectCrawlersAction(projectId),
      getPlatformNotificationStatusAction(),
    ])
      .then(([s, c, p]) => {
        if (c.success) setCrawlers(c.crawlers as any)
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
          setEnabledSpiders(new Set(Object.keys(s.settings.spiderEvents || {})))
        }
      })
      .finally(() => setLoading(false))
  }, [projectId])

  const toggleChannel = (ch: NotificationChannel) => {
    setNotif((prev) => ({
      ...prev,
      channels: prev.channels.includes(ch)
        ? prev.channels.filter((c) => c !== ch)
        : [...prev.channels, ch],
    }))
  }

  const toggleSpiderEnabled = (key: string, on: boolean) => {
    setEnabledSpiders((prev) => {
      const next = new Set(prev)
      if (on) next.add(key)
      else next.delete(key)
      return next
    })
    setNotif((prev) => {
      const updated = { ...prev.spiderEvents }
      if (on) {
        if (!updated[key]) updated[key] = []
      } else {
        delete updated[key]
      }
      return {
        ...prev,
        spiderEvents: updated,
        spiders: Object.keys(updated).filter((k) => (updated[k] || []).length > 0),
      }
    })
  }

  const toggleSpiderEvent = (key: string, ev: NotificationEvent) => {
    setNotif((prev) => {
      const current = prev.spiderEvents[key] || []
      const nextEvents = current.includes(ev)
        ? current.filter((e) => e !== ev)
        : [...current, ev]
      const updated = { ...prev.spiderEvents, [key]: nextEvents }
      return {
        ...prev,
        spiderEvents: updated,
        spiders: Object.keys(updated).filter((k) => (updated[k] || []).length > 0),
      }
    })
  }

  const setAllSpiderEvents = (key: string, on: boolean) => {
    setNotif((prev) => {
      const updated = { ...prev.spiderEvents, [key]: on ? [...ALL_SPIDER_EVENTS] : [] }
      return {
        ...prev,
        spiderEvents: updated,
        spiders: Object.keys(updated).filter((k) => (updated[k] || []).length > 0),
      }
    })
  }

  const handleSave = async () => {
    setSaving(true)
    try {
      const res = await saveProjectNotificationSettingsAction(projectId, {
        enabled: notif.channels.length > 0,
        channels: notif.channels,
        events: [],
        spiderEvents: notif.spiderEvents,
        spiders: Object.keys(notif.spiderEvents || {}).filter(
          (k) => (notif.spiderEvents[k] || []).length > 0
        ),
        emailRecipients: notif.emailRecipients || [],
        telegramChatIds: [],
      })
      if (res.success) {
        toast.success("Notification settings saved")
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
      if (res.success) toast.success(res.message || `Test ${channel} notification sent`)
      else toast.error(res.error || `Failed to send test ${channel} notification`)
    } catch (err: any) {
      toast.error(err.message || `Failed to send test ${channel} notification`)
    } finally {
      setTestingChannel(null)
    }
  }

  const filteredCrawlers = useMemo(() => {
    if (!searchQuery.trim()) return crawlers
    const q = searchQuery.toLowerCase()
    return crawlers.filter(
      (c) => c.spiderName.toLowerCase().includes(q) || c.name.toLowerCase().includes(q)
    )
  }, [crawlers, searchQuery])

  if (loading) {
    return (
      <div className="space-y-4">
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
          <h3 className={sectionHeader}>Channels</h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            Enable a channel to start receiving alerts for this project.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {/* Email */}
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
                <p className="text-xs text-muted-foreground">
                  Leave empty to use the platform default recipient.
                </p>
              </div>
              <div className="flex items-center justify-between pt-1">
                {platformStatus.smtpConfigured ? (
                  <span className="inline-flex items-center gap-1.5 text-xs text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="size-3" /> SMTP configured
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-xs text-amber-600 dark:text-amber-400">
                    <AlertTriangle className="size-3" /> Not set up in Integrations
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

          {/* Telegram */}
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
              />
            </div>

            <Reveal open={notif.channels.includes("telegram")}>
              <div className="flex items-center justify-between pt-1">
                {platformStatus.telegramConfigured ? (
                  <span className="inline-flex items-center gap-1.5 text-xs text-emerald-600 dark:text-emerald-400 min-w-0">
                    <CheckCircle2 className="size-3 shrink-0" />
                    <span className="truncate font-mono">Chat ID: {platformStatus.telegramChatId}</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-xs text-amber-600 dark:text-amber-400">
                    <AlertTriangle className="size-3" /> Not set up in Integrations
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

      {/* Spiders */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Bug className="size-4 text-primary" />
            <h3 className={sectionHeader}>Spiders</h3>
          </div>
          {crawlers.length > 3 && (
            <div className="relative w-48">
              <Search className="size-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter spiders..."
                className="h-8 pl-8 text-xs"
              />
            </div>
          )}
        </div>

        {crawlers.length === 0 ? (
          <EmptyState
            icon={Bug}
            title="No spiders found"
            description="Deploy or discover spiders in this project to configure per-spider alerts."
          />
        ) : (
          <div className="space-y-2.5">
            {filteredCrawlers.map((crawler) => {
              const key = crawler.spiderName || crawler.id
              const on = enabledSpiders.has(key)
              const selected = notif.spiderEvents[key] || []
              const count = selected.length

              return (
                <div key={crawler.id} className={cn(cardPanel, "p-4")}>
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-mono text-xs font-semibold text-foreground truncate">
                        {crawler.spiderName}
                      </span>
                      {on && count > 0 && (
                        <Badge variant="info" className="text-xs px-1.5 py-0">
                          {count} {count === 1 ? "event" : "events"}
                        </Badge>
                      )}
                    </div>
                    <Switch
                      checked={on}
                      onCheckedChange={(v) => toggleSpiderEnabled(key, v)}
                      aria-label={`Enable notifications for ${crawler.spiderName}`}
                    />
                  </div>

                  {on && (
                    <div className="pt-3 mt-3 border-t border-border/60 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                          Events
                        </span>
                        <button
                          type="button"
                          onClick={() => setAllSpiderEvents(key, count < ALL_SPIDER_EVENTS.length)}
                          className="text-xs font-semibold text-primary hover:underline cursor-pointer"
                        >
                          {count < ALL_SPIDER_EVENTS.length ? "Select all" : "Clear all"}
                        </button>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-4">
                        <div className="divide-y divide-border/40">
                          <div className="text-xs font-semibold text-muted-foreground/80 uppercase tracking-wider py-1.5">
                            Runs
                          </div>
                          {RUN_EVENTS.map((ev) => (
                            <EventSwitchRow
                              key={ev.value}
                              label={ev.label}
                              description={ev.description}
                              checked={selected.includes(ev.value)}
                              onCheckedChange={() => toggleSpiderEvent(key, ev.value)}
                            />
                          ))}
                        </div>
                        <div className="divide-y divide-border/40">
                          <div className="text-xs font-semibold text-muted-foreground/80 uppercase tracking-wider py-1.5">
                            Deployments
                          </div>
                          {DEPLOYMENT_EVENTS.map((ev) => (
                            <EventSwitchRow
                              key={ev.value}
                              label={ev.label}
                              description={ev.description}
                              checked={selected.includes(ev.value)}
                              onCheckedChange={() => toggleSpiderEvent(key, ev.value)}
                            />
                          ))}
                        </div>
                        <div className="divide-y divide-border/40">
                          <div className="text-xs font-semibold text-muted-foreground/80 uppercase tracking-wider py-1.5">
                            Quality Assurance (QA)
                          </div>
                          {QA_EVENTS.map((ev) => (
                            <EventSwitchRow
                              key={ev.value}
                              label={ev.label}
                              description={ev.description}
                              checked={selected.includes(ev.value)}
                              onCheckedChange={() => toggleSpiderEvent(key, ev.value)}
                            />
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Action bar */}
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
