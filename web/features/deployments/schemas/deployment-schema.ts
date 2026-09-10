import { z } from "zod"

export const createDeploymentSchema = z.object({
  projectId: z.string().uuid("Invalid project ID"),
  image: z
    .string()
    .min(1, "Docker image reference is required")
    .max(1024, "Image reference must be less than 1024 characters"),
  imageDigest: z.string().max(255).optional(),
  gitCommit: z.string().max(128).optional(),
})

export type CreateDeploymentSchema = z.infer<typeof createDeploymentSchema>
