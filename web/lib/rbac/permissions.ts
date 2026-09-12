/**
 * Permission constants and role-to-permission mappings.
 * This file has NO server-side dependencies (no db, no auth) and is safe for client imports.
 */

export const Permissions = {
  // Workspace
  WORKSPACE_VIEW: "workspace.view",
  WORKSPACE_UPDATE: "workspace.update",
  WORKSPACE_DELETE: "workspace.delete",
  WORKSPACE_TRANSFER_OWNERSHIP: "workspace.transfer_ownership",

  // Members
  MEMBER_VIEW: "member.view",
  MEMBER_INVITE: "member.invite",
  MEMBER_UPDATE_ROLE: "member.update_role",
  MEMBER_REMOVE: "member.remove",

  // Projects
  PROJECT_VIEW: "project.view",
  PROJECT_CREATE: "project.create",
  PROJECT_UPDATE: "project.update",
  PROJECT_DELETE: "project.delete",
  PROJECT_MANAGE_ACCESS: "project.manage_access",

  // Spiders
  SPIDER_VIEW: "spider.view",
  SPIDER_CREATE: "spider.create",
  SPIDER_UPDATE: "spider.update",
  SPIDER_DELETE: "spider.delete",

  // Deployments
  DEPLOYMENT_VIEW: "deployment.view",
  DEPLOYMENT_CREATE: "deployment.create",
  DEPLOYMENT_ROLLBACK: "deployment.rollback",
  DEPLOYMENT_DELETE: "deployment.delete",

  // Runs
  RUN_VIEW: "run.view",
  RUN_CREATE: "run.create",
  RUN_STOP: "run.stop",
  RUN_RETRY: "run.retry",

  // Schedules
  SCHEDULE_VIEW: "schedule.view",
  SCHEDULE_CREATE: "schedule.create",
  SCHEDULE_UPDATE: "schedule.update",
  SCHEDULE_DELETE: "schedule.delete",
  SCHEDULE_ENABLE: "schedule.enable",
  SCHEDULE_DISABLE: "schedule.disable",

  // Storage
  STORAGE_VIEW: "storage.view",
  STORAGE_CREATE: "storage.create",
  STORAGE_UPDATE: "storage.update",
  STORAGE_DELETE: "storage.delete",

  // Integrations
  INTEGRATION_VIEW: "integration.view",
  INTEGRATION_CONNECT: "integration.connect",
  INTEGRATION_DISCONNECT: "integration.disconnect",
  INTEGRATION_MANAGE: "integration.manage",

  // Settings
  SETTINGS_VIEW: "settings.view",
  SETTINGS_MANAGE: "settings.manage",

  // Credentials
  CREDENTIAL_VIEW: "credential.view",
  CREDENTIAL_MANAGE: "credential.manage",

  // QA
  QA_VIEW: "qa.view",
  QA_CREATE: "qa.create",
  QA_UPDATE: "qa.update",
  QA_DELETE: "qa.delete",
  QA_ENABLE: "qa.enable",
  QA_DISABLE: "qa.disable",
  QA_RUN: "qa.run",

  // Exports
  EXPORT_VIEW: "export.view",
  EXPORT_CREATE: "export.create",
  EXPORT_DOWNLOAD: "export.download",
  EXPORT_DELETE: "export.delete",
  EXPORT_SHARE: "export.share",

  // Workflows
  WORKFLOW_VIEW: "workflow.view",
  WORKFLOW_CREATE: "workflow.create",
  WORKFLOW_UPDATE: "workflow.update",
  WORKFLOW_DELETE: "workflow.delete",
  WORKFLOW_RUN: "workflow.run",
  WORKFLOW_SCHEDULE: "workflow.schedule",
} as const

export type Permission = (typeof Permissions)[keyof typeof Permissions]

