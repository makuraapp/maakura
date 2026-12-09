"use server"

import { revalidatePath } from "next/cache"
import { SettingsService, GitHubAppConfig } from "@/lib/settings"
import { requireActionPermission } from "@/lib/action-auth"
import { Permissions } from "@/lib/rbac"
import {
  generateGitHubAppJwt,
  syncInstallationRepositories,
  syncAllGitHubInstallations,
  getConnectedRepositories,
  fetchAllAppInstallations,
} from "@/lib/github/app-auth"
import { discoverCrawlersInRepository } from "@/lib/github/crawler-discovery"
import { db } from "@/lib/prisma"

export async function getPlatformSettingsAction() {
  const { error } = await requireActionPermission(Permissions.SETTINGS_VIEW)
  if (error) return { success: false, error }

  return SettingsService.getPublicSummary()
}

export async function getGitHubAppsAction() {
  try {
    const { error } = await requireActionPermission(Permissions.SETTINGS_VIEW)
    if (error) return { success: false, error }

    const apps = await SettingsService.getGitHubAppSummaries()
    return { success: true, apps }
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to fetch GitHub apps", apps: [] }
  }
}

export async function saveGitHubAppAction(data: {
  id?: string
  name: string
  appId: string
  appSlug?: string
  privateKey?: string
  webhookSecret?: string
}) {
  try {
    const { error } = await requireActionPermission(Permissions.SETTINGS_MANAGE)
    if (error) return { success: false, error }

    if (!data.appId?.trim()) {
      return { success: false, error: "GitHub App ID is required" }
    }

    const appConfig: GitHubAppConfig = {
      id: data.id || crypto.randomUUID(),
      name: data.name?.trim() || `GitHub App #${data.appId.trim()}`,
      appId: data.appId.trim(),
      appSlug: data.appSlug?.trim() || undefined,
      privateKey: data.privateKey?.trim() || undefined,
      webhookSecret: data.webhookSecret?.trim() || undefined,
    }

    await SettingsService.saveGitHubApp(appConfig)

    // Auto-sync repositories for this app
    try {
      await syncAllGitHubInstallations(appConfig.id)
    } catch { }

    try {
      revalidatePath("/integrations/github")
      revalidatePath("/projects")
      revalidatePath("/settings")
    } catch { }

    const apps = await SettingsService.getGitHubAppSummaries()
    return { success: true, apps, message: `GitHub App "${appConfig.name}" saved.` }
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to save GitHub App" }
  }
}

export async function deleteGitHubAppAction(appId: string) {
  try {
    const { error } = await requireActionPermission(Permissions.SETTINGS_MANAGE)
    if (error) return { success: false, error }

    if (!appId) {
      return { success: false, error: "App ID is required" }
    }

    // Delete the app from settings
    await SettingsService.deleteGitHubApp(appId)

    try {
      revalidatePath("/integrations/github")
      revalidatePath("/projects")
      revalidatePath("/settings")
    } catch { }

    const apps = await SettingsService.getGitHubAppSummaries()
    return { success: true, apps, message: "GitHub App deleted successfully." }
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to delete GitHub App" }
  }
}

export async function saveGitHubSettingsAction(data: {
  appId: string
  appSlug?: string
  privateKey?: string
  webhookSecret?: string
}) {
  try {
    const { error } = await requireActionPermission(Permissions.SETTINGS_MANAGE)
    if (error) return { success: false, error }

    if (data.appId) await SettingsService.set("GITHUB_APP_ID", data.appId.trim())
    if (data.appSlug) await SettingsService.set("GITHUB_APP_SLUG", data.appSlug.trim())
    if (data.privateKey && data.privateKey.trim()) {
      await SettingsService.set("GITHUB_APP_PRIVATE_KEY", data.privateKey.trim(), true)
    }
    if (data.webhookSecret && data.webhookSecret.trim()) {
      await SettingsService.set("GITHUB_WEBHOOK_SECRET", data.webhookSecret.trim(), true)
    }

    // Also sync to multi-app structure
    await saveGitHubAppAction({
      name: data.appSlug || `GitHub App #${data.appId}`,
      appId: data.appId,
      appSlug: data.appSlug,
      privateKey: data.privateKey,
      webhookSecret: data.webhookSecret,
    })

    // Auto-sync repositories immediately upon saving GitHub settings
    try {
      await syncAllGitHubInstallations()
    } catch { }

    try {
      revalidatePath("/integrations/github")
      revalidatePath("/settings")
      revalidatePath("/projects")
    } catch { }

    return { success: true }
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to save GitHub settings" }
  }
}

