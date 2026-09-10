export type QaScope = "item" | "dataset"
export type QaSeverity = "error" | "warning" | "info"
export type QaRunStatus = "PENDING" | "RUNNING" | "PASSED" | "PASSED_WITH_WARNINGS" | "FAILED" | "ERROR"
export type QaRuleStatus = "PASSED" | "FAILED" | "SKIPPED" | "ERROR"

export type QaOperator =
  // Existence
  | "exists" | "not_exists" | "empty" | "not_empty" | "null" | "not_null"
  // Type checks
  | "is_string" | "is_number" | "is_integer" | "is_boolean" | "is_date" | "is_url" | "is_email" | "is_array" | "is_object"
  // Numbers
  | "eq" | "neq" | "gt" | "gte" | "lt" | "lte" | "between"
  // Strings
  | "equals" | "contains" | "starts_with" | "ends_with" | "min_length" | "max_length" | "matches_regex" | "not_matches_regex"
  // Validators
  | "valid_email" | "valid_url" | "valid_uuid" | "valid_ip" | "valid_date" | "valid_json"
  // Allowed values
  | "one_of" | "not_one_of"
  // Cross-field
  | "field_compare" | "conditional"

export interface QaRuleConfig {
  // For between
  min?: number
  max?: number
  // For regex
  regex?: string
  // For one_of / not_one_of
  values?: string[]
  // For field_compare
  compareField?: string
  compareOperator?: string
  // For conditional
  conditionField?: string
  conditionOperator?: string
  conditionValue?: string
  thenField?: string
  thenOperator?: string
  thenConfig?: QaRuleConfig
  // For min_length / max_length
  length?: number
}

export interface QaConfig {
  id: string
  spiderId: string
  version: number
  enabled: boolean
  createdAt: string
  updatedAt: string
}

export interface QaRule {
  id: string
  configId: string
  name: string
  scope: QaScope
  fieldPath: string | null
  operator: QaOperator
  configuration: QaRuleConfig
  severity: QaSeverity
  enabled: boolean
  sortOrder: number
  createdAt: string
  updatedAt: string
}

export interface QaRun {
  id: string
  runId: string
  configId: string | null
  configVersion: number
  status: QaRunStatus
  checkedCount: number
  passedCount: number
  failedCount: number
  warningCount: number
  infoCount: number
  failureRate: number
  failureSamples: QaFailureSample[]
  errorMessage: string | null
  startedAt: string | null
  finishedAt: string | null
  createdAt: string
}

export interface QaRuleResult {
  id: string
  qaRunId: string
  ruleId: string
  ruleName: string
  ruleOperator: string
  ruleSeverity: string
  status: QaRuleStatus
  checkedCount: number
  passedCount: number
  failedCount: number
  failureSamples: QaFailureSample[]
  createdAt: string
}

export interface QaFailureSample {
  itemId: number
  fieldPath?: string
  value?: any
  message: string
}

export interface CreateQaConfigInput {
  spiderId: string
}

export interface CreateQaRuleInput {
  configId: string
  name: string
  scope: QaScope
  fieldPath?: string | null
  operator: QaOperator
  configuration: QaRuleConfig
  severity: QaSeverity
  enabled?: boolean
  sortOrder?: number
}

export interface UpdateQaRuleInput {
  id: string
  name?: string
  scope?: QaScope
  fieldPath?: string | null
  operator?: QaOperator
  configuration?: QaRuleConfig
  severity?: QaSeverity
  enabled?: boolean
  sortOrder?: number
}
