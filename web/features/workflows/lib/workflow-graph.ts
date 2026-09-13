import type { WorkflowDefinition, SpiderStepDef } from "../types"

export interface WorkflowTemplate {
  id: string
  name: string
  description: string
  iconName: string
  definition: WorkflowDefinition
}

export const WORKFLOW_TEMPLATES: WorkflowTemplate[] = [
  {
    id: "blank",
    name: "Single Spider Step",
    description: "Start with a single spider execution step and chain additional spiders as needed.",
    iconName: "Plus",
    definition: {
      steps: [
        {
          id: "step-1",
          name: "Primary Spider",
          projectId: "",
          spiderId: "",
          spiderName: "",
          arguments: {},
        },
      ],
    },
  },
  {
    id: "two_stage_chain",
    name: "Two-Stage Spider Chain (Discovery → Details)",
    description: "Run a discovery spider to gather URLs, then automatically pass those URLs to extract full details.",
    iconName: "Link2",
    definition: {
      steps: [
        {
          id: "step-1",
          name: "Listing / Discovery Spider",
          projectId: "",
          spiderId: "",
          spiderName: "",
          arguments: {},
        },
        {
          id: "step-2",
          name: "Detail Extractor",
          projectId: "",
          spiderId: "",
          spiderName: "",
          arguments: {},
          inputMapping: {
            enabled: true,
            mode: "field",
            sourceField: "url",
            targetArg: "start_urls",
            passAs: "json",
          },
        },
      ],
    },
  },
]

export function normalizeWorkflowSteps(def?: WorkflowDefinition | null): SpiderStepDef[] {
  if (!def) return []
  if (Array.isArray(def.steps) && def.steps.length > 0) {
    return def.steps
  }
  // Backwards compatibility: extract from legacy node definitions
  if (Array.isArray(def.nodes) && def.nodes.length > 0) {
    return def.nodes
      .filter(n => n.type === "SPIDER" || !n.type)
      .map(n => ({
        id: n.id,
        name: n.label || (n.config?.spiderName as string) || n.id,
        projectId: (n.config?.projectId as string) || "",
        spiderId: (n.config?.spiderId as string) || "",
        spiderName: (n.config?.spiderName as string) || "",
        arguments: (n.config?.arguments as Record<string, any>) || {},
        inputMapping: n.config?.inputMapping,
      }))
  }
  return []
}

export function validateWorkflowDefinition(def: WorkflowDefinition): { valid: boolean; errors: string[] } {
  const errors: string[] = []
  const steps = normalizeWorkflowSteps(def)

  if (steps.length === 0) {
    errors.push("Workflow must contain at least one spider step")
    return { valid: false, errors }
  }

  const seenIds = new Set<string>()
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i]
    if (!step.id) {
      errors.push(`Step at position ${i + 1} has no identifier`)
    } else if (seenIds.has(step.id)) {
      errors.push(`Duplicate step ID: ${step.id}`)
    } else {
      seenIds.add(step.id)
    }

    if (!step.name?.trim()) {
      errors.push(`Step ${i + 1} must have a name`)
    }

    if (step.inputMapping?.enabled) {
      if (step.inputMapping.mode === "field") {
        const mappings =
          step.inputMapping.fieldMappings && step.inputMapping.fieldMappings.length > 0
            ? step.inputMapping.fieldMappings
            : [
                {
                  sourceField: step.inputMapping.sourceField || "",
                  targetArg: step.inputMapping.targetArg || "",
                },
              ]

        for (let mIdx = 0; mIdx < mappings.length; mIdx++) {
          const m = mappings[mIdx]
          const label = mappings.length > 1 ? ` (mapping ${mIdx + 1})` : ""
          // If mapping row is completely empty, it is optional and ignored
          if (!m.targetArg?.trim() && !m.sourceField?.trim()) {
            continue
          }
          if (!m.targetArg?.trim()) {
            errors.push(
              `Step "${step.name || step.id}" has data input enabled but no target argument name specified${label}`
            )
          }
          if (!m.sourceField?.trim()) {
            errors.push(
              `Step "${step.name || step.id}" has field input mode but no source field specified${label}`
            )
          }
        }
      } else {
        if (!step.inputMapping.targetArg?.trim()) {
          errors.push(
            `Step "${step.name || step.id}" has data input enabled but no target argument name specified`
          )
        }
      }
    }
  }

  return { valid: errors.length === 0, errors }
}