export async function saveRegistrySettingsAction(data: {
  registry: string
  namespace: string
  username?: string
  password?: string
}) {
  try {
    const { error } = await requireActionPermission(Permissions.SETTINGS_MANAGE)
    if (error) return { success: false, error }

    if (data.registry) await SettingsService.set("CONTAINER_REGISTRY", data.registry.trim())
    if (data.namespace) await SettingsService.set("CONTAINER_IMAGE_NAMESPACE", data.namespace.trim())
    if (data.username) await SettingsService.set("CONTAINER_REGISTRY_USERNAME", data.username.trim())
    if (data.password && data.password.trim()) {
      await SettingsService.set("CONTAINER_REGISTRY_PASSWORD", data.password.trim(), true)
    }

    try {
      revalidatePath("/settings")
    } catch { }

    return { success: true }
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to save Registry settings" }
  }
}

export async function saveConcurrencySettingsAction(maxConcurrentRuns: number) {
  try {
    const { error } = await requireActionPermission(Permissions.SETTINGS_MANAGE)
    if (error) return { success: false, error }

    const parsed = Number(maxConcurrentRuns)
    if (!Number.isInteger(parsed) || parsed < 1) {
      return { success: false, error: "Max concurrent runs must be a whole number >= 1" }
    }

    await SettingsService.set("MAX_CONCURRENT_RUNS", String(parsed), false)

    try {
      revalidatePath("/settings")
    } catch { }

    return { success: true, maxConcurrentRuns: parsed }
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to save concurrency settings" }
  }
}

export async function getNotificationSettingsAction() {
  try {
    const { error } = await requireActionPermission(Permissions.SETTINGS_VIEW)
    if (error) return { success: false, error }

    const [smtp, telegram, publicUrl] = await Promise.all([
      SettingsService.getSmtpConfig(),
      SettingsService.getTelegramConfig(),
      SettingsService.getPlatformPublicUrl(),
    ])
    const cleanChatId = telegram ? (telegram.chatId || (Array.isArray(telegram.chatIds) && telegram.chatIds[0]) || "") : ""
    return {
      success: true,
      publicUrl: publicUrl || "",
      smtp: smtp
        ? { ...smtp, password: smtp.password ? "••••••••" : "" }
        : null,
      telegram: telegram
        ? {
          enabled: Boolean(telegram.enabled),
          botToken: telegram.botToken ? "••••••••" : "",
          chatId: cleanChatId,
          chatIds: cleanChatId ? [cleanChatId] : [],
          messageThreadId: telegram.messageThreadId || "",
        }
        : null,
    }
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to load notification settings", smtp: null, telegram: null, publicUrl: "" }
  }
}

export async function saveGitHubPersonalAccessTokenAction(pat: string) {
  try {
    const { error } = await requireActionPermission(Permissions.SETTINGS_MANAGE)
    if (error) return { success: false, error }

    if (!pat?.trim()) {
      return { success: false, error: "Personal Access Token is required" }
    }

    await SettingsService.set("GITHUB_PAT", pat.trim(), true)

    try {
      revalidatePath("/integrations/github")
      revalidatePath("/settings")
      revalidatePath("/projects")
    } catch { }

    return { success: true, message: "GitHub Personal Access Token saved." }
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to save GitHub Personal Access Token" }
  }
}

export async function deleteGitHubPersonalAccessTokenAction() {
  try {
    const { error } = await requireActionPermission(Permissions.SETTINGS_MANAGE)
    if (error) return { success: false, error }

    await SettingsService.delete("GITHUB_PAT")

    try {
      revalidatePath("/integrations/github")
      revalidatePath("/settings")
      revalidatePath("/projects")
    } catch { }

    return { success: true, message: "GitHub Personal Access Token removed." }
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to remove GitHub Personal Access Token" }
  }
}

