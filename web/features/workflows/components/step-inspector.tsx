"use client"

import React, { useState, useEffect } from "react"
import {
  X,
  Box,
  FolderGit2,
  Sliders,
  Trash2,
  Copy,
  ChevronLeft,
  ChevronRight,
  ArrowRight,
  HelpCircle,
  Database,
  Check,
  AlertCircle,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { Badge } from "@/components/ui/badge"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { listCrawlersForProjectAction } from "../actions/workflow-actions"
import type { SpiderStepDef } from "../types"

interface StepInspectorProps {
  step: SpiderStepDef
  index: number
  totalSteps: number
  projects: Array<{ id: string; name: string }>
  onUpdate: (updated: SpiderStepDef) => void
  onDelete: () => void
  onDuplicate: () => void
  onMoveEarlier: () => void
  onMoveLater: () => void
  onClose: () => void
}

export function StepInspector({
  step,
  index,
  totalSteps,
  projects,
  onUpdate,
  onDelete,
  onDuplicate,
  onMoveEarlier,
  onMoveLater,
  onClose,
}: StepInspectorProps) {
  const isFirst = index === 0
  const isLast = index === totalSteps - 1

  const [availableSpiders, setAvailableSpiders] = useState<
    Array<{ id: string; name: string; spiderName: string; projectId: string }>
  >([])
  const [loadingSpiders, setLoadingSpiders] = useState(false)
  const [argsJson, setArgsJson] = useState(JSON.stringify(step.arguments || {}, null, 2))
  const [jsonError, setJsonError] = useState<string | null>(null)

  // Sync argsJson when step changes
  useEffect(() => {
    setArgsJson(JSON.stringify(step.arguments || {}, null, 2))
    setJsonError(null)
  }, [step.id, step.arguments])

  // Fetch spiders when projectId changes
  useEffect(() => {
    let active = true
    const load = async () => {
      setLoadingSpiders(true)
      const res = await listCrawlersForProjectAction(step.projectId || undefined)
      if (active && res.success && res.data) {
        setAvailableSpiders(res.data)
      }
      if (active) setLoadingSpiders(false)
    }
    load()
    return () => {
      active = false
    }
  }, [step.projectId])

  const handleSpiderSelect = (crawlerId: string) => {
    const crawler = availableSpiders.find((c) => c.id === crawlerId)
    if (crawler) {
      onUpdate({
        ...step,
        spiderId: crawler.id,
        spiderName: crawler.spiderName,
        name: step.name.startsWith("Step ") || !step.name ? crawler.name : step.name,
      })
    }
  }

  const handleJsonChange = (val: string) => {
    setArgsJson(val)
    if (!val.trim()) {
      setJsonError(null)
      onUpdate({ ...step, arguments: {} })
      return
    }
    try {
      const parsed = JSON.parse(val)
      if (typeof parsed !== "object" || Array.isArray(parsed) || parsed === null) {
        setJsonError("Arguments must be a JSON object (key-value pairs)")
        return
      }
      setJsonError(null)
      onUpdate({ ...step, arguments: parsed })
    } catch {
      setJsonError("Invalid JSON syntax")
    }
  }

  return (
    <div className="w-96 border-l border-border bg-card flex flex-col h-full shrink-0 shadow-lg select-none">
      {/* Header */}
      <div className="p-4 border-b border-border flex items-center justify-between bg-muted/20">
        <div className="flex items-center gap-2 min-w-0">
          <Badge variant="info" className="text-xs px-2 font-mono font-semibold">
            Step {index + 1}
          </Badge>
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-foreground truncate">
              {step.name || `Step ${index + 1}`}
            </h3>
            <p className="text-[11px] text-muted-foreground truncate">Configure spider execution</p>
          </div>
        </div>
        <Button
          variant="ghost"
          size="sm"
          className="size-7 p-0 hover:bg-muted text-muted-foreground hover:text-foreground"
          onClick={onClose}
        >
          <X className="size-4" />
        </Button>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        {/* Step Name */}
        <div className="space-y-1.5">
          <Label className="text-xs font-semibold text-foreground">Step Label</Label>
          <Input
            value={step.name}
            onChange={(e) => onUpdate({ ...step, name: e.target.value })}
            placeholder="e.g. Discovery Spider"
            className="h-8 text-xs font-medium"
          />
        </div>

        {/* Project & Spider Selection */}
        <div className="space-y-3 p-3 rounded-lg border border-border bg-muted/20">
          <div className="flex items-center gap-1.5">
            <Box className="size-3.5 text-primary" />
            <span className="text-xs font-semibold text-foreground">Spider Assignment</span>
          </div>

          <div className="space-y-1.5">
            <Label className="text-[11px] text-muted-foreground">Crawler Project</Label>
            <Select
              value={step.projectId || ""}
              onValueChange={(val) => {
                onUpdate({ ...step, projectId: val || "", spiderId: "", spiderName: "" })
              }}
            >
              <SelectTrigger className="h-8 text-xs bg-background">
                <SelectValue placeholder="Select project..." />
              </SelectTrigger>
              <SelectContent>
                {projects.map((p) => (
                  <SelectItem key={p.id} value={p.id} className="text-xs">
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label className="text-[11px] text-muted-foreground">Target Spider</Label>
            <Select
              value={step.spiderId || ""}
              onValueChange={handleSpiderSelect}
              disabled={loadingSpiders || availableSpiders.length === 0}
            >
              <SelectTrigger className="h-8 text-xs bg-background">
                <SelectValue
                  placeholder={
                    loadingSpiders
                      ? "Loading spiders..."
                      : availableSpiders.length === 0
                      ? "No spiders in project"
                      : "Choose spider..."
                  }
                />
              </SelectTrigger>
              <SelectContent>
                {availableSpiders.map((c) => (
                  <SelectItem key={c.id} value={c.id} className="text-xs">
                    <span className="font-medium">{c.name}</span>{" "}
                    <span className="text-[11px] text-muted-foreground font-mono">
                      ({c.spiderName})
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {step.spiderName && (
            <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground font-mono bg-background border rounded px-2 py-1">
              <span className="text-emerald-500 font-bold">&#x2713;</span>
              <span>spider: {step.spiderName}</span>
            </div>
          )}
        </div>

        {/* Data Passing Section (for Step 2+) */}
        {!isFirst && (
          <div className="space-y-3 p-3 rounded-lg border border-border bg-muted/20">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <ArrowRight className="size-3.5 text-primary" />
                <span className="text-xs font-semibold text-foreground">
                  Pass Data from Previous Spider
                </span>
              </div>
              <Switch
                checked={step.inputMapping?.enabled ?? false}
                onCheckedChange={(checked) => {
                  onUpdate({
                    ...step,
                    inputMapping: {
                      enabled: checked,
                      mode: step.inputMapping?.mode || "field",
                      sourceField: step.inputMapping?.sourceField || "url",
                      targetArg: step.inputMapping?.targetArg || "start_urls",
                      passAs: step.inputMapping?.passAs || "json",
                    },
                  })
                }}
              />
            </div>

            {step.inputMapping?.enabled ? (
              <div className="space-y-3 pt-2 border-t border-border/60">
                <div className="space-y-1.5">
                  <Label className="text-[11px] text-muted-foreground">Mode</Label>
                  <Select
                    value={step.inputMapping.mode || "field"}
                    onValueChange={(val: any) =>
                      onUpdate({
                        ...step,
                        inputMapping: { ...step.inputMapping!, mode: val },
                      })
                    }
                  >
                    <SelectTrigger className="h-8 text-xs bg-background">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="field" className="text-xs">
                        Field Extraction (e.g. url &rarr; start_urls)
                      </SelectItem>
                      <SelectItem value="items_json" className="text-xs">
                        Raw Items JSON (pass all scraped items)
                      </SelectItem>
                      <SelectItem value="run_id" className="text-xs">
                        Previous Run ID (pass crawl run UUID)
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {step.inputMapping.mode === "field" && (
                  <>
                    <div className="space-y-1.5">
                      <Label className="text-[11px] text-muted-foreground">
                        Source Field from Previous Items
                      </Label>
                      <Input
                        value={step.inputMapping.sourceField || ""}
                        onChange={(e) =>
                          onUpdate({
                            ...step,
                            inputMapping: { ...step.inputMapping!, sourceField: e.target.value },
                          })
                        }
                        placeholder="e.g. url or product_url"
                        className="h-8 text-xs font-mono bg-background"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label className="text-[11px] text-muted-foreground">
                        Pass Values As Format
                      </Label>
                      <Select
                        value={step.inputMapping.passAs || "json"}
                        onValueChange={(val: any) =>
                          onUpdate({
                            ...step,
                            inputMapping: { ...step.inputMapping!, passAs: val },
                          })
                        }
                      >
                        <SelectTrigger className="h-8 text-xs bg-background">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="json" className="text-xs font-mono">
                            JSON Array (["https://..."])
                          </SelectItem>
                          <SelectItem value="comma_separated" className="text-xs font-mono">
                            Comma-Separated List (url1,url2)
                          </SelectItem>
                          <SelectItem value="first" className="text-xs font-mono">
                            Single Item (first match)
                          </SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </>
                )}

                <div className="space-y-1.5">
                  <Label className="text-[11px] text-muted-foreground">
                    Target Argument for this Spider
                  </Label>
                  <Input
                    value={step.inputMapping.targetArg || ""}
                    onChange={(e) =>
                      onUpdate({
                        ...step,
                        inputMapping: { ...step.inputMapping!, targetArg: e.target.value },
                      })
                    }
                    placeholder="e.g. start_urls or items"
                    className="h-8 text-xs font-mono bg-background"
                  />
                  <p className="text-[10px] text-muted-foreground">
                    Injected into Scrapy CLI as <code className="font-mono text-primary">-a {step.inputMapping.targetArg || "target"}=...</code>
                  </p>
                </div>
              </div>
            ) : (
              <p className="text-[11px] text-muted-foreground italic">
                Enable to automatically feed items extracted by Step {index} into this spider.
              </p>
            )}
          </div>
        )}

        {/* Static Spider Arguments */}
        <div className="space-y-2 p-3 rounded-lg border border-border bg-muted/20">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <Sliders className="size-3.5 text-primary" />
              <span className="text-xs font-semibold text-foreground">Static Arguments</span>
            </div>
            <span className="text-[10px] font-mono text-muted-foreground">JSON Object</span>
          </div>

          <Textarea
            value={argsJson}
            onChange={(e) => handleJsonChange(e.target.value)}
            rows={4}
            placeholder='{ "depth_limit": 2 }'
            className="font-mono text-xs bg-background leading-relaxed"
          />

          {jsonError ? (
            <div className="flex items-center gap-1 text-[11px] text-destructive">
              <AlertCircle className="size-3 shrink-0" />
              <span>{jsonError}</span>
            </div>
          ) : (
            <p className="text-[10px] text-muted-foreground">
              Always passed to Scrapy CLI via <code className="font-mono text-primary">-a key=value</code>.
            </p>
          )}
        </div>

        {/* Reordering & Actions */}
        <div className="space-y-2 pt-2 border-t border-border">
          <Label className="text-xs font-semibold text-foreground block">Step Actions</Label>
          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="outline"
              size="sm"
              className="text-xs h-8 cursor-pointer"
              disabled={isFirst}
              onClick={onMoveEarlier}
            >
              <ChevronLeft className="size-3 mr-1" />
              Move Earlier
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="text-xs h-8 cursor-pointer"
              disabled={isLast}
              onClick={onMoveLater}
            >
              Move Later
              <ChevronRight className="size-3 ml-1" />
            </Button>
          </div>

          <div className="flex items-center gap-2 pt-1">
            <Button
              variant="outline"
              size="sm"
              className="flex-1 text-xs h-8 cursor-pointer"
              onClick={onDuplicate}
            >
              <Copy className="size-3 mr-1" />
              Duplicate
            </Button>
            {totalSteps > 1 && (
              <Button
                variant="destructive"
                size="sm"
                className="text-xs h-8 cursor-pointer"
                onClick={onDelete}
              >
                <Trash2 className="size-3 mr-1" />
                Delete
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
