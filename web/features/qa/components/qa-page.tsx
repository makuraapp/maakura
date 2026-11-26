"use client"

import { useState, useEffect, useCallback } from "react"
import { Loader2, ShieldCheck, Plus } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/shared/empty-state"
import { tableShell } from "@/lib/ui-classes"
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

  const loadConfig = useCallback(async () => {
    setLoading(true)
    try {
      const res = await getQaConfigForSpiderAction(spiderId)
      if (res.success) {
        setConfig(res.data ?? null)
      }
    } finally {
      setLoading(false)
    }
  }, [spiderId])

  useEffect(() => {
    loadConfig()
  }, [loadConfig])

  async function handleCreateConfig() {
    setSaving(true)
    try {
      const res = await createQaConfigAction(spiderId)
      if (res.success) {
        toast.success("QA configuration initialized")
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
        toast.success(`Rule "${rule.name}" added`)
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
        toast.success(`Rule "${rule.name}" updated`)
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
        toast.success("Rule removed")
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
      <div className={tableShell}>
        <EmptyState
          icon={ShieldCheck}
          title="No QA Configuration"
          description="Enable data quality rules to automatically validate crawl outputs, detect schema anomalies, and ensure required fields on every run."
          action={
            <Button
              size="sm"
              onClick={handleCreateConfig}
              disabled={saving}
              className="gap-1.5 cursor-pointer text-xs font-semibold"
            >
              {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
              <span>Enable QA Rules</span>
            </Button>
          }
        />
      </div>
    )
  }

  return (
    <div className="space-y-4 w-full">
      <QaRuleBuilder
        rules={config.rules}
        onAdd={handleAddRule}
        onUpdate={handleUpdateRule}
        onDelete={handleDeleteRule}
      />
    </div>
  )
}