export async function getPlatformTelegramChatIdsAction() {
  try {
    const { error } = await requireActionPermission(Permissions.SETTINGS_VIEW)
    if (error) return { success: false, error }

    const config = await SettingsService.getTelegramConfig()
    const cleanChatId = config?.chatId || (Array.isArray(config?.chatIds) && config?.chatIds[0]) || ""
    const chatIds = cleanChatId ? [cleanChatId] : []
    return { success: true, chatIds, chatId: cleanChatId }
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to load platform Telegram chat ID", chatIds: [], chatId: "" }
  }
}

export async function getPlatformNotificationStatusAction() {
  try {
    const { error } = await requireActionPermission(Permissions.SETTINGS_VIEW)
    if (error) return { success: false, error }

    const [smtp, telegram] = await Promise.all([
      SettingsService.getSmtpConfig(),
      SettingsService.getTelegramConfig(),
    ])

    const telegramChatId = telegram?.chatId || (Array.isArray(telegram?.chatIds) && telegram?.chatIds[0]) || ""
    const telegramConfigured = Boolean(telegram?.botToken && telegramChatId)
    const smtpConfigured = Boolean(smtp?.host && smtp?.fromAddress)

    return {
      success: true,
      telegramConfigured,
      telegramChatId,
      smtpConfigured,
      smtpFromAddress: smtp?.fromAddress || "",
      smtpDefaultRecipient: smtp?.defaultRecipient || "",
    }
  } catch (err: any) {
    return {
      success: false,
      telegramConfigured: false,
      telegramChatId: "",
      smtpConfigured: false,
      smtpFromAddress: "",
      smtpDefaultRecipient: "",
    }
  }
}

export async function saveNotificationSettingsAction(data: {
  smtp?: {
    enabled: boolean
    host: string
    port: number
    username: string
    password?: string
    fromAddress: string
    defaultRecipient?: string
    useTls: boolean
  }
  telegram?: {
    enabled: boolean
    botToken: string
    chatId?: string
    chatIds?: string[]
    messageThreadId?: string
  }
  publicUrl?: string
}) {
  try {
    const { error } = await requireActionPermission(Permissions.SETTINGS_MANAGE)
    if (error) return { success: false, error }

    if (data.publicUrl !== undefined) {
      await SettingsService.setPlatformPublicUrl(data.publicUrl)
    }

    if (data.smtp) {
      const existing = await SettingsService.getSmtpConfig()
      const config = {
        enabled: Boolean(data.smtp.enabled),
        host: data.smtp.host?.trim() || "",
        port: Number(data.smtp.port) || 587,
        username: data.smtp.username?.trim() || "",
        // Keep existing password if the field is left masked/blank
        password:
          data.smtp.password && data.smtp.password.trim() && data.smtp.password !== "••••••••"
            ? data.smtp.password.trim()
            : (existing?.password || ""),
        fromAddress: data.smtp.fromAddress?.trim() || "",
        defaultRecipient: data.smtp.defaultRecipient?.trim() || "",
        useTls: Boolean(data.smtp.useTls),
      }
      await SettingsService.setSmtpConfig(config)
    }

    if (data.telegram) {
      const existing = await SettingsService.getTelegramConfig()
      const cleanChatId = (
        data.telegram.chatId ||
        (Array.isArray(data.telegram.chatIds) && data.telegram.chatIds[0]) ||
        existing?.chatId ||
        (Array.isArray(existing?.chatIds) && existing?.chatIds[0]) ||
        ""
      ).toString().trim()

      const chatIdsList = Array.isArray(data.telegram.chatIds) && data.telegram.chatIds.length > 0
        ? data.telegram.chatIds.map((c: string) => c.trim()).filter(Boolean)
        : cleanChatId
          ? [cleanChatId]
          : (existing?.chatIds || [])

      const config = {
        enabled: Boolean(data.telegram.enabled),
        botToken:
          data.telegram.botToken && data.telegram.botToken.trim() && data.telegram.botToken !== "••••••••"
            ? data.telegram.botToken.trim()
            : (existing?.botToken || ""),
        chatId: cleanChatId,
        chatIds: chatIdsList,
        messageThreadId: data.telegram.messageThreadId?.trim() || existing?.messageThreadId || undefined,
      }
      await SettingsService.setTelegramConfig(config)
    }

    try {
      revalidatePath("/settings")
      revalidatePath("/integrations/telegram")
      revalidatePath("/integrations/email")
    } catch { }

    return { success: true }
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to save notification settings" }
  }
}

