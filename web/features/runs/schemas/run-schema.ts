import { z } from "zod"

export const runSpiderSchema = z.object({
  projectId: z.string().min(1, "Project ID is required"),
  deploymentId: z.string().optional().nullable(),
  storageId: z.string().optional().nullable(),
  scheduleId: z.string().optional().nullable(),
  triggerType: z
    .enum(["MANUAL", "SCHEDULE", "API", "WEBHOOK", "DEPENDENCY"])
    .default("MANUAL"),
  outputFormat: z.string().optional().nullable(),
  spiderName: z
    .string()
    .min(1, "Spider name is required")
    .max(255, "Spider name must be less than 255 characters")
    .regex(/^[a-zA-Z0-9_-]+$/, "Spider name can only contain letters, numbers, hyphens, and underscores"),
  spiderArgs: z.record(z.string(), z.any()).default({}),
  cpuLimit: z.number().min(0.1).max(32).optional().nullable(),
  memoryLimit: z.string().optional().nullable(),
  timeoutSeconds: z.number().int().min(0).optional().nullable(),
  proxyUrl: z.string().url("Invalid proxy URL").optional().or(z.literal("")),
})

export type RunSpiderSchema = z.infer<typeof runSpiderSchema>
