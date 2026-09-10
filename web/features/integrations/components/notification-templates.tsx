"use client"

import { useState, useEffect, useRef, useCallback } from "react"
import { Loader2, ChevronDown, RotateCcw, Send, Eye, Code, AlertTriangle, CheckCircle2 } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  NOTIFICATION_EVENTS,
  type NotificationEvent,
  type NotificationTemplates,
} from "@/lib/notifications/types"
import {
  getVariablesForEvent,
  TEMPLATE_VARIABLES,
  type TemplateVariable,
} from "@/lib/notifications/templates"
import {
  getNotificationTemplatesAction,
  saveNotificationTemplatesAction,
  validateNotificationTemplateAction,
  previewNotificationTemplateAction,
} from "@/features/settings/actions/settings-actions"

interface NotificationTemplatesEditorProps {
  channel: "email" | "telegram"
  formatHint: string
  canManage?: boolean
}

export function NotificationTemplatesEditor({ channel, formatHint, canManage = true }: NotificationTemplatesEditorProps) {
  const [templates, setTemplates] = useState<NotificationTemplates>({})
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [expanded, setExpanded] = useState<NotificationEvent | null>(null)
  const [previews, setPreviews] = useState<Record<string, string>>({})
  const [previewLoading, setPreviewLoading] = useState<string | null>(null)
  const [validationErrors, setValidationErrors] = useState<Record<string, string[]>>({})
  const textareaRefs = useRef<Record<string, HTMLTextAreaElement | null>>({})

  useEffect(() => {
    getNotificationTemplatesAction(channel)
      .then((res) => {
        if (res.success && res.templates) setTemplates(res.templates)
      })
      .finally(() => setLoading(false))
  }, [channel])

  const updateTemplate = useCallback((event: NotificationEvent, value: string) => {
    setTemplates((prev) => {
      const next = { ...prev }
      if (value.trim()) {
        next[event] = value
      } else {
        delete next[event]
      }
      return next
    })
    setValidationErrors((prev) => {
      const next = { ...prev }
      delete next[event]
      return next
    })
  }, [])

  const resetTemplate = useCallback((event: NotificationEvent) => {
    setTemplates((prev) => {
      const next = { ...prev }
      delete next[event]
      return next
    })
    setPreviews((prev) => {
      const next = { ...prev }
      delete next[event]
      return next
    })
    setValidationErrors((prev) => {
      const next = { ...prev }
      delete next[event]
      return next
    })
  }, [])

  const loadPreview = useCallback(
    async (event: NotificationEvent) => {
      const template = templates[event] || ""
      if (!template.trim()) {
        setPreviews((p) => ({ ...p, [event]: "" }))
        return
      }
      setPreviewLoading(event)
      try {
        const res = await previewNotificationTemplateAction(channel, event, template)
        if (res.success) {
          setPreviews((p) => ({ ...p, [event]: res.rendered || "" }))
        }
      } catch {
        // ignore
      } finally {
        setPreviewLoading(null)
      }
    },
    [channel, templates]
  )

  const handleSave = async () => {
    setSaving(true)
    try {
      const res = await saveNotificationTemplatesAction(channel, templates)
      if (res.success) {
        toast.success(`${channel === "email" ? "Email" : "Telegram"} templates saved`)
      } else {
        toast.error(res.error || "Failed to save templates")
      }
    } catch {
      toast.error("Failed to save templates")
    } finally {
      setSaving(false)
    }
  }

  const handleValidate = async (event: NotificationEvent) => {
    const template = templates[event] || ""
    if (!template.trim()) {
      setValidationErrors((prev) => {
        const next = { ...prev }
        delete next[event]
        return next
      })
      return
    }
    const result = await validateNotificationTemplateAction(template)
    if (!result.valid) {
      setValidationErrors((prev) => ({ ...prev, [event]: result.errors }))
    } else {
      setValidationErrors((prev) => {
        const next = { ...prev }
        delete next[event]
        return next
      })
    }
  }

  const insertVariable = useCallback(
    (event: NotificationEvent, variable: TemplateVariable) => {
      const ta = textareaRefs.current[event]
      const current = templates[event] || ""
      if (!ta) {
        updateTemplate(event, current + `{{ ${variable.key} }}`)
        return
      }
      const start = ta.selectionStart
      const end = ta.selectionEnd
      const before = current.slice(0, start)
      const after = current.slice(end)
      const insert = `{{ ${variable.key} }}`
      const next = before + insert + after
      updateTemplate(event, next)
      requestAnimationFrame(() => {
        ta.focus()
        ta.selectionStart = ta.selectionEnd = start + insert.length
      })
    },
    [templates, updateTemplate]
  )

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-xs text-muted-foreground py-4">
        <Loader2 className="size-3.5 animate-spin" />
        <span>Loading templates...</span>
      </div>
    )
  }

  return (
    <Card className="w-full">
      <CardHeader>
        <div className="flex items-start gap-2.5">
          <Code className="size-5 text-primary shrink-0 mt-0.5" />
          <div>
            <CardTitle className="text-base">Notification Templates</CardTitle>
            <CardDescription className="mt-0.5">
              Customize the message generated for each event. Leave a template empty to use the platform default.
            </CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {/* Format hint */}
        <div className="flex items-center gap-2 text-xs text-muted-foreground px-1">
          <span className="font-semibold">Formatting:</span>
          <Badge variant="secondary" className="text-xs font-mono">
            {formatHint}
          </Badge>
        </div>

        {/* Help text */}
        <div className="text-xs text-muted-foreground px-1 space-y-1">
          <p>
            Use <code className="font-mono text-xs bg-muted/50 px-1 py-0.5 rounded">{"{{ variable }}"}</code> syntax to insert dynamic values. Click &quot;Insert Variable&quot; to browse available variables.
          </p>
        </div>

        {/* Variables Reference */}
        <details className="rounded-md border border-border/70 overflow-hidden">
          <summary className="px-3.5 py-2.5 text-xs font-semibold text-foreground cursor-pointer hover:bg-muted/30 transition-colors select-none">
            Available Template Variables
          </summary>
          <div className="px-3.5 pb-3.5 pt-1 space-y-3 border-t border-border/50">
            {Object.entries(
              TEMPLATE_VARIABLES.reduce<Record<string, TemplateVariable[]>>((acc, v) => {
                ;(acc[v.group] ||= []).push(v)
                return acc
              }, {})
            ).map(([group, vars]) => (
              <div key={group}>
                <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-1.5">{group}</h4>
                <div className="space-y-1">
                  {vars.map((v) => (
                    <div key={v.key} className="flex items-baseline gap-2 text-xs">
                      <code className="font-mono text-xs text-primary bg-primary/5 px-1.5 py-0.5 rounded shrink-0">
                        {`{{ ${v.key} }}`}
                      </code>
                      <span className="text-muted-foreground">{v.label}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </details>

        {/* Event sections */}
        {NOTIFICATION_EVENTS.map((evt) => {
          const isCustom = Boolean(templates[evt.value] && templates[evt.value]!.trim())
          const isExpanded = expanded === evt.value
          const vars = getVariablesForEvent(evt.value)
          const errors = validationErrors[evt.value]
          const hasPreview = Boolean(previews[evt.value])

          return (
            <div
              key={evt.value}
              className="rounded-md border border-border/70 overflow-hidden"
            >
              {/* Header */}
              <button
                type="button"
                onClick={() => {
                  const next = isExpanded ? null : evt.value
                  setExpanded(next)
                  if (next && !previews[next]) {
                    loadPreview(next)
                  }
                }}
                className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-left hover:bg-muted/30 transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {isCustom ? (
                    <CheckCircle2 className="size-3.5 text-emerald-500 shrink-0" />
                  ) : (
                    <div className="size-3.5 rounded-full border-2 border-muted-foreground/30 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <span className="text-xs font-semibold text-foreground">{evt.label}</span>
                    <span className="text-xs text-muted-foreground ml-2 hidden sm:inline">
                      {evt.description}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {isCustom && (
                    <Badge variant="info" className="text-xs px-1.5 py-0">
                      Custom
                    </Badge>
                  )}
                  <ChevronDown
                    className={`size-3.5 text-muted-foreground transition-transform ${isExpanded ? "rotate-180" : ""}`}
                  />
                </div>
              </button>

              {/* Expanded content */}
              {isExpanded && (
                <div className="px-3.5 pb-3.5 pt-1 space-y-3 border-t border-border/50">
                  {/* Template textarea + variable picker */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold text-foreground">
                        Message Template
                      </label>
                      {canManage !== false && (
                        <VariablePicker
                          variables={vars}
                          onSelect={(v) => insertVariable(evt.value, v)}
                        />
                      )}
                    </div>
                    <Textarea
                      ref={(el) => { textareaRefs.current[evt.value] = el }}
                      data-event={evt.value}
                      value={templates[evt.value] || ""}
                      onChange={(e) => updateTemplate(evt.value, e.target.value)}
                      onBlur={() => handleValidate(evt.value)}
                      placeholder={`Leave empty to use the platform default for ${evt.label.toLowerCase()}...`}
                      rows={6}
                      className="font-mono text-xs resize-y min-h-[120px]"
                    />
                    {errors && errors.length > 0 && (
                      <div className="flex items-start gap-2 text-xs text-destructive bg-destructive/5 border border-destructive/20 rounded p-2">
                        <AlertTriangle className="size-3 mt-0.5 shrink-0" />
                        <pre className="whitespace-pre-wrap font-mono text-xs">{errors.join("\n")}</pre>
                      </div>
                    )}
                  </div>

                  {/* Preview */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                        <Eye className="size-3 text-muted-foreground" />
                        <span>Preview</span>
                      </label>
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        onClick={() => loadPreview(evt.value)}
                        disabled={previewLoading === evt.value || !templates[evt.value]?.trim()}
                        className="text-xs h-6 cursor-pointer"
                      >
                        {previewLoading === evt.value ? (
                          <Loader2 className="size-3 animate-spin" />
                        ) : (
                          "Refresh"
                        )}
                      </Button>
                    </div>
                    <div className="rounded bg-muted/30 border border-border/50 p-3 text-xs text-foreground font-mono whitespace-pre-wrap min-h-[60px] max-h-[200px] overflow-auto">
                      {hasPreview ? previews[evt.value] : (
                        <span className="text-muted-foreground italic">
                          {templates[evt.value]?.trim()
                            ? "Click Refresh to see preview"
                            : "Platform default message will be used"}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex items-center justify-between pt-1">
                    {canManage !== false && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        onClick={() => resetTemplate(evt.value)}
                        disabled={!isCustom}
                        className="text-xs text-muted-foreground hover:text-destructive gap-1 cursor-pointer"
                      >
                        <RotateCcw className="size-3" />
                        <span>Reset to Default</span>
                      </Button>
                    )}
                    {isCustom ? (
                      <span className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">
                        Using custom template
                      </span>
                    ) : (
                      <span className="text-xs text-muted-foreground">
                        Using platform default
                      </span>
                    )}
                  </div>
                </div>
              )}
            </div>
          )
        })}

        {/* Save */}
        {canManage !== false && (
          <div className="pt-3 border-t border-border">
            <Button
              type="button"
              size="sm"
              disabled={saving}
              onClick={handleSave}
              className="gap-2 font-medium cursor-pointer"
            >
              {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Send className="size-3.5" />}
              <span>Save Templates</span>
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

// ---------------------------------------------------------------------------
// Variable Picker Dropdown
// ---------------------------------------------------------------------------

function VariablePicker({
  variables,
  onSelect,
}: {
  variables: TemplateVariable[]
  onSelect: (v: TemplateVariable) => void
}) {
  const grouped = variables.reduce<Record<string, TemplateVariable[]>>((acc, v) => {
    ;(acc[v.group] ||= []).push(v)
    return acc
  }, {})

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            type="button"
            variant="outline"
            size="xs"
            className="text-xs h-6 gap-1 cursor-pointer"
          />
        }
      >
        <span>+ Insert Variable</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56 max-h-72 overflow-y-auto">
        {Object.entries(grouped).map(([group, vars]) => (
          <DropdownMenuGroup key={group}>
            <DropdownMenuLabel className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              {group}
            </DropdownMenuLabel>
            {vars.map((v) => (
              <DropdownMenuItem
                key={v.key}
                onClick={() => onSelect(v)}
                className="flex items-center justify-between gap-2 cursor-pointer"
              >
                <span className="font-medium truncate">{v.label}</span>
                <span className="text-xs text-muted-foreground font-mono truncate">
                  {`{{ ${v.key} }}`}
                </span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
