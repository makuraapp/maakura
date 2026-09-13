"use client"

import React, { useState, useEffect } from "react"
import {
  X,
  Box,
  Trash2,
  ArrowRight,
  Plus,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { listCrawlersForProjectAction } from "../actions/workflow-actions"
import type { SpiderStepDef, FieldMappingEntry } from "../types"

interface StepInspectorProps {
  step: SpiderStepDef
  index: number
  totalSteps: number
  projects: Array<{ id: string; name: string }>
  onUpdate: (updated: SpiderStepDef) => void
  onDelete: () => void
  onDuplicate?: () => void
  onMoveEarlier?: () => void
  onMoveLater?: () => void
  onClose: () => void
}

export function StepInspector({
  step,
  index,
  totalSteps,
  projects,
  onUpdate,
  onDelete,
  onClose,
}: StepInspectorProps) {
  const isFirst = index === 0

  const [availableSpiders, setAvailableSpiders] = useState<
    Array<{ id: string; name: string; spiderName: string; projectId: string }>
  >([])
  const [loadingSpiders, setLoadingSpiders] = useState(false)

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
        <div className="flex items-center gap-1">
          {totalSteps > 1 && (
            <Button
              variant="ghost"
              size="sm"
              className="size-7 p-0 hover:bg-destructive/10 text-muted-foreground hover:text-destructive cursor-pointer"
              onClick={onDelete}
              title="Delete step"
            >
              <Trash2 className="size-3.5" />
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            className="size-7 p-0 hover:bg-muted text-muted-foreground hover:text-foreground cursor-pointer"
            onClick={onClose}
            title="Close inspector"
          >
            <X className="size-4" />
          </Button>
        </div>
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
            <Label className="text-[11px] text-muted-foreground">Spider Project</Label>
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
        {!isFirst && (() => {
          if (!step.inputMapping) {
            return (
              <div className="p-3 rounded-lg border border-dashed border-border bg-muted/10">
                <div className="flex items-center gap-1.5 min-w-0 text-muted-foreground">
                  <ArrowRight className="size-3.5 shrink-0" />
                  <span className="text-xs font-medium">
                    No connection to previous spider. Connect this step on the canvas to pass data.
                  </span>
                </div>
              </div>
            )
          }

          const fieldMappings: FieldMappingEntry[] =
            step.inputMapping.fieldMappings && step.inputMapping.fieldMappings.length > 0
              ? step.inputMapping.fieldMappings
              : step.inputMapping.sourceField || step.inputMapping.targetArg
              ? [
                  {
                    sourceField: step.inputMapping.sourceField || "",
                    targetArg: step.inputMapping.targetArg || "",
                    passAs: step.inputMapping.passAs || "json",
                  },
                ]
              : []

          const handleUpdateFieldMapping = (
            mappingIdx: number,
            field: keyof FieldMappingEntry,
            value: string
          ) => {
            const updatedMappings = [...fieldMappings]
            updatedMappings[mappingIdx] = {
              ...updatedMappings[mappingIdx],
              [field]: value,
            }
            onUpdate({
              ...step,
              inputMapping: {
                ...step.inputMapping!,
                enabled: updatedMappings.some((m) => m.targetArg?.trim() || m.sourceField?.trim()),
                sourceField: updatedMappings[0]?.sourceField || "",
                targetArg: updatedMappings[0]?.targetArg || "",
                passAs: updatedMappings[0]?.passAs || "json",
                fieldMappings: updatedMappings,
              },
            })
          }

          const handleAddFieldMapping = () => {
            const updatedMappings: FieldMappingEntry[] = [
              ...fieldMappings,
              {
                sourceField: "url",
                targetArg: "start_urls",
                passAs: "json",
              },
            ]
            onUpdate({
              ...step,
              inputMapping: {
                ...step.inputMapping!,
                enabled: true,
                sourceField: updatedMappings[0]?.sourceField || "",
                targetArg: updatedMappings[0]?.targetArg || "",
                passAs: updatedMappings[0]?.passAs || "json",
                fieldMappings: updatedMappings,
              },
            })
          }

          const handleRemoveFieldMapping = (mappingIdx: number) => {
            const updatedMappings = fieldMappings.filter((_, idx) => idx !== mappingIdx)
            onUpdate({
              ...step,
              inputMapping: {
                ...step.inputMapping!,
                enabled: updatedMappings.length > 0,
                sourceField: updatedMappings[0]?.sourceField || "",
                targetArg: updatedMappings[0]?.targetArg || "",
                passAs: updatedMappings[0]?.passAs || "json",
                fieldMappings: updatedMappings,
              },
            })
          }

          return (
            <div className="space-y-3 p-3 rounded-lg border border-border bg-muted/20">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <ArrowRight className="size-3.5 text-primary shrink-0" />
                  <span className="text-xs font-semibold text-foreground truncate">
                    Data Passing from Previous Spider
                  </span>
                </div>

                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={handleAddFieldMapping}
                  className="h-6 text-[11px] gap-1 px-2 cursor-pointer shrink-0"
                >
                  <Plus className="size-3" />
                  <span>Add Field</span>
                </Button>
              </div>

              {fieldMappings.length === 0 ? (
                <div className="p-3.5 rounded-md border border-dashed border-border bg-muted/20 text-center space-y-2">
                  <p className="text-xs text-muted-foreground">
                    No data mappings configured. This spider will run sequentially with its default arguments.
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={handleAddFieldMapping}
                    className="h-7 text-xs gap-1 cursor-pointer"
                  >
                    <Plus className="size-3 text-primary" />
                    <span>Add Field Mapping</span>
                  </Button>
                </div>
              ) : (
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
                          Field Extraction (Multi-field mapping)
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

                  {step.inputMapping.mode === "field" ? (
                    <div className="space-y-2.5">
                      {fieldMappings.map((mapping, mIdx) => (
                        <div
                          key={mIdx}
                          className="p-2.5 rounded-md border border-border/80 bg-background space-y-2 relative"
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
                              Field Mapping #{mIdx + 1}
                            </span>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              onClick={() => handleRemoveFieldMapping(mIdx)}
                              className="size-5 text-muted-foreground hover:text-destructive hover:bg-destructive/10 cursor-pointer"
                              title="Delete this field mapping"
                            >
                              <Trash2 className="size-3" />
                            </Button>
                          </div>

                          <div className="space-y-1">
                            <Label className="text-[10px] text-muted-foreground">
                              Source Field(s)
                            </Label>
                            <Input
                              value={mapping.sourceField}
                              onChange={(e) =>
                                handleUpdateFieldMapping(mIdx, "sourceField", e.target.value)
                              }
                              placeholder="e.g. product_url, url"
                              className="h-7 text-xs font-mono bg-background"
                            />
                            <p className="text-[9px] text-muted-foreground">
                              Comma-separated fallback fields (e.g. <code className="text-primary">product_url, url</code>)
                            </p>
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <div className="space-y-1">
                              <Label className="text-[10px] text-muted-foreground">
                                Target Argument
                              </Label>
                              <Input
                                value={mapping.targetArg}
                                onChange={(e) =>
                                  handleUpdateFieldMapping(mIdx, "targetArg", e.target.value)
                                }
                                placeholder="e.g. start_urls"
                                className="h-7 text-xs font-mono bg-background"
                              />
                            </div>

                            <div className="space-y-1">
                              <Label className="text-[10px] text-muted-foreground">
                                Pass Format
                              </Label>
                              <Select
                                value={mapping.passAs || "json"}
                                onValueChange={(val: any) =>
                                  handleUpdateFieldMapping(mIdx, "passAs", val)
                                }
                              >
                                <SelectTrigger className="h-7 text-xs bg-background font-mono">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="json" className="text-xs font-mono">
                                    JSON Array
                                  </SelectItem>
                                  <SelectItem value="comma_separated" className="text-xs font-mono">
                                    Comma-delimited
                                  </SelectItem>
                                  <SelectItem value="first" className="text-xs font-mono">
                                    Single / First
                                  </SelectItem>
                                </SelectContent>
                              </Select>
                            </div>
                          </div>

                          <p className="text-[10px] text-muted-foreground font-mono">
                            CLI: <code className="text-primary">-a {mapping.targetArg || "arg"}=...</code>
                          </p>
                        </div>
                      ))}
                    </div>
                  ) : (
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
                        Injected into Scrapy CLI as{" "}
                        <code className="font-mono text-primary">
                          -a {step.inputMapping.targetArg || "target"}=...
                        </code>
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>
          )
        })()}
      </div>
    </div>
  )
}
