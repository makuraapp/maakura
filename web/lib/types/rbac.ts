export interface WorkspaceMember {
  id: string
  workspaceId: string
  userId: string
  role: string
  createdAt: string
  updatedAt: string
  // Joined fields
  userName?: string
  userEmail?: string
}

export interface ProjectMember {
  id: string
  projectId: string
  userId: string
  role: string
  createdAt: string
  updatedAt: string
  // Joined fields
  userName?: string
  userEmail?: string
}

export type WorkspaceRole = "owner" | "admin" | "developer" | "operator" | "viewer"
export type ProjectRole = "project_developer" | "project_operator" | "project_viewer"

export const WORKSPACE_ROLES: { value: WorkspaceRole; label: string; description: string }[] = [
  { value: "admin", label: "Admin", description: "Full access except ownership transfer and workspace deletion" },
  { value: "developer", label: "Developer", description: "Create/edit spiders, deployments, run crawlers" },
  { value: "operator", label: "Operator", description: "Run/stop/retry crawlers, view logs and results" },
  { value: "viewer", label: "Viewer", description: "Read-only access to projects and resources" },
]

export const PROJECT_ROLES: { value: ProjectRole; label: string; description: string }[] = [
  { value: "project_developer", label: "Developer", description: "Full project access: spiders, deployments, runs, schedules" },
  { value: "project_operator", label: "Operator", description: "Run/stop crawlers, view logs, enable/disable schedules" },
  { value: "project_viewer", label: "Viewer", description: "Read-only access to project resources" },
]
