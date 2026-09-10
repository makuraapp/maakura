import { CronExpressionParser } from "cron-parser"

/**
 * Validates a cron expression and computes next execution date.
 */
export function calculateNextRunDate(
  cronExpr: string,
  tz: string = "UTC",
  currentDate?: Date
): Date {
  if (cronExpr === "@once" || cronExpr.startsWith("@once")) {
    return currentDate || new Date()
  }
  const options = {
    currentDate: currentDate || new Date(),
    tz: tz || "UTC",
  }
  const interval = CronExpressionParser.parse(cronExpr, options)
  return interval.next().toDate()
}

/**
 * Computes upcoming preview dates for a cron schedule.
 */
export function calculateNextRuns(
  cronExpr: string,
  tz: string = "UTC",
  count: number = 5,
  startDate?: Date
): string[] {
  if (cronExpr === "@once" || cronExpr.startsWith("@once")) {
    const base = startDate || new Date()
    return [base.toISOString()]
  }
  const options = {
    currentDate: startDate || new Date(),
    tz: tz || "UTC",
  }
  const interval = CronExpressionParser.parse(cronExpr, options)
  const runs: string[] = []
  for (let i = 0; i < count; i++) {
    const nextVal = interval.next()
    const iso = nextVal ? nextVal.toISOString() : null
    if (iso) {
      runs.push(iso)
    }
  }
  return runs
}