export const RolePermissions: Record<string, Permission[]> = {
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
    Permissions.QA_VIEW, Permissions.QA_CREATE, Permissions.QA_UPDATE, Permissions.QA_DELETE, Permissions.QA_ENABLE, Permissions.QA_DISABLE, Permissions.QA_RUN,
    Permissions.EXPORT_VIEW, Permissions.EXPORT_CREATE, Permissions.EXPORT_DOWNLOAD, Permissions.EXPORT_DELETE, Permissions.EXPORT_SHARE,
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
    Permissions.QA_VIEW, Permissions.QA_CREATE, Permissions.QA_UPDATE, Permissions.QA_DELETE, Permissions.QA_ENABLE, Permissions.QA_DISABLE, Permissions.QA_RUN,
    Permissions.EXPORT_VIEW, Permissions.EXPORT_CREATE, Permissions.EXPORT_DOWNLOAD, Permissions.EXPORT_SHARE,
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
    Permissions.QA_VIEW, Permissions.QA_RUN,
    Permissions.EXPORT_VIEW, Permissions.EXPORT_CREATE, Permissions.EXPORT_DOWNLOAD,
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
    Permissions.QA_VIEW,
    Permissions.EXPORT_VIEW, Permissions.EXPORT_DOWNLOAD,
    Permissions.WORKFLOW_VIEW,
  ],

  // Project-level roles
  project_developer: [
    Permissions.PROJECT_VIEW, Permissions.PROJECT_UPDATE,
    Permissions.SPIDER_VIEW, Permissions.SPIDER_CREATE, Permissions.SPIDER_UPDATE, Permissions.SPIDER_DELETE,
    Permissions.DEPLOYMENT_VIEW, Permissions.DEPLOYMENT_CREATE, Permissions.DEPLOYMENT_ROLLBACK,
    Permissions.RUN_VIEW, Permissions.RUN_CREATE, Permissions.RUN_STOP, Permissions.RUN_RETRY,
    Permissions.SCHEDULE_VIEW, Permissions.SCHEDULE_CREATE, Permissions.SCHEDULE_UPDATE, Permissions.SCHEDULE_DELETE, Permissions.SCHEDULE_ENABLE, Permissions.SCHEDULE_DISABLE,
    Permissions.STORAGE_VIEW,
    Permissions.QA_VIEW, Permissions.QA_CREATE, Permissions.QA_UPDATE, Permissions.QA_DELETE, Permissions.QA_ENABLE, Permissions.QA_DISABLE, Permissions.QA_RUN,
    Permissions.EXPORT_VIEW, Permissions.EXPORT_CREATE, Permissions.EXPORT_DOWNLOAD, Permissions.EXPORT_SHARE,
    Permissions.WORKFLOW_VIEW, Permissions.WORKFLOW_CREATE, Permissions.WORKFLOW_UPDATE, Permissions.WORKFLOW_DELETE, Permissions.WORKFLOW_RUN,
  ],

  project_operator: [
    Permissions.PROJECT_VIEW,
    Permissions.SPIDER_VIEW,
    Permissions.DEPLOYMENT_VIEW,
    Permissions.RUN_VIEW, Permissions.RUN_CREATE, Permissions.RUN_STOP, Permissions.RUN_RETRY,
    Permissions.SCHEDULE_VIEW, Permissions.SCHEDULE_ENABLE, Permissions.SCHEDULE_DISABLE,
    Permissions.STORAGE_VIEW,
    Permissions.QA_VIEW, Permissions.QA_RUN,
    Permissions.EXPORT_VIEW, Permissions.EXPORT_CREATE, Permissions.EXPORT_DOWNLOAD,
    Permissions.WORKFLOW_VIEW, Permissions.WORKFLOW_RUN,
  ],

  project_viewer: [
    Permissions.PROJECT_VIEW,
    Permissions.SPIDER_VIEW,
    Permissions.DEPLOYMENT_VIEW,
    Permissions.RUN_VIEW,
    Permissions.SCHEDULE_VIEW,
    Permissions.STORAGE_VIEW,
    Permissions.QA_VIEW,
    Permissions.EXPORT_VIEW, Permissions.EXPORT_DOWNLOAD,
    Permissions.WORKFLOW_VIEW,
  ],
}

export function getWorkspacePermissions(role: string): Permission[] {
  return RolePermissions[role] || RolePermissions.viewer
}

export function getEffectivePermissions(workspaceRole: string, projectRole: string | null): Permission[] {
  const wsPerms = getWorkspacePermissions(workspaceRole)
  if (!projectRole) return wsPerms
  const projPerms = RolePermissions[projectRole] || []
  return [...new Set([...wsPerms, ...projPerms])]
}

export function hasPermission(permissions: Permission[], permission: Permission): boolean {
  return permissions.includes(permission)
}
