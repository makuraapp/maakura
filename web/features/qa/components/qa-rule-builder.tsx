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

const SEVERITY_CONFIG: Record<QaSeverity, { label: string; icon: any; dotClass: string }> = {
  error: { label: "Error", icon: XCircle, dotClass: "bg-red-500" },
  warning: { label: "Warning", icon: AlertTriangle, dotClass: "bg-amber-500" },
  info: { label: "Info", icon: Info, dotClass: "bg-blue-500" },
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
    <div className="space-y-3">
      {/* Shortcuts */}
      <div className="flex flex-wrap gap-1.5">
        {SHORTCUTS.map((s) => (
          <Button
            key={s.label}
            variant="outline"
            size="xs"
            onClick={() => handleAddShortcut(s)}
            className="text-xs h-7 cursor-pointer"
          >
            <Plus className="size-3 mr-1" />
            {s.label}
          </Button>
        ))}
      </div>

      {/* Rules list */}
      <div className="space-y-2">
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

      {/* Add new rule */}
      {!showNewRule ? (
        <Button
          variant="outline"
          size="sm"
          onClick={() => setShowNewRule(true)}
          className="w-full cursor-pointer"
        >
          <Plus className="size-3.5 mr-1.5" />
          Add Custom Rule
        </Button>
      ) : (
        <NewRuleForm
          onAdd={(rule) => {
            onAdd(rule)
            setShowNewRule(false)
          }}
          onCancel={() => setShowNewRule(false)}
        />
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
        "rounded-md border transition-colors",
        expanded ? "border-primary/30 bg-primary/5" : "bg-card border-border hover:border-border/80"
      )}
    >
      <button
        type="button"
        onClick={onToggleExpand}
        className="w-full flex items-center gap-3 px-4 py-3 text-left cursor-pointer"
      >
        <span className={cn("size-2 rounded-full shrink-0", sev.dotClass)} />
        <span className="text-sm font-medium text-foreground truncate flex-1">{rule.name}</span>
        {rule.fieldPath && (
          <span className="text-xs text-muted-foreground font-mono hidden sm:inline">
            {rule.fieldPath}
          </span>
        )}
        <Badge variant="outline" className="text-[10px] px-1.5 py-0 font-mono shrink-0">
          {rule.operator}
        </Badge>
        <Badge variant="outline" className={cn("text-[10px] px-1.5 py-0 capitalize shrink-0")}>
          {rule.severity}
        </Badge>
        {expanded ? (
          <ChevronDown className="size-4 text-muted-foreground shrink-0" />
        ) : (
          <ChevronRight className="size-4 text-muted-foreground shrink-0" />
        )}
      </button>

      {expanded && (
        <div className="px-4 pb-4 border-t border-border/50">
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

      <div className="flex justify-end gap-2 pt-1">
        <Button variant="destructive" size="xs" onClick={onDelete} className="cursor-pointer">
          <Trash2 className="size-3 mr-1" /> Delete
        </Button>
        <Button
          size="xs"
          onClick={() => onSave({ ...rule, name, scope, fieldPath: fieldPath || null, operator, severity, configuration: config })}
          className="cursor-pointer"
        >
          <Check className="size-3 mr-1" /> Save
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
    <div className="rounded-md border border-primary/30 bg-primary/5 p-3 space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className="text-[10px] font-semibold text-muted-foreground">Rule Name *</label>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Price Required" className="h-8 text-xs" autoFocus />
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
          <label className="text-[10px] font-semibold text-muted-foreground">Field Path</label>
          <Input value={fieldPath} onChange={(e) => setFieldPath(e.target.value)} placeholder="e.g. product.price" className="h-8 text-xs font-mono" />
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
                    <SelectItem key={op.value} value={op.value} className="text-xs">{op.label}</SelectItem>
                  ))}
                </div>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="outline" size="xs" onClick={onCancel} className="cursor-pointer">Cancel</Button>
        <Button
          size="xs"
          disabled={!name.trim()}
          onClick={() => onAdd({ name: name.trim(), scope, fieldPath: fieldPath || null, operator, configuration: config, severity, enabled: true, sortOrder: 0 })}
          className="cursor-pointer"
        >
          <Plus className="size-3 mr-1" /> Add Rule
        </Button>
      </div>
    </div>
  )
}
