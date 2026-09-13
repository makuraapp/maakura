import { describe, it, expect } from "vitest"
import type { WorkflowDefinition } from "../types"
import {
  validateWorkflowDefinition,
  normalizeWorkflowSteps,
  WORKFLOW_TEMPLATES,
} from "../lib/workflow-graph"

describe("Workflow Spider Chain Pipeline", () => {
  describe("validateWorkflowDefinition", () => {
    it("validates a simple single spider step workflow", () => {
      const def: WorkflowDefinition = {
        steps: [
          {
            id: "step-1",
            name: "Discovery Spider",
            projectId: "p1",
            spiderId: "s1",
            spiderName: "quotes_spider",
            arguments: {},
          },
        ],
      }

      const result = validateWorkflowDefinition(def)
      expect(result.valid).toBe(true)
      expect(result.errors).toHaveLength(0)
    })

    it("validates a two-stage spider chain with field data passing", () => {
      const def: WorkflowDefinition = {
        steps: [
          {
            id: "step-1",
            name: "Listing Crawler",
            projectId: "p1",
            spiderId: "s1",
            spiderName: "listing_spider",
            arguments: {},
          },
          {
            id: "step-2",
            name: "Details Crawler",
            projectId: "p1",
            spiderId: "s2",
            spiderName: "detail_spider",
            arguments: { depth_limit: 2 },
            inputMapping: {
              enabled: true,
              mode: "field",
              sourceField: "url",
              targetArg: "start_urls",
              passAs: "json",
            },
          },
        ],
      }

      const result = validateWorkflowDefinition(def)
      expect(result.valid).toBe(true)
      expect(result.errors).toHaveLength(0)
    })

    it("rejects empty workflow with no steps", () => {
      const def: WorkflowDefinition = { steps: [] }
      const result = validateWorkflowDefinition(def)
      expect(result.valid).toBe(false)
      expect(result.errors).toContain("Workflow must contain at least one spider step")
    })

    it("rejects duplicate step IDs", () => {
      const def: WorkflowDefinition = {
        steps: [
          { id: "step-1", name: "Spider A", projectId: "p1", spiderId: "s1" },
          { id: "step-1", name: "Spider B", projectId: "p1", spiderId: "s2" },
        ],
      }
      const result = validateWorkflowDefinition(def)
      expect(result.valid).toBe(false)
      expect(result.errors).toContain("Duplicate step ID: step-1")
    })

    it("rejects step with empty name", () => {
      const def: WorkflowDefinition = {
        steps: [
          { id: "step-1", name: "   ", projectId: "p1", spiderId: "s1" },
        ],
      }
      const result = validateWorkflowDefinition(def)
      expect(result.valid).toBe(false)
      expect(result.errors.some((e) => e.includes("must have a name"))).toBe(true)
    })

    it("rejects input mapping with missing target argument", () => {
      const def: WorkflowDefinition = {
        steps: [
          { id: "step-1", name: "Spider 1", projectId: "p1", spiderId: "s1" },
          {
            id: "step-2",
            name: "Spider 2",
            projectId: "p1",
            spiderId: "s2",
            inputMapping: {
              enabled: true,
              mode: "items_json",
              targetArg: "",
            },
          },
        ],
      }
      const result = validateWorkflowDefinition(def)
      expect(result.valid).toBe(false)
      expect(result.errors.some((e) => e.includes("no target argument name specified"))).toBe(true)
    })

    it("rejects field input mapping with missing source field", () => {
      const def: WorkflowDefinition = {
        steps: [
          { id: "step-1", name: "Spider 1", projectId: "p1", spiderId: "s1" },
          {
            id: "step-2",
            name: "Spider 2",
            projectId: "p1",
            spiderId: "s2",
            inputMapping: {
              enabled: true,
              mode: "field",
              sourceField: "",
              targetArg: "start_urls",
            },
          },
        ],
      }
      const result = validateWorkflowDefinition(def)
      expect(result.valid).toBe(false)
      expect(result.errors.some((e) => e.includes("no source field specified"))).toBe(true)
    })

    it("validates a step with multiple field mappings", () => {
      const def: WorkflowDefinition = {
        steps: [
          { id: "step-1", name: "Spider 1", projectId: "p1", spiderId: "s1" },
          {
            id: "step-2",
            name: "Spider 2",
            projectId: "p1",
            spiderId: "s2",
            inputMapping: {
              enabled: true,
              mode: "field",
              fieldMappings: [
                { sourceField: "product_url, url", targetArg: "urls", passAs: "json" },
                { sourceField: "category_id", targetArg: "cat_id", passAs: "first" },
              ],
            },
          },
        ],
      }
      const result = validateWorkflowDefinition(def)
      expect(result.valid).toBe(true)
      expect(result.errors).toHaveLength(0)
    })

    it("rejects multi-field mapping with empty sourceField in one entry", () => {
      const def: WorkflowDefinition = {
        steps: [
          { id: "step-1", name: "Spider 1", projectId: "p1", spiderId: "s1" },
          {
            id: "step-2",
            name: "Spider 2",
            projectId: "p1",
            spiderId: "s2",
            inputMapping: {
              enabled: true,
              mode: "field",
              fieldMappings: [
                { sourceField: "url", targetArg: "start_urls" },
                { sourceField: "", targetArg: "cat_id" },
              ],
            },
          },
        ],
      }
      const result = validateWorkflowDefinition(def)
      expect(result.valid).toBe(false)
      expect(result.errors.some((e) => e.includes("no source field specified"))).toBe(true)
    })

    it("rejects multi-field mapping with empty targetArg in one entry", () => {
      const def: WorkflowDefinition = {
        steps: [
          { id: "step-1", name: "Spider 1", projectId: "p1", spiderId: "s1" },
          {
            id: "step-2",
            name: "Spider 2",
            projectId: "p1",
            spiderId: "s2",
            inputMapping: {
              enabled: true,
              mode: "field",
              fieldMappings: [
                { sourceField: "url", targetArg: "start_urls" },
                { sourceField: "category", targetArg: "" },
              ],
            },
          },
        ],
      }
      const result = validateWorkflowDefinition(def)
      expect(result.valid).toBe(false)
      expect(result.errors.some((e) => e.includes("no target argument name specified"))).toBe(true)
    })

    it("validates a sequential workflow where data passing is disabled (enabled: false)", () => {
      const def: WorkflowDefinition = {
        steps: [
          { id: "step-1", name: "Spider 1", projectId: "p1", spiderId: "s1" },
          {
            id: "step-2",
            name: "Spider 2",
            projectId: "p1",
            spiderId: "s2",
            inputMapping: {
              enabled: false,
              mode: "field",
              sourceStepId: "step-1",
            },
          },
        ],
      }
      const result = validateWorkflowDefinition(def)
      expect(result.valid).toBe(true)
      expect(result.errors).toHaveLength(0)
    })

    it("validates when data passing is enabled but mapping rows are empty (treated as optional)", () => {
      const def: WorkflowDefinition = {
        steps: [
          { id: "step-1", name: "Spider 1", projectId: "p1", spiderId: "s1" },
          {
            id: "step-2",
            name: "Spider 2",
            projectId: "p1",
            spiderId: "s2",
            inputMapping: {
              enabled: true,
              mode: "field",
              fieldMappings: [
                { sourceField: "", targetArg: "" },
              ],
            },
          },
        ],
      }
      const result = validateWorkflowDefinition(def)
      expect(result.valid).toBe(true)
      expect(result.errors).toHaveLength(0)
    })
  })

  describe("normalizeWorkflowSteps (backward compatibility)", () => {
    it("returns steps directly when definition has modern steps array", () => {
      const def: WorkflowDefinition = {
        steps: [
          { id: "step-1", name: "Spider 1", projectId: "p1", spiderId: "s1" },
          { id: "step-2", name: "Spider 2", projectId: "p1", spiderId: "s2" },
        ],
      }
      const normalized = normalizeWorkflowSteps(def)
      expect(normalized).toHaveLength(2)
      expect(normalized[0].name).toBe("Spider 1")
      expect(normalized[1].name).toBe("Spider 2")
    })

    it("extracts and converts legacy node definitions to sequential steps", () => {
      const legacyDef: WorkflowDefinition = {
        nodes: [
          {
            id: "spider-1",
            type: "SPIDER",
            label: "Quotes Spider",
            config: {
              projectId: "proj-123",
              spiderId: "sp-456",
              spiderName: "quotes",
              arguments: { tag: "humor" },
            },
          },
          {
            id: "transform-1",
            type: "TRANSFORM" as any,
            label: "Extract Authors",
            config: {},
          },
          {
            id: "spider-2",
            type: "SPIDER",
            label: "Author Details",
            config: {
              projectId: "proj-123",
              spiderId: "sp-789",
              spiderName: "authors",
              inputMapping: {
                enabled: true,
                mode: "field",
                sourceField: "author_url",
                targetArg: "author_url",
              },
            },
          },
        ],
        edges: [
          { id: "e1", source: "spider-1", target: "transform-1" },
          { id: "e2", source: "transform-1", target: "spider-2" },
        ],
      }

      const steps = normalizeWorkflowSteps(legacyDef)
      expect(steps).toHaveLength(2)
      expect(steps[0].id).toBe("spider-1")
      expect(steps[0].name).toBe("Quotes Spider")
      expect(steps[0].spiderName).toBe("quotes")
      expect(steps[0].arguments).toEqual({ tag: "humor" })

      expect(steps[1].id).toBe("spider-2")
      expect(steps[1].name).toBe("Author Details")
      expect(steps[1].spiderName).toBe("authors")
      expect(steps[1].inputMapping?.enabled).toBe(true)
      expect(steps[1].inputMapping?.sourceField).toBe("author_url")
    })

    it("returns empty array for empty or null definition", () => {
      expect(normalizeWorkflowSteps(null)).toEqual([])
      expect(normalizeWorkflowSteps(undefined)).toEqual([])
      expect(normalizeWorkflowSteps({})).toEqual([])
    })
  })

  describe("WORKFLOW_TEMPLATES", () => {
    it("ensures all predefined templates have valid definitions and unique IDs", () => {
      expect(WORKFLOW_TEMPLATES.length).toBeGreaterThan(0)
      const templateIds = new Set<string>()

      for (const tmpl of WORKFLOW_TEMPLATES) {
        expect(templateIds.has(tmpl.id)).toBe(false)
        templateIds.add(tmpl.id)
        expect(tmpl.name.length).toBeGreaterThan(0)
        expect(tmpl.description.length).toBeGreaterThan(0)
        expect(tmpl.definition).toBeDefined()
        expect(Array.isArray(tmpl.definition.steps)).toBe(true)

        const validation = validateWorkflowDefinition(tmpl.definition)
        expect(validation.valid).toBe(true)
        expect(validation.errors).toHaveLength(0)
      }
    })
  })

  describe("Spider Workflow Association", () => {
    it("correctly identifies entry/start spider and step index in workflow definition", () => {
      const def: WorkflowDefinition = {
        steps: [
          {
            id: "step-1",
            name: "Discovery",
            projectId: "p1",
            spiderName: "quotes_spider",
            arguments: {},
          },
          {
            id: "step-2",
            name: "Extractor",
            projectId: "p1",
            spiderName: "author_spider",
            arguments: {},
          },
        ],
      }

      const steps = normalizeWorkflowSteps(def)
      expect(steps[0].spiderName).toBe("quotes_spider")
      expect(steps[1].spiderName).toBe("author_spider")

      // Entry step
      const isStartQuotes = steps.findIndex((s) => s.spiderName === "quotes_spider") === 0
      expect(isStartQuotes).toBe(true)

      // Secondary step
      const authorIdx = steps.findIndex((s) => s.spiderName === "author_spider")
      expect(authorIdx).toBe(1)
      expect(authorIdx === 0).toBe(false)
    })
  })
})

