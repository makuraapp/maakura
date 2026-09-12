"use client"

import { createContext, useContext, useMemo } from "react"
import { useSession } from "next-auth/react"
import { Permissions, type Permission } from "@/lib/rbac/permissions"

// Re-export Permissions for convenience
export { Permissions }
export type { Permission }

// Role-to-permissions mapping (mirrors server-side RolePermissions)
const ROLE_PERMISSIONS: Record<string, Permission[]> = {
  super_admin: Object.values(Permissions),
  owner: Object.values(Permissions),
  admin: [
    Permissions.WORKSPACE_VIEW,
    Permissions.MEMBER_VIEW, Permissions.MEMBER_INVITE, Permissions.MEMBER_UPDATE_ROLE, Permissions.MEMBER_REMOVE,
    Permissions.PROJECT_VIEW, Permissions.PROJECT_CREATE, Permissions.PROJECT_UPDATE, Permissions.PROJECT_DELETE, Permissions.PROJECT_MANAGE_ACCESS,
    Permissions.SPIDER_VIEW, Permissions.SPIDER_CREATE, Permissions.SPIDER_UPDATE, Permissions.SPIDER_DELETE,
    Permissions.DEPLOYMENT_VIEW, Permissions.DEPLOYMENT_CREATE, Permissions.DEPLOYMENT_ROLLBACK, Permissions.DEPLOYMENT_DELETE,
    Permissions.RUN_VIEW, Permissions.RUN_CREATE, Permissions.RUN_STOP, Permissions.RUN_RETRY,
    Permissions.SCHEDULE_VIEW, Permissions.SCHEDULE_CREATE, Permissions.SCHEDULE_UPDATE, Permissions.SCHEDULE_DELETE, Permissions.SCHEDULE_ENABLE, Permissions.SCHEDULE_DISABLE,
    Permissions.STORAGE_VIEW, Permissions.STORAGE_CREATE, Permissions.STORAGE_UPDATE, Permissions.STORAGE_DELETE,
    Permissions.INTEGRATION_VIEW, Permissions.INTEGRATION_CONNECT, Permissions.INTEGRATION_DISCONNECT, Permissions.INTEGRATION_MANAGE,
    Permissions.SETTINGS_VIEW, Permissions.SETTINGS_MANAGE,
    Permissions.CREDENTIAL_VIEW, Permissions.CREDENTIAL_MANAGE,
    Permissions.WORKFLOW_VIEW, Permissions.WORKFLOW_CREATE, Permissions.WORKFLOW_UPDATE, Permissions.WORKFLOW_DELETE, Permissions.WORKFLOW_RUN, Permissions.WORKFLOW_SCHEDULE,
  ],
  developer: [
    Permissions.WORKSPACE_VIEW,
    Permissions.MEMBER_VIEW,
    Permissions.PROJECT_VIEW, Permissions.PROJECT_UPDATE,
    Permissions.SPIDER_VIEW, Permissions.SPIDER_CREATE, Permissions.SPIDER_UPDATE, Permissions.SPIDER_DELETE,
    Permissions.DEPLOYMENT_VIEW, Permissions.DEPLOYMENT_CREATE, Permissions.DEPLOYMENT_ROLLBACK,
    Permissions.RUN_VIEW, Permissions.RUN_CREATE, Permissions.RUN_STOP, Permissions.RUN_RETRY,
    Permissions.SCHEDULE_VIEW, Permissions.SCHEDULE_CREATE, Permissions.SCHEDULE_UPDATE, Permissions.SCHEDULE_DELETE, Permissions.SCHEDULE_ENABLE, Permissions.SCHEDULE_DISABLE,
    Permissions.STORAGE_VIEW,
    Permissions.INTEGRATION_VIEW, Permissions.INTEGRATION_CONNECT,
    Permissions.SETTINGS_VIEW,
    Permissions.WORKFLOW_VIEW, Permissions.WORKFLOW_CREATE, Permissions.WORKFLOW_UPDATE, Permissions.WORKFLOW_DELETE, Permissions.WORKFLOW_RUN,
  ],
  operator: [
    Permissions.WORKSPACE_VIEW,
    Permissions.MEMBER_VIEW,
    Permissions.PROJECT_VIEW,
    Permissions.SPIDER_VIEW,
    Permissions.DEPLOYMENT_VIEW,
    Permissions.RUN_VIEW, Permissions.RUN_CREATE, Permissions.RUN_STOP, Permissions.RUN_RETRY,
    Permissions.SCHEDULE_VIEW, Permissions.SCHEDULE_ENABLE, Permissions.SCHEDULE_DISABLE,
    Permissions.STORAGE_VIEW,
    Permissions.SETTINGS_VIEW,
    Permissions.WORKFLOW_VIEW, Permissions.WORKFLOW_RUN,
  ],
  viewer: [
    Permissions.WORKSPACE_VIEW,
    Permissions.MEMBER_VIEW,
    Permissions.PROJECT_VIEW,
    Permissions.SPIDER_VIEW,
    Permissions.DEPLOYMENT_VIEW,
    Permissions.RUN_VIEW,
    Permissions.SCHEDULE_VIEW,
    Permissions.STORAGE_VIEW,
    Permissions.SETTINGS_VIEW,
    Permissions.WORKFLOW_VIEW,
  ],
}

interface PermissionsContextValue {
  role: string
  permissions: Permission[]
  can: (permission: Permission) => boolean
}

const PermissionsContext = createContext<PermissionsContextValue>({
  role: "viewer",
  permissions: [],
  can: () => false,
})

interface SessionUserWithRole {
  role?: string
}

export function PermissionProvider({ children }: { children: React.ReactNode }) {
  const { data: session } = useSession()
  const role = (session?.user as SessionUserWithRole)?.role || "viewer"
  
  const permissions = useMemo(() => {
    return ROLE_PERMISSIONS[role] || ROLE_PERMISSIONS.viewer
  }, [role])
  
  const can = useMemo(() => {
    return (permission: Permission) => permissions.includes(permission)
  }, [permissions])
  
  return (
    <PermissionsContext.Provider value={{ role, permissions, can }}>
      {children}
    </PermissionsContext.Provider>
  )
}

export function usePermissions() {
  return useContext(PermissionsContext)
}

export function useCan(permission: Permission): boolean {
  const { can } = usePermissions()
  return can(permission)
}

// Component for conditional rendering
export function Can({
  permission,
  children,
  fallback,
}: {
  permission: Permission
  children: React.ReactNode
  fallback?: React.ReactNode
}) {
  const hasAccess = useCan(permission)
  if (hasAccess) return <>{children}</>
  if (fallback) return <>{fallback}</>
  return null
}
