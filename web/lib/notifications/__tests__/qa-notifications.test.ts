import { describe, it, expect } from "vitest"
import { NOTIFICATION_EVENTS } from "../types"
import {
  getVariablesForEvent,
  buildTemplateContext,
  renderTemplate,
  validateTemplate,
} from "../templates"
import { eventMeta, type NotificationContext } from "../formatters"

describe("QA Notification Events & Templates", () => {
  it("includes QA events in NOTIFICATION_EVENTS under QA category", () => {
    const qaEvents = NOTIFICATION_EVENTS.filter((e) => e.category === "QA")
    expect(qaEvents.map((e) => e.value)).toEqual(["qa_passed", "qa_failed", "qa_warning"])

    const qaPassed = NOTIFICATION_EVENTS.find((e) => e.value === "qa_passed")
    expect(qaPassed?.label).toBe("QA validation passed")
    expect(qaPassed?.category).toBe("QA")

    const qaFailed = NOTIFICATION_EVENTS.find((e) => e.value === "qa_failed")
    expect(qaFailed?.label).toBe("QA validation failed")
    expect(qaFailed?.category).toBe("QA")

    const qaWarning = NOTIFICATION_EVENTS.find((e) => e.value === "qa_warning")
    expect(qaWarning?.label).toBe("QA validation warning")
    expect(qaWarning?.category).toBe("QA")
  })

  it("returns QA variables for QA events", () => {
    const varsPassed = getVariablesForEvent("qa_passed")
    const varKeys = varsPassed.map((v) => v.key)

    expect(varKeys).toContain("qa.status")
    expect(varKeys).toContain("qa.checked")
    expect(varKeys).toContain("qa.passed")
    expect(varKeys).toContain("qa.failed")
    expect(varKeys).toContain("qa.warnings")
    expect(varKeys).toContain("qa.failure_rate")
    expect(varKeys).toContain("spider.name")
    expect(varKeys).toContain("project.name")
    expect(varKeys).toContain("link.url")
  })

  it("builds template context with QA statistics and renders custom template", () => {
    const ctx: NotificationContext = {
      entityType: "qa",
      projectName: "Ecommerce Scraper",
      spiderName: "amazon_spider",
      statusLabel: "PASSED_WITH_WARNINGS",
      qaChecked: 1500,
      qaPassed: 1475,
      qaFailed: 25,
      qaWarnings: 10,
      qaFailureRate: "1.7%",
      url: "/runs/run-123?tab=qa",
    }

    const contextMap = buildTemplateContext(ctx)
    expect(contextMap["qa.status"]).toBe("PASSED_WITH_WARNINGS")
    expect(contextMap["qa.checked"]).toBe("1,500")
    expect(contextMap["qa.passed"]).toBe("1,475")
    expect(contextMap["qa.failed"]).toBe("25")
    expect(contextMap["qa.warnings"]).toBe("10")
    expect(contextMap["qa.failure_rate"]).toBe("1.7%")

    const template = "QA for {{ spider.name }} finished with status {{ qa.status }} ({{ qa.passed }}/{{ qa.checked }} passed, failure rate: {{ qa.failure_rate }})."
    const rendered = renderTemplate(template, contextMap)

    expect(rendered).toBe("QA for amazon_spider finished with status PASSED_WITH_WARNINGS (1,475/1,500 passed, failure rate: 1.7%).")
  })

  it("validates templates containing QA variables without syntax errors", () => {
    const valid = validateTemplate("{{ spider.name }} QA status is {{ qa.status }} (failed: {{ qa.failed }})")
    expect(valid.valid).toBe(true)
    expect(valid.errors).toHaveLength(0)

    const invalid = validateTemplate("{{ spider.name }} {{ unknown.variable }}")
    expect(invalid.valid).toBe(false)
    expect(invalid.unknownVars).toContain("unknown.variable")
  })

  it("provides event metadata with icons and colors for all QA events", () => {
    const metaPassed = eventMeta("qa_passed")
    expect(metaPassed.title).toContain("Passed")
    expect(metaPassed.emailColor).toBe("#16a34a")

    const metaFailed = eventMeta("qa_failed")
    expect(metaFailed.title).toContain("Failed")
    expect(metaFailed.emailColor).toBe("#dc2626")

    const metaWarning = eventMeta("qa_warning")
    expect(metaWarning.title).toContain("Warning")
    expect(metaWarning.emailColor).toBe("#d97706")
  })
})
