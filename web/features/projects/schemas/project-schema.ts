import { z } from "zod"

export const createProjectSchema = z.object({
  name: z
    .string()
    .min(2, "Project name must be at least 2 characters")
    .max(100, "Project name must be less than 100 characters")
    .regex(/^[a-zA-Z0-9-_ ]+$/, "Only alphanumeric, dashes, underscores, and spaces allowed"),
  description: z.string().max(500, "Description cannot exceed 500 characters").optional().nullable(),
  repositoryUrl: z.string().url("Invalid URL format").optional().or(z.literal("")).nullable(),
})

export const updateProjectSchema = z.object({
  name: z
    .string()
    .min(2, "Project name must be at least 2 characters")
    .max(100, "Project name must be less than 100 characters")
    .regex(/^[a-zA-Z0-9-_ ]+$/, "Only alphanumeric, dashes, underscores, and spaces allowed")
    .optional(),
  description: z.string().max(500, "Description cannot exceed 500 characters").optional().nullable(),
  repositoryUrl: z.string().url("Invalid URL format").optional().or(z.literal("")).nullable(),
})

export type CreateProjectSchema = z.infer<typeof createProjectSchema>
export type UpdateProjectSchema = z.infer<typeof updateProjectSchema>
