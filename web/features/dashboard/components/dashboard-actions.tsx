"use client"

import { Can } from "@/lib/hooks/use-permissions"
import { Permissions } from "@/lib/rbac/permissions"
import { CreateProjectDialog } from "@/features/projects/components/create-project-dialog"

export function DashboardActions() {
  return (
    <Can permission={Permissions.PROJECT_CREATE}>
      <CreateProjectDialog />
    </Can>
  )
}
