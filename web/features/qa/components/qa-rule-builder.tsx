"use client"

import { useState } from "react"
import {
  Plus,
  Trash2,
  ChevronDown,
  ChevronRight,
  AlertTriangle,
  Info,
  XCircle,
  Check,
  ShieldCheck,
  Sparkles,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { tableShell } from "@/lib/ui-classes"
import { EmptyState } from "@/components/shared/empty-state"
import { cn } from "@/lib/utils"
import type {
  QaRule,
  QaOperator,
  QaScope,
  QaSeverity,
  QaRuleConfig,
} from "../types"

const OPERATOR_GROUPS = [
  {
    label: "Existence",
    operators: [
      { value: "exists", label: "Exists" },
      { value: "not_exists", label: "Not Exists" },
      { value: "empty", label: "Empty" },
      { value: "not_empty", label: "Not Empty" },
      { value: "null", label: "Is Null" },
      { value: "not_null", label: "Not Null" },
    ] as { value: QaOperator; label: string }[],
  },
  {
    label: "Types",
    operators: [
      { value: "is_string", label: "Is String" },
      { value: "is_number", label: "Is Number" },
      { value: "is_integer", label: "Is Integer" },
      { value: "is_boolean", label: "Is Boolean" },
      { value: "is_date", label: "Is Date" },
      { value: "is_url", label: "Is URL" },
      { value: "is_email", label: "Is Email" },
      { value: "is_array", label: "Is Array" },
      { value: "is_object", label: "Is Object" },
    ] as { value: QaOperator; label: string }[],
  },
  {
    label: "Numbers",
    operators: [
      { value: "eq", label: "= Equals" },
      { value: "neq", label: "≠ Not Equals" },
      { value: "gt", label: "> Greater Than" },
      { value: "gte", label: "≥ Greater or Equal" },
      { value: "lt", label: "< Less Than" },
      { value: "lte", label: "≤ Less or Equal" },
      { value: "between", label: "Between" },
    ] as { value: QaOperator; label: string }[],
  },
  {
    label: "Strings",
    operators: [
      { value: "equals", label: "Equals" },
      { value: "contains", label: "Contains" },
      { value: "starts_with", label: "Starts With" },
      { value: "ends_with", label: "Ends With" },
      { value: "min_length", label: "Min Length" },
      { value: "max_length", label: "Max Length" },
      { value: "matches_regex", label: "Matches Regex" },
      { value: "not_matches_regex", label: "Not Matches Regex" },
    ] as { value: QaOperator; label: string }[],
  },
  {
    label: "Validators",
    operators: [
      { value: "valid_email", label: "Valid Email" },
      { value: "valid_url", label: "Valid URL" },
      { value: "valid_uuid", label: "Valid UUID" },
      { value: "valid_ip", label: "Valid IP" },
      { value: "valid_date", label: "Valid Date" },
      { value: "valid_json", label: "Valid JSON" },
    ] as { value: QaOperator; label: string }[],
  },
  {
    label: "Allowed Values",
    operators: [
      { value: "one_of", label: "One Of" },
      { value: "not_one_of", label: "Not One Of" },
    ] as { value: QaOperator; label: string }[],
  },
  {
    label: "Cross-field",
    operators: [
      { value: "field_compare", label: "Compare Fields" },
      { value: "conditional", label: "Conditional (IF...THEN)" },
    ] as { value: QaOperator; label: string }[],
  },
]

const SEVERITY_CONFIG: Record<QaSeverity, { label: string; icon: React.ComponentType<{ className?: string }>; dotClass: string; badgeClass: string }> = {
  error: {
    label: "Error",
    icon: XCircle,
    dotClass: "bg-rose-500",
    badgeClass: "border-rose-200/60 bg-rose-50/50 text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-400",
  },
  warning: {
    label: "Warning",
    icon: AlertTriangle,
    dotClass: "bg-amber-500",
    badgeClass: "border-amber-200/60 bg-amber-50/50 text-amber-700 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-400",
  },
  info: {
    label: "Info",
    icon: Info,
    dotClass: "bg-blue-500",
    badgeClass: "border-blue-200/60 bg-blue-50/50 text-blue-700 dark:border-blue-900/50 dark:bg-blue-950/30 dark:text-blue-400",
  },
}

const SHORTCUTS = [
  { label: "Required", scope: "item" as QaScope, fieldPath: "", operator: "not_empty" as QaOperator, severity: "error" as QaSeverity, configuration: {} },
  { label: "Valid Email", scope: "item" as QaScope, fieldPath: "email", operator: "valid_email" as QaOperator, severity: "error" as QaSeverity, configuration: {} },
  { label: "Valid URL", scope: "item" as QaScope, fieldPath: "url", operator: "valid_url" as QaOperator, severity: "error" as QaSeverity, configuration: {} },
  { label: "Numeric", scope: "item" as QaScope, fieldPath: "", operator: "is_number" as QaOperator, severity: "error" as QaSeverity, configuration: {} },
  { label: "Positive Number", scope: "item" as QaScope, fieldPath: "", operator: "gt" as QaOperator, severity: "error" as QaSeverity, configuration: { min: 0 } },
  { label: "Regex", scope: "item" as QaScope, fieldPath: "", operator: "matches_regex" as QaOperator, severity: "error" as QaSeverity, configuration: { regex: "" } },
  { label: "Allowed Values", scope: "item" as QaScope, fieldPath: "", operator: "one_of" as QaOperator, severity: "error" as QaSeverity, configuration: { values: [] } },
  { label: "Date", scope: "item" as QaScope, fieldPath: "", operator: "valid_date" as QaOperator, severity: "error" as QaSeverity, configuration: {} },
]

interface QaRuleBuilderProps {
  rules: QaRule[]
  onAdd: (rule: Omit<QaRule, "id" | "configId" | "createdAt" | "updatedAt">) => void
  onUpdate: (rule: QaRule) => void
  onDelete: (id: string) => void
}

export function QaRuleBuilder({ rules, onAdd, onUpdate, onDelete }: QaRuleBuilderProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [showNewRule, setShowNewRule] = useState(false)

  const handleAddShortcut = (shortcut: typeof SHORTCUTS[0]) => {
    onAdd({
      name: shortcut.label,
      scope: shortcut.scope,
      fieldPath: shortcut.fieldPath,
      operator: shortcut.operator,
      configuration: shortcut.configuration,
      severity: shortcut.severity,
      enabled: true,
      sortOrder: rules.length,
    })
  }

  return (
    <div className="space-y-4 w-full">
      {/* Section Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
            <ShieldCheck className="size-4 text-primary" />
            <span>QA Data Validation ({rules.length})</span>
          </h3>
          <p className="text-xs text-muted-foreground">
            Automated assertions executed against scraped items to validate completeness and accuracy.
          </p>
        </div>
        {!showNewRule && (
          <Button
            size="sm"
            onClick={() => setShowNewRule(true)}
            className="gap-1.5 cursor-pointer text-xs font-semibold"
          >
            <Plus className="size-3.5" />
            <span>New Rule</span>
          </Button>
        )}
      </div>

      {/* Quick Templates Toolbar */}
      <div className="flex items-center gap-2 p-2.5 rounded-lg border border-border/70 bg-muted/20 text-xs overflow-x-auto">
        <div className="flex items-center gap-1.5 text-muted-foreground font-medium text-[11px] shrink-0 pl-1">
          <Sparkles className="size-3.5 text-primary" />
          <span>Quick Templates:</span>
        </div>
        <div className="flex items-center gap-1.5 flex-nowrap shrink-0">
          {SHORTCUTS.map((s) => (
            <button
              key={s.label}
              type="button"
              onClick={() => handleAddShortcut(s)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium border border-border/80 bg-card hover:bg-accent hover:border-primary/40 text-foreground transition-all cursor-pointer whitespace-nowrap"
            >
              <Plus className="size-3 text-muted-foreground" />
              <span>{s.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Add new rule form */}
      {showNewRule && (
        <NewRuleForm
          onAdd={(rule) => {
            onAdd(rule)
            setShowNewRule(false)
          }}
          onCancel={() => setShowNewRule(false)}
        />
      )}

      {/* Rules list or empty state */}
      {rules.length === 0 && !showNewRule ? (
        <div className={tableShell}>
          <EmptyState
            icon={ShieldCheck}
            title="No validation rules configured"
            description="Click any quick template above or create a custom rule to automatically validate crawled data."
          />
        </div>
      ) : (
        <div className="space-y-2.5">
          {rules.map((rule) => (
            <RuleCard
              key={rule.id}
              rule={rule}
              expanded={expandedId === rule.id}
              onToggleExpand={() => setExpandedId(expandedId === rule.id ? null : rule.id)}
              onUpdate={onUpdate}
              onDelete={onDelete}
            />
          ))}
        </div>
      )}
    </div>
  )
}

function RuleCard({
  rule,
  expanded,
  onToggleExpand,
  onUpdate,
  onDelete,
}: {
  rule: QaRule
  expanded: boolean
  onToggleExpand: () => void
  onUpdate: (rule: QaRule) => void
  onDelete: (id: string) => void
}) {
  const sev = SEVERITY_CONFIG[rule.severity] || SEVERITY_CONFIG.error

  return (
    <div
      className={cn(
        "rounded-xl border transition-all shadow-2xs overflow-hidden",
        expanded
          ? "border-primary/40 bg-card ring-1 ring-primary/20"
          : "bg-card border-border/80 hover:border-border"
      )}
    >
      <button
        type="button"
        onClick={onToggleExpand}
        className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left cursor-pointer transition-colors hover:bg-muted/30"
      >
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <span className={cn("size-2.5 rounded-full shrink-0", sev.dotClass)} />
          <div className="min-w-0 flex-1 flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span className="text-sm font-semibold text-foreground truncate">{rule.name}</span>
            {rule.fieldPath ? (
              <span className="text-[11px] font-mono text-muted-foreground bg-muted/60 px-1.5 py-0.5 rounded border border-border/40">
                {rule.fieldPath}
              </span>
            ) : (
              <span className="text-[11px] text-muted-foreground/70 italic">all fields</span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Badge variant="outline" className="text-[10px] font-mono px-2 py-0.5">
            {rule.operator}
          </Badge>
          <span
            className={cn(
              "text-[10px] font-semibold px-2 py-0.5 rounded-sm border capitalize",
              sev.badgeClass
            )}
          >
            {rule.severity}
          </span>
          <span className="text-[10px] text-muted-foreground border border-border/60 px-1.5 py-0.5 rounded-sm uppercase tracking-wider hidden sm:inline">
            {rule.scope}
          </span>
          {expanded ? (
            <ChevronDown className="size-4 text-muted-foreground shrink-0 ml-1" />
          ) : (
            <ChevronRight className="size-4 text-muted-foreground shrink-0 ml-1" />
          )}
        </div>
      </button>

      {expanded && (
        <div className="px-4 pb-4 pt-2 border-t border-border/60 bg-muted/10">
          <RuleEditor rule={rule} onSave={onUpdate} onDelete={() => onDelete(rule.id)} />
        </div>
      )}
    </div>
  )
}

function RuleEditor({
  rule,
  onSave,
  onDelete,
}: {
  rule: QaRule
  onSave: (rule: QaRule) => void
  onDelete: () => void
}) {
  const [name, setName] = useState(rule.name)
  const [scope, setScope] = useState<QaScope>(rule.scope)
  const [fieldPath, setFieldPath] = useState(rule.fieldPath || "")
  const [operator, setOperator] = useState<QaOperator>(rule.operator)
  const [severity, setSeverity] = useState<QaSeverity>(rule.severity)
  const [config, setConfig] = useState<QaRuleConfig>(rule.configuration)

  const needsField = !["field_compare", "conditional"].includes(operator)
  const needsValue = ["eq", "neq", "gt", "gte", "lt", "lte", "between", "equals", "contains", "starts_with", "ends_with", "min_length", "max_length", "matches_regex", "not_matches_regex", "one_of", "not_one_of"].includes(operator)
  const needsRegex = ["matches_regex", "not_matches_regex"].includes(operator)
  const needsValues = ["one_of", "not_one_of"].includes(operator)
  const needsCompareField = operator === "field_compare"
  const needsConditional = operator === "conditional"
  const needsMinMax = operator === "between"
  const needsLength = ["min_length", "max_length"].includes(operator)

  return (
    <div className="space-y-3 pt-3">
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className="text-[10px] font-semibold text-muted-foreground">Name</label>
          <Input value={name} onChange={(e) => setName(e.target.value)} className="h-8 text-xs" />
        </div>
        <div className="space-y-1">
          <label className="text-[10px] font-semibold text-muted-foreground">Severity</label>
          <Select value={severity} onValueChange={(v) => setSeverity(v as QaSeverity)}>
            <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="error">Error</SelectItem>
              <SelectItem value="warning">Warning</SelectItem>
              <SelectItem value="info">Info</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className="text-[10px] font-semibold text-muted-foreground">Scope</label>
          <Select value={scope} onValueChange={(v) => setScope(v as QaScope)}>
            <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="item">Per Item</SelectItem>
              <SelectItem value="dataset">Dataset</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {needsField && (
          <div className="space-y-1">
            <label className="text-[10px] font-semibold text-muted-foreground">Field Path</label>
            <Input
              value={fieldPath}
              onChange={(e) => setFieldPath(e.target.value)}
              placeholder="e.g. product.price"
              className="h-8 text-xs font-mono"
            />
          </div>
        )}
      </div>

      <div className="space-y-1">
        <label className="text-[10px] font-semibold text-muted-foreground">Operator</label>
        <Select value={operator} onValueChange={(v) => setOperator(v as QaOperator)}>
          <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            {OPERATOR_GROUPS.map((group) => (
              <div key={group.label}>
                <div className="px-2 py-1 text-[10px] font-semibold text-muted-foreground">{group.label}</div>
                {group.operators.map((op) => (
                  <SelectItem key={op.value} value={op.value} className="text-xs">
                    {op.label}
                  </SelectItem>
                ))}
              </div>
            ))}
          </SelectContent>
        </Select>
      </div>

      {needsMinMax && (
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="text-[10px] font-semibold text-muted-foreground">Min</label>
            <Input
              type="number"
              value={config.min ?? ""}
              onChange={(e) => setConfig({ ...config, min: Number(e.target.value) })}
              className="h-8 text-xs font-mono"
            />
          </div>
          <div className="space-y-1">
            <label className="text-[10px] font-semibold text-muted-foreground">Max</label>
            <Input
              type="number"
              value={config.max ?? ""}
              onChange={(e) => setConfig({ ...config, max: Number(e.target.value) })}
              className="h-8 text-xs font-mono"
            />
          </div>
        </div>
      )}

      {needsRegex && (
        <div className="space-y-1">
          <label className="text-[10px] font-semibold text-muted-foreground">Regex Pattern</label>
          <Input
            value={config.regex ?? ""}
            onChange={(e) => setConfig({ ...config, regex: e.target.value })}
            placeholder="^\\+977-9[678]\\d{8}$"
            className="h-8 text-xs font-mono"
          />
        </div>
      )}

      {needsValues && (
        <div className="space-y-1">
          <label className="text-[10px] font-semibold text-muted-foreground">Values (comma-separated)</label>
          <Input
            value={(config.values ?? []).join(", ")}
            onChange={(e) => setConfig({ ...config, values: e.target.value.split(",").map((v) => v.trim()).filter(Boolean) })}
            placeholder="active, inactive, pending"
            className="h-8 text-xs font-mono"
          />
        </div>
      )}

      {needsLength && (
        <div className="space-y-1">
          <label className="text-[10px] font-semibold text-muted-foreground">Length</label>
          <Input
            type="number"
            value={config.length ?? ""}
            onChange={(e) => setConfig({ ...config, length: Number(e.target.value) })}
            className="h-8 text-xs font-mono"
          />
        </div>
      )}

      {needsCompareField && (
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="text-[10px] font-semibold text-muted-foreground">Compare Field</label>
            <Input
              value={config.compareField ?? ""}
              onChange={(e) => setConfig({ ...config, compareField: e.target.value })}
              placeholder="field_path"
              className="h-8 text-xs font-mono"
            />
          </div>
          <div className="space-y-1">
            <label className="text-[10px] font-semibold text-muted-foreground">Compare Operator</label>
            <Select
              value={config.compareOperator ?? "eq"}
              onValueChange={(v) => setConfig({ ...config, compareOperator: v })}
            >
              <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="eq">=</SelectItem>
                <SelectItem value="neq">≠</SelectItem>
                <SelectItem value="gt">&gt;</SelectItem>
                <SelectItem value="gte">≥</SelectItem>
                <SelectItem value="lt">&lt;</SelectItem>
                <SelectItem value="lte">≤</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      )}

      {needsConditional && (
        <div className="space-y-2 p-2 rounded border border-dashed border-border">
          <div className="text-[10px] font-semibold text-muted-foreground">IF condition</div>
          <div className="grid grid-cols-3 gap-2">
            <Input
              value={config.conditionField ?? ""}
              onChange={(e) => setConfig({ ...config, conditionField: e.target.value })}
              placeholder="Field"
              className="h-8 text-xs font-mono"
            />
            <Select
              value={config.conditionOperator ?? "eq"}
              onValueChange={(v) => setConfig({ ...config, conditionOperator: v })}
            >
              <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="eq">Equals</SelectItem>
                <SelectItem value="neq">Not Equals</SelectItem>
                <SelectItem value="exists">Exists</SelectItem>
                <SelectItem value="not_exists">Not Exists</SelectItem>
                <SelectItem value="empty">Empty</SelectItem>
                <SelectItem value="not_empty">Not Empty</SelectItem>
              </SelectContent>
            </Select>
            <Input
              value={config.conditionValue ?? ""}
              onChange={(e) => setConfig({ ...config, conditionValue: e.target.value })}
              placeholder="Value"
              className="h-8 text-xs font-mono"
            />
          </div>
          <div className="text-[10px] font-semibold text-muted-foreground">THEN check</div>
          <div className="grid grid-cols-2 gap-2">
            <Input
              value={config.thenField ?? ""}
              onChange={(e) => setConfig({ ...config, thenField: e.target.value })}
              placeholder="Then field"
              className="h-8 text-xs font-mono"
            />
            <Select
              value={config.thenOperator ?? "exists"}
              onValueChange={(v) => setConfig({ ...config, thenOperator: v })}
            >
              <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="exists">Exists</SelectItem>
                <SelectItem value="not_exists">Not Exists</SelectItem>
                <SelectItem value="empty">Empty</SelectItem>
                <SelectItem value="not_empty">Not Empty</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      )}

      {needsValue && !needsMinMax && !needsRegex && !needsValues && !needsLength && !needsCompareField && !needsConditional && (
        <div className="space-y-1">
          <label className="text-[10px] font-semibold text-muted-foreground">Value</label>
          <Input
            value={config.min ?? ""}
            onChange={(e) => setConfig({ ...config, min: Number(e.target.value) })}
            className="h-8 text-xs font-mono"
          />
        </div>
      )}

      <div className="flex items-center justify-between pt-3 border-t border-border/60">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onDelete}
          className="text-xs text-destructive hover:bg-destructive/10 cursor-pointer gap-1.5"
        >
          <Trash2 className="size-3.5" />
          <span>Delete Rule</span>
        </Button>
        <Button
          type="button"
          size="sm"
          onClick={() => onSave({ ...rule, name, scope, fieldPath: fieldPath || null, operator, severity, configuration: config })}
          className="text-xs font-semibold cursor-pointer gap-1.5"
        >
          <Check className="size-3.5" />
          <span>Save Changes</span>
        </Button>
      </div>
    </div>
  )
}

function NewRuleForm({
  onAdd,
  onCancel,
}: {
  onAdd: (rule: Omit<QaRule, "id" | "configId" | "createdAt" | "updatedAt">) => void
  onCancel: () => void
}) {
  const [name, setName] = useState("")
  const [scope, setScope] = useState<QaScope>("item")
  const [fieldPath, setFieldPath] = useState("")
  const [operator, setOperator] = useState<QaOperator>("exists")
  const [severity, setSeverity] = useState<QaSeverity>("error")
  const [config, setConfig] = useState<QaRuleConfig>({})

  return (
    <div className="rounded-xl border border-primary/40 bg-card p-4 sm:p-5 space-y-4 shadow-xs">
      <div className="flex items-center justify-between pb-3 border-b border-border">
        <div>
          <h4 className="text-sm font-semibold text-foreground">Add Custom Validation Rule</h4>
          <p className="text-xs text-muted-foreground">Define assertion logic and failure threshold</p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className="text-[11px] font-semibold text-foreground">Rule Name *</label>
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Price Required"
            className="h-8 text-xs bg-background"
            autoFocus
          />
        </div>
        <div className="space-y-1">
          <label className="text-[11px] font-semibold text-foreground">Severity</label>
          <Select value={severity} onValueChange={(v) => setSeverity(v as QaSeverity)}>
            <SelectTrigger className="h-8 text-xs bg-background"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="error" className="text-xs">Error (Blocks crawl item)</SelectItem>
              <SelectItem value="warning" className="text-xs">Warning (Flags review)</SelectItem>
              <SelectItem value="info" className="text-xs">Info (Log only)</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="space-y-1">
          <label className="text-[11px] font-semibold text-foreground">Scope</label>
          <Select value={scope} onValueChange={(v) => setScope(v as QaScope)}>
            <SelectTrigger className="h-8 text-xs bg-background"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="item" className="text-xs">Per Item</SelectItem>
              <SelectItem value="dataset" className="text-xs">Entire Dataset</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <label className="text-[11px] font-semibold text-foreground">Field Path</label>
          <Input
            value={fieldPath}
            onChange={(e) => setFieldPath(e.target.value)}
            placeholder="e.g. product.price"
            className="h-8 text-xs font-mono bg-background"
          />
        </div>
        <div className="space-y-1">
          <label className="text-[11px] font-semibold text-foreground">Operator</label>
          <Select value={operator} onValueChange={(v) => setOperator(v as QaOperator)}>
            <SelectTrigger className="h-8 text-xs bg-background"><SelectValue /></SelectTrigger>
            <SelectContent>
              {OPERATOR_GROUPS.map((group) => (
                <div key={group.label}>
                  <div className="px-2 py-1 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">{group.label}</div>
                  {group.operators.map((op) => (
                    <SelectItem key={op.value} value={op.value} className="text-xs">{op.label}</SelectItem>
                  ))}
                </div>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="flex justify-end gap-2 pt-2 border-t border-border">
        <Button variant="outline" size="sm" onClick={onCancel} className="text-xs cursor-pointer">
          Cancel
        </Button>
        <Button
          size="sm"
          disabled={!name.trim()}
          onClick={() => onAdd({ name: name.trim(), scope, fieldPath: fieldPath || null, operator, configuration: config, severity, enabled: true, sortOrder: 0 })}
          className="text-xs font-semibold cursor-pointer gap-1.5"
        >
          <Plus className="size-3.5" />
          <span>Add Rule</span>
        </Button>
      </div>
    </div>
  )
}
