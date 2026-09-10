import type { QaOperator, QaRuleConfig, QaRuleStatus, QaFailureSample } from "../types"

interface EvaluateContext {
  item: Record<string, any>
  itemId: number
}

function getNestedValue(obj: Record<string, any>, path: string): any {
  if (!path) return undefined
  const parts = path.split(".")
  let current: any = obj
  for (const part of parts) {
    if (current == null || typeof current !== "object") return undefined
    current = current[part]
  }
  return current
}

function valueExists(val: any): boolean {
  return val !== undefined && val !== null
}

function valueEmpty(val: any): boolean {
  if (val === undefined || val === null) return true
  if (typeof val === "string") return val.trim() === ""
  if (Array.isArray(val)) return val.length === 0
  if (typeof val === "object") return Object.keys(val).length === 0
  return false
}

function isNumeric(val: any): boolean {
  if (typeof val === "number") return !isNaN(val)
  if (typeof val === "string") return val.trim() !== "" && !isNaN(Number(val))
  return false
}

function toNumber(val: any): number | null {
  if (typeof val === "number") return val
  if (typeof val === "string") {
    const n = Number(val)
    return isNaN(n) ? null : n
  }
  return null
}

function isInteger(val: any): boolean {
  const n = toNumber(val)
  return n !== null && Number.isInteger(n)
}

function isBoolean(val: any): boolean {
  if (typeof val === "boolean") return true
  if (typeof val === "string") {
    const lower = val.toLowerCase()
    return ["true", "false", "1", "0", "yes", "no"].includes(lower)
  }
  return false
}

function isDate(val: any): boolean {
  if (val instanceof Date) return !isNaN(val.getTime())
  if (typeof val === "string" || typeof val === "number") {
    const d = new Date(val)
    return !isNaN(d.getTime())
  }
  return false
}

function isUrl(val: any): boolean {
  if (typeof val !== "string") return false
  try {
    new URL(val)
    return true
  } catch {
    return false
  }
}

function isEmail(val: any): boolean {
  if (typeof val !== "string") return false
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val)
}

function isUuid(val: any): boolean {
  if (typeof val !== "string") return false
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val)
}

function isIp(val: any): boolean {
  if (typeof val !== "string") return false
  const ipv4 = /^(\d{1,3}\.){3}\d{1,3}$/
  const ipv6 = /^([0-9a-fA-F]{0,4}:){2,7}[0-9a-fA-F]{0,4}$/
  return ipv4.test(val) || ipv6.test(val)
}

function isValidJson(val: any): boolean {
  if (typeof val !== "string") return false
  try {
    JSON.parse(val)
    return true
  } catch {
    return false
  }
}

const MAX_REGEX_LENGTH = 500
const REGEX_TIMEOUT_MS = 100

function safeRegexMatch(pattern: string, value: string): { match: boolean; error?: string } {
  if (pattern.length > MAX_REGEX_LENGTH) {
    return { match: false, error: "Regex pattern too long" }
  }
  try {
    const re = new RegExp(pattern)
    const start = Date.now()
    const match = re.test(value)
    if (Date.now() - start > REGEX_TIMEOUT_MS) {
      return { match: false, error: "Regex evaluation timed out" }
    }
    return { match }
  } catch {
    return { match: false, error: "Invalid regex pattern" }
  }
}

export interface EvaluateResult {
  status: QaRuleStatus
  checkedCount: number
  passedCount: number
  failedCount: number
  failureSamples: QaFailureSample[]
}

const MAX_FAILURE_SAMPLES = 10

export function evaluateRule(
  operator: QaOperator,
  config: QaRuleConfig,
  fieldPathOrItems: string | Record<string, any>[],
  maybeItems?: Record<string, any>[]
): EvaluateResult {
  const fieldPath = typeof fieldPathOrItems === "string" ? fieldPathOrItems : ((config as any)?.fieldPath ?? "")
  const items = Array.isArray(fieldPathOrItems) ? fieldPathOrItems : (maybeItems || [])

  const result: EvaluateResult = {
    status: "PASSED",
    checkedCount: 0,
    passedCount: 0,
    failedCount: 0,
    failureSamples: [],
  }

  for (const item of items) {
    const ctx: EvaluateContext = { item, itemId: (item as any)._id ?? (item as any).id ?? result.checkedCount }
    const passed = evaluateSingle(operator, config, fieldPath, ctx)
    result.checkedCount++
    if (passed) {
      result.passedCount++
    } else {
      result.failedCount++
      if (result.failureSamples.length < MAX_FAILURE_SAMPLES) {
        result.failureSamples.push({
          itemId: ctx.itemId,
          fieldPath: fieldPath,
          message: `Failed: ${operator}`,
        })
      }
    }
  }

  if (result.failedCount > 0) {
    result.status = "FAILED"
  }

  return result
}

