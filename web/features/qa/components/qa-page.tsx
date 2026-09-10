"use client"

import { useState, useEffect } from "react"
import { Loader2, ShieldCheck } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import {
  getQaConfigForSpiderAction,
  createQaConfigAction,
  addQaRuleAction,
  updateQaRuleAction,
  deleteQaRuleAction,
} from "../actions/qa-actions"
import { QaRuleBuilder } from "./qa-rule-builder"
import type { QaConfig, QaRule } from "../types"

interface QaPageProps {
  spiderId: string
}

export function QaPage({ spiderId }: QaPageProps) {
  const [loading, setLoading] = useState(true)
  const [config, setConfig] = useState<(QaConfig & { rules: QaRule[] }) | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    loadConfig()
  }, [spiderId])

  async function loadConfig() {
    setLoading(true)
    try {
      const res = await getQaConfigForSpiderAction(spiderId)
      if (res.success) {
        setConfig(res.data ?? null)
      }
    } finally {
      setLoading(false)
    }
  }

  async function handleCreateConfig() {
    setSaving(true)
    try {
      const res = await createQaConfigAction(spiderId)
      if (res.success) {
        toast.success("QA configuration created")
        await loadConfig()
      } else {
        toast.error(res.error || "Failed to create QA config")
      }
    } finally {
      setSaving(false)
    }
  }

  async function handleAddRule(rule: Omit<QaRule, "id" | "configId" | "createdAt" | "updatedAt">) {
    if (!config) return
    setSaving(true)
    try {
      const res = await addQaRuleAction({ ...rule, configId: config.id })
      if (res.success) {
        toast.success("Rule added")
        await loadConfig()
      } else {
        toast.error(res.error || "Failed to add rule")
      }
    } finally {
      setSaving(false)
    }
  }

  async function handleUpdateRule(rule: QaRule) {
    setSaving(true)
    try {
      const res = await updateQaRuleAction({
        id: rule.id,
        name: rule.name,
        scope: rule.scope,
        fieldPath: rule.fieldPath,
        operator: rule.operator,
        configuration: rule.configuration,
        severity: rule.severity,
        enabled: rule.enabled,
        sortOrder: rule.sortOrder,
      })
      if (res.success) {
        toast.success("Rule updated")
        await loadConfig()
      } else {
        toast.error(res.error || "Failed to update rule")
      }
    } finally {
      setSaving(false)
    }
  }

  async function handleDeleteRule(id: string) {
    setSaving(true)
    try {
      const res = await deleteQaRuleAction(id)
      if (res.success) {
        toast.success("Rule deleted")
        await loadConfig()
      } else {
        toast.error(res.error || "Failed to delete rule")
      }
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="size-5 animate-spin text-muted-foreground" />
      </div>
    )
  }

  if (!config) {
    return (
      <div className="text-center py-12 space-y-4">
        <ShieldCheck className="size-10 text-muted-foreground/50 mx-auto" />
        <div>
          <p className="text-sm font-semibold text-foreground">No QA Configuration</p>
          <p className="text-xs text-muted-foreground max-w-sm mx-auto mt-1">
            Set up data quality rules to automatically validate crawl results after each run completes.
          </p>
        </div>
        <Button size="sm" onClick={handleCreateConfig} disabled={saving} className="cursor-pointer">
          {saving ? <Loader2 className="size-3.5 animate-spin mr-1.5" /> : null}
          Setup QA Rules
        </Button>
      </div>
    )
  }

  return (
    <div className="space-y-5">
      <div>
        <h3 className="text-sm font-semibold text-foreground">QA Rules</h3>
        <p className="text-xs text-muted-foreground mt-0.5">
          Rules run automatically after each crawl completes. {config.rules.length} rule{config.rules.length !== 1 ? "s" : ""} configured.
        </p>
      </div>

      <QaRuleBuilder
        rules={config.rules}
        onAdd={handleAddRule}
        onUpdate={handleUpdateRule}
        onDelete={handleDeleteRule}
      />
    </div>
  )
}