export async function testSmtpSettingsAction(data: {
  smtp: {
    enabled: boolean
    host: string
    port: number
    username: string
    password?: string
    fromAddress: string
    defaultRecipient?: string
    useTls: boolean
  }
  testEmail?: string
}) {
  try {
    const { error } = await requireActionPermission(Permissions.SETTINGS_VIEW)
    if (error) return { success: false, error }

    const { testSmtpConnection } = await import("@/lib/notifications/senders")
    const existing = await SettingsService.getSmtpConfig()
    const password =
      data.smtp.password && data.smtp.password.trim() && data.smtp.password !== "••••••••"
        ? data.smtp.password.trim()
        : (existing?.password || "")

    const config = {
      ...data.smtp,
      password,
    }

    const recipient = data.testEmail || data.smtp.defaultRecipient
    return await testSmtpConnection(config, recipient)
  } catch (err: any) {
    return { success: false, message: err.message || "Failed to test SMTP connection" }
  }
}

export async function testTelegramSettingsAction(data: {
  telegram: {
    enabled: boolean
    botToken: string
    chatId?: string
    chatIds?: string[]
    messageThreadId?: string
  }
  testChatId?: string
}) {
  try {
    const { error } = await requireActionPermission(Permissions.SETTINGS_VIEW)
    if (error) return { success: false, error }

    const { testTelegramConnection } = await import("@/lib/notifications/senders")
    const existing = await SettingsService.getTelegramConfig()
    const botToken =
      data.telegram.botToken && data.telegram.botToken.trim() && data.telegram.botToken !== "••••••••"
        ? data.telegram.botToken.trim()
        : (existing?.botToken || "")

    const chatId = (
      data.testChatId ||
      data.telegram.chatId ||
      (Array.isArray(data.telegram.chatIds) && data.telegram.chatIds[0]) ||
      existing?.chatId ||
      (Array.isArray(existing?.chatIds) && existing?.chatIds[0]) ||
      ""
    ).toString().trim()

    const config = {
      enabled: Boolean(data.telegram.enabled),
      botToken,
      chatId,
      chatIds: chatId ? [chatId] : [],
      messageThreadId: data.telegram.messageThreadId?.trim() || existing?.messageThreadId || undefined,
    }

    return await testTelegramConnection(config, chatId)
  } catch (err: any) {
    return { success: false, message: err.message || "Failed to test Telegram connection" }
  }
}

export async function testGitHubAppConnectionAction(appId?: string) {
  try {
    const { error } = await requireActionPermission(Permissions.SETTINGS_MANAGE)
    if (error) return { success: false, error }

    let targetApp: GitHubAppConfig | undefined
    if (appId) {
      const apps = await SettingsService.getGitHubApps()
      targetApp = apps.find((a) => a.id === appId || a.appId === appId)
    }

    const jwt = await generateGitHubAppJwt(targetApp)
    const res = await fetch("https://api.github.com/app", {
      headers: {
        Authorization: `Bearer ${jwt}`,
        Accept: "application/vnd.github+json",
        "User-Agent": "Scrapy-Platform-App",
      },
    })

    if (!res.ok) {
      const err = await res.text()
      return { success: false, error: `GitHub App authentication failed: ${err}` }
    }

    const appData = await res.json()

    // Sync all installations (handles pagination and the object-wrapped response)
    const installations = await fetchAllAppInstallations(jwt)

    let syncedReposCount = 0
    for (const inst of installations) {
      try {
        const repos = await syncInstallationRepositories(inst.id, targetApp)
        syncedReposCount += repos.length
      } catch (instErr) {
        console.error(`Error syncing repositories for installation ${inst.id}:`, instErr)
      }
    }

    return {
      success: true,
      appName: appData.name,
      appSlug: appData.slug,
      syncedRepositoriesCount: syncedReposCount,
    }
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to connect to GitHub" }
  }
}

export async function getConnectedRepositoriesAction() {
  try {
    const { error } = await requireActionPermission(Permissions.SETTINGS_VIEW)
    if (error) return { success: false, error }

    const repos = await getConnectedRepositories()
    return { success: true, repositories: repos }
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to get repositories", repositories: [] }
  }
}