function evaluateSingle(
  operator: QaOperator,
  config: QaRuleConfig,
  fieldPath: string,
  ctx: EvaluateContext
): boolean {
  const targetPath = fieldPath || (config as any)?.fieldPath || ""
  const val = ctx.item ? (targetPath ? getNestedValue(ctx.item, targetPath) : ctx.item) : undefined

  switch (operator) {
    case "exists": return valueExists(val)
    case "not_exists": return !valueExists(val)
    case "empty": return valueEmpty(val)
    case "not_empty": return !valueEmpty(val)
    case "null": return val === null || val === undefined
    case "not_null": return val !== null && val !== undefined

    case "is_string": return typeof val === "string"
    case "is_number": return isNumeric(val)
    case "is_integer": return isInteger(val)
    case "is_boolean": return isBoolean(val)
    case "is_date": return isDate(val)
    case "is_url": return isUrl(val)
    case "is_email": return isEmail(val)
    case "is_array": return Array.isArray(val)
    case "is_object": return val !== null && typeof val === "object" && !Array.isArray(val)

    case "eq": return toNumber(val) === toNumber(config.min)
    case "neq": return toNumber(val) !== toNumber(config.min)
    case "gt": return toNumber(val) !== null && toNumber(val)! > (config.min ?? 0)
    case "gte": return toNumber(val) !== null && toNumber(val)! >= (config.min ?? 0)
    case "lt": return toNumber(val) !== null && toNumber(val)! < (config.min ?? 0)
    case "lte": return toNumber(val) !== null && toNumber(val)! <= (config.min ?? 0)
    case "between": {
      const n = toNumber(val)
      return n !== null && n >= (config.min ?? 0) && n <= (config.max ?? 0)
    }

    case "equals": return String(val) === String(config.values?.[0] ?? "")
    case "contains": return typeof val === "string" && val.includes(String(config.values?.[0] ?? ""))
    case "starts_with": return typeof val === "string" && val.startsWith(String(config.values?.[0] ?? ""))
    case "ends_with": return typeof val === "string" && val.endsWith(String(config.values?.[0] ?? ""))
    case "min_length": return typeof val === "string" && val.length >= (config.length ?? 0)
    case "max_length": return typeof val === "string" && val.length <= (config.length ?? 0)
    case "matches_regex": {
      if (typeof val !== "string" || !config.regex) return false
      const { match } = safeRegexMatch(config.regex, val)
      return match
    }
    case "not_matches_regex": {
      if (typeof val !== "string" || !config.regex) return true
      const { match } = safeRegexMatch(config.regex, val)
      return !match
    }

    case "valid_email": return isEmail(val)
    case "valid_url": return isUrl(val)
    case "valid_uuid": return isUuid(val)
    case "valid_ip": return isIp(val)
    case "valid_date": return isDate(val)
    case "valid_json": return isValidJson(val)

    case "one_of": return config.values?.includes(String(val)) ?? false
    case "not_one_of": return !(config.values?.includes(String(val)) ?? false)

    case "field_compare": {
      const otherVal = ctx.item ? getNestedValue(ctx.item, config.compareField ?? "") : undefined
      const a = toNumber(val)
      const b = toNumber(otherVal)
      if (a === null || b === null) return false
      switch (config.compareOperator) {
        case "eq": return a === b
        case "neq": return a !== b
        case "gt": return a > b
        case "gte": return a >= b
        case "lt": return a < b
        case "lte": return a <= b
        default: return false
      }
    }

    case "conditional": {
      const condVal = ctx.item ? getNestedValue(ctx.item, config.conditionField ?? "") : undefined
      const condMet = evaluateCondition(condVal, config.conditionOperator ?? "eq", config.conditionValue ?? "")
      if (!condMet) return true
      const thenVal = ctx.item ? getNestedValue(ctx.item, (config as any).thenField ?? "") : undefined
      return evaluateCondition(thenVal, config.thenOperator ?? "exists", "")
    }

    default: return true
  }
}

function evaluateCondition(val: any, operator: string, expected: string): boolean {
  switch (operator) {
    case "eq": return String(val) === expected
    case "neq": return String(val) !== expected
    case "exists": return valueExists(val)
    case "not_exists": return !valueExists(val)
    case "empty": return valueEmpty(val)
    case "not_empty": return !valueEmpty(val)
    default: return true
  }
}

export function computeOverallStatus(
  ruleResults: { status: QaRuleStatus; ruleSeverity: string }[]
): "PASSED" | "PASSED_WITH_WARNINGS" | "FAILED" | "ERROR" {
  let hasError = false
  let hasWarning = false

  for (const r of ruleResults) {
    if (r.status === "FAILED" || r.status === "ERROR") {
      if (r.ruleSeverity === "error") hasError = true
      else if (r.ruleSeverity === "warning") hasWarning = true
    }
    if (r.status === "ERROR") {
      hasError = true
    }
  }

  if (hasError) return "FAILED"
  if (hasWarning) return "PASSED_WITH_WARNINGS"
  return "PASSED"
}