export async function discoverCrawlersAction(repositoryId: string, branch = "main") {
  try {
    const { error } = await requireActionPermission(Permissions.SETTINGS_VIEW)
    if (error) return { success: false, error }

    const crawlers = await discoverCrawlersInRepository(repositoryId, branch)
    return { success: true, crawlers }
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to discover crawlers", crawlers: [] }
  }
}

// ---- Notification Templates ----

import type { NotificationTemplates, NotificationEvent } from "@/lib/notifications/types"
import {
  renderTemplate,
  validateTemplate,
  buildTemplateContext,
  buildSampleContext,
} from "@/lib/notifications/templates"

export async function getNotificationTemplatesAction(channel: "email" | "telegram") {
  try {
    const { error } = await requireActionPermission(Permissions.SETTINGS_VIEW)
    if (error) return { success: false, error }

    const templates =
      channel === "email"
        ? await SettingsService.getEmailTemplates()
        : await SettingsService.getTelegramTemplates()
    return { success: true, templates }
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to load templates", templates: {} }
  }
}

export async function saveNotificationTemplatesAction(
  channel: "email" | "telegram",
  templates: NotificationTemplates
) {
  try {
    const { error } = await requireActionPermission(Permissions.SETTINGS_MANAGE)
    if (error) return { success: false, error }

    // Validate all non-empty templates before saving
    for (const [event, template] of Object.entries(templates)) {
      if (template && template.trim()) {
        const result = validateTemplate(template)
        if (!result.valid) {
          return {
            success: false,
            error: `Invalid template for "${event}":\n${result.errors.join("\n")}`,
          }
        }
      }
    }

    if (channel === "email") {
      await SettingsService.setEmailTemplates(templates)
    } else {
      await SettingsService.setTelegramTemplates(templates)
    }

    try { revalidatePath("/integrations") } catch {}
    return { success: true }
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to save templates" }
  }
}

export async function validateNotificationTemplateAction(template: string) {
  const { error } = await requireActionPermission(Permissions.SETTINGS_VIEW)
  if (error) return { valid: false, errors: [error] }

  return validateTemplate(template)
}

export async function previewNotificationTemplateAction(
  channel: "email" | "telegram",
  event: NotificationEvent,
  template: string
) {
  try {
    const { error } = await requireActionPermission(Permissions.SETTINGS_VIEW)
    if (error) return { success: false, error }

    if (!template.trim()) {
      return { success: true, rendered: "", isDefault: true }
    }

    const ctx = buildSampleContext()
    const contextMap = buildTemplateContext(ctx)
    const rendered = renderTemplate(template, contextMap)
    return { success: true, rendered, isDefault: false }
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to render preview" }
  }
}

// ---- Data Retention Settings ----

export async function getRetentionSettingsAction() {
  try {
    const { error } = await requireActionPermission(Permissions.SETTINGS_VIEW)
    if (error) return { success: false, error }

    const [logRetention, itemRetention] = await Promise.all([
      SettingsService.getLogRetentionDays(),
      SettingsService.getItemRetentionDays(),
    ])
    return { success: true, logRetention, itemRetention }
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to load retention settings" }
  }
}

export async function saveRetentionSettingsAction(data: {
  logRetention: string
  itemRetention: string
}) {
  try {
    const { error } = await requireActionPermission(Permissions.SETTINGS_MANAGE)
    if (error) return { success: false, error }

    await SettingsService.setLogRetentionDays(data.logRetention)
    await SettingsService.setItemRetentionDays(data.itemRetention)
    try { revalidatePath("/settings") } catch {}
    return { success: true }
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to save retention settings" }
  }
}

export async function runRetentionCleanupAction() {
  try {
    const { error } = await requireActionPermission(Permissions.SETTINGS_MANAGE)
    if (error) return { success: false, error }

    const { runCleanup } = await import("@/lib/cleanup")
    const result = await runCleanup()
    return { success: true, ...result }
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to run cleanup" }
  }
}

export async function pruneDockerImagesAction() {
  try {
    const { error } = await requireActionPermission(Permissions.SETTINGS_MANAGE)
    if (error) return { success: false, error }

    const { DockerImageService } = await import("@/lib/services/docker-image-service")
    const res = await DockerImageService.pruneDanglingImages()
    return { success: true, output: res.output || "Pruned unused images" }
  } catch (err: any) {
    return { success: false, error: err.message || "Failed to prune Docker images" }
  }
}
