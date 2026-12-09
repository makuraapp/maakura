import { db } from "./prisma"
import type { SmtpConfig, TelegramConfig, NotificationTemplates } from "./notifications/types"

export interface PlatformConfig {
  githubAppId: string | null
  githubAppSlug: string | null
  githubAppPrivateKey: string | null
  githubWebhookSecret: string | null
  containerRegistry: string | null
  containerRegistryUsername: string | null
  containerRegistryPassword: string | null
  containerImageNamespace: string | null
  zyteApiKey: string | null
  zyteEmail: string | null
  zytePassword: string | null
  zyteSessionJwt: string | null
  zyteRefreshJwt: string | null
  zyteOrganizationId: string | null
}

export interface ZyteAccountConfig {
  id: string
  name: string
  email?: string
  password?: string
  apiKey?: string
  organizationId?: string
  sessionJwt?: string
  refreshJwt?: string
  createdAt?: string
  updatedAt?: string
}

export interface ZyteAccountSummary {
  id: string
  name: string
  email: string | null
  hasPassword: boolean
  apiKeyMasked: string | null
  organizationId: string | null
  configured: boolean
  createdAt: string
  updatedAt: string
}

export interface GitHubAppConfig {
  id: string
  name: string
  appId: string
  appSlug?: string
  privateKey?: string
  webhookSecret?: string
  createdAt?: string
  updatedAt?: string
}

export interface GitHubAppSummary {
  id: string
  name: string
  appId: string
  appSlug: string | null
  hasPrivateKey: boolean
  hasWebhookSecret: boolean
  configured: boolean
  createdAt: string
  updatedAt: string
}

export class SettingsService {
  /**
   * Get a single setting with DB priority, falling back to process.env
   */
  static async get(key: string, envFallbackKey?: string): Promise<string | null> {
    try {
      const rows = await db.sql<{ value: string }>`
        SELECT value FROM system_settings WHERE key = ${key} LIMIT 1
      `
      if (rows.length > 0 && rows[0].value) {
        return rows[0].value
      }
    } catch (err) {
      console.error(`Error reading setting "${key}":`, err)
    }

    const envKey = envFallbackKey || key
    return process.env[envKey] || null
  }

  /**
   * Set a setting in system_settings table
   */
  static async set(key: string, value: string, isSecret = false): Promise<void> {
    await db.sql`
      INSERT INTO system_settings (key, value, is_secret, updated_at)
      VALUES (${key}, ${value}, ${isSecret}, NOW())
      ON CONFLICT (key) DO UPDATE
      SET value = EXCLUDED.value, is_secret = EXCLUDED.is_secret, updated_at = NOW()
    `
  }

  /**
   * Delete a setting
   */
  static async delete(key: string): Promise<void> {
    await db.sql`DELETE FROM system_settings WHERE key = ${key}`
  }

  /**
   * Get Zyte API key specifically
   */
  static async getZyteApiKey(): Promise<string | null> {
    return this.get("ZYTE_API_KEY", "ZYTE_SCRAPY_CLOUD_API_KEY")
  }

  /**
   * Get all multi-account Zyte configurations
   */
  static async getZyteAccounts(): Promise<ZyteAccountConfig[]> {
    const raw = await this.get("ZYTE_ACCOUNTS")
    let accounts: ZyteAccountConfig[] = []

    if (raw) {
      try {
        const parsed = JSON.parse(raw)
        if (Array.isArray(parsed)) {
          // Filter out any stale dummy default accounts
          accounts = parsed.filter(a => a && a.id)
        }
      } catch (err) {
        console.error("Error parsing ZYTE_ACCOUNTS setting:", err)
      }
    }

    return accounts
  }

  /**
   * Get safe summaries of Zyte accounts for UI
   */
  static async getZyteAccountSummaries(): Promise<ZyteAccountSummary[]> {
    const accounts = await this.getZyteAccounts()
    return accounts.map((acc) => {
      const isConfigured = Boolean(
        acc.apiKey || (acc.email && (acc.sessionJwt || acc.password))
      )
      return {
        id: acc.id,
        name: acc.name || (acc.email ? `Zyte Account (${acc.email})` : "Zyte Account"),
        email: acc.email || null,
        hasPassword: Boolean(acc.password),
        apiKeyMasked: acc.apiKey
          ? `${acc.apiKey.slice(0, 4)}••••••••${acc.apiKey.slice(-4)}`
          : null,
        organizationId: acc.organizationId || null,
        configured: isConfigured,
        createdAt: acc.createdAt || new Date().toISOString(),
        updatedAt: acc.updatedAt || new Date().toISOString(),
      }
    })
  }

  /**
   * Save or update a Zyte account
   */
  static async saveZyteAccount(account: ZyteAccountConfig): Promise<ZyteAccountConfig> {
    const accounts = await this.getZyteAccounts()
    const now = new Date().toISOString()
    const existingIndex = accounts.findIndex((a) => a.id === account.id)

    let savedAccount: ZyteAccountConfig
    if (existingIndex >= 0) {
      // Preserve existing credentials if empty in update
      const existing = accounts[existingIndex]
      savedAccount = {
        ...existing,
        ...account,
        password: account.password || existing.password,
        apiKey: account.apiKey || existing.apiKey,
        sessionJwt: account.sessionJwt || existing.sessionJwt,
        refreshJwt: account.refreshJwt || existing.refreshJwt,
        updatedAt: now,
      }
      accounts[existingIndex] = savedAccount
    } else {
      savedAccount = {
        ...account,
        id: account.id || crypto.randomUUID(),
        createdAt: now,
        updatedAt: now,
      }
      accounts.push(savedAccount)
    }

    await this.set("ZYTE_ACCOUNTS", JSON.stringify(accounts), true)

    // Sync primary account to legacy single settings
    const primary = accounts[0]
    if (primary) {
      if (primary.email) await this.set("ZYTE_EMAIL", primary.email, false)
      if (primary.password) await this.set("ZYTE_PASSWORD", primary.password, true)
      if (primary.apiKey) await this.set("ZYTE_API_KEY", primary.apiKey, true)
      if (primary.sessionJwt) await this.set("ZYTE_SESSION_JWT", primary.sessionJwt, true)
      if (primary.refreshJwt) await this.set("ZYTE_REFRESH_JWT", primary.refreshJwt, true)
      if (primary.organizationId) await this.set("ZYTE_ORGANIZATION_ID", primary.organizationId, false)
    }

    return savedAccount
  }

  /**
   * Delete a Zyte account by ID
   */
  static async deleteZyteAccount(accountId: string): Promise<void> {
    const accounts = await this.getZyteAccounts()
    const filtered = accounts.filter((a) => a.id !== accountId)
    await this.set("ZYTE_ACCOUNTS", JSON.stringify(filtered), true)

    // Sync new primary (or clear)
    if (filtered.length > 0) {
      const primary = filtered[0]
      if (primary.email) await this.set("ZYTE_EMAIL", primary.email, false)
      if (primary.password) await this.set("ZYTE_PASSWORD", primary.password, true)
      if (primary.apiKey) await this.set("ZYTE_API_KEY", primary.apiKey, true)
      if (primary.sessionJwt) await this.set("ZYTE_SESSION_JWT", primary.sessionJwt, true)
      if (primary.refreshJwt) await this.set("ZYTE_REFRESH_JWT", primary.refreshJwt, true)
      if (primary.organizationId) await this.set("ZYTE_ORGANIZATION_ID", primary.organizationId, false)
    } else {
      await this.delete("ZYTE_EMAIL")
      await this.delete("ZYTE_PASSWORD")
      await this.delete("ZYTE_API_KEY")
      await this.delete("ZYTE_SESSION_JWT")
      await this.delete("ZYTE_REFRESH_JWT")
      await this.delete("ZYTE_ORGANIZATION_ID")
    }
  }

  /**
   * Get all multi-app GitHub configurations
   */
  static async getGitHubApps(): Promise<GitHubAppConfig[]> {
    const raw = await this.get("GITHUB_APPS")
    let apps: GitHubAppConfig[] = []

    if (raw) {
      try {
        const parsed = JSON.parse(raw)
        if (Array.isArray(parsed)) {
          apps = parsed
        }
      } catch (err) {
        console.error("Error parsing GITHUB_APPS setting:", err)
      }
    }

    // Auto-migrate legacy single setting if apps array is empty
    if (apps.length === 0) {
      const appId = await this.get("GITHUB_APP_ID")
      const appSlug = await this.get("GITHUB_APP_SLUG")
      const privateKey = await this.get("GITHUB_APP_PRIVATE_KEY")
      const webhookSecret = await this.get("GITHUB_WEBHOOK_SECRET")

      if (appId) {
        const legacyApp: GitHubAppConfig = {
          id: "default-github-app",
          name: appSlug ? `GitHub App (${appSlug})` : `GitHub App #${appId}`,
          appId,
          appSlug: appSlug || undefined,
          privateKey: privateKey || undefined,
          webhookSecret: webhookSecret || undefined,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        }
        apps = [legacyApp]
        await this.set("GITHUB_APPS", JSON.stringify(apps), true)
      }
    }

    return apps
  }

  /**
   * Get safe summaries of GitHub Apps for UI
   */
  static async getGitHubAppSummaries(): Promise<GitHubAppSummary[]> {
    const apps = await this.getGitHubApps()
    return apps.map((app) => ({
      id: app.id,
      name: app.name || (app.appSlug ? `GitHub App (${app.appSlug})` : `GitHub App #${app.appId}`),
      appId: app.appId,
      appSlug: app.appSlug || null,
      hasPrivateKey: Boolean(app.privateKey),
      hasWebhookSecret: Boolean(app.webhookSecret),
      configured: Boolean(app.appId && app.privateKey),
      createdAt: app.createdAt || new Date().toISOString(),
      updatedAt: app.updatedAt || new Date().toISOString(),
    }))
  }

  /**
   * Save or update a GitHub App
   */
  static async saveGitHubApp(app: GitHubAppConfig): Promise<GitHubAppConfig> {
    const apps = await this.getGitHubApps()
    const now = new Date().toISOString()
    const existingIndex = apps.findIndex((a) => a.id === app.id)

    let savedApp: GitHubAppConfig
    if (existingIndex >= 0) {
      const existing = apps[existingIndex]
      savedApp = {
        ...existing,
        ...app,
        privateKey: app.privateKey || existing.privateKey,
        webhookSecret: app.webhookSecret !== undefined ? app.webhookSecret : existing.webhookSecret,
        updatedAt: now,
      }
      apps[existingIndex] = savedApp
    } else {
      savedApp = {
        ...app,
        id: app.id || crypto.randomUUID(),
        createdAt: now,
        updatedAt: now,
      }
      apps.push(savedApp)
    }

    await this.set("GITHUB_APPS", JSON.stringify(apps), true)

    // Sync primary app to legacy single settings
    const primary = apps[0]
    if (primary) {
      if (primary.appId) await this.set("GITHUB_APP_ID", primary.appId, false)
      if (primary.appSlug) await this.set("GITHUB_APP_SLUG", primary.appSlug, false)
      if (primary.privateKey) await this.set("GITHUB_APP_PRIVATE_KEY", primary.privateKey, true)
      if (primary.webhookSecret) await this.set("GITHUB_WEBHOOK_SECRET", primary.webhookSecret, true)
    }

    return savedApp
  }

  /**
   * Delete a GitHub App by ID
   */
  static async deleteGitHubApp(appId: string): Promise<void> {
    const apps = await this.getGitHubApps()
    const filtered = apps.filter((a) => a.id !== appId)
    await this.set("GITHUB_APPS", JSON.stringify(filtered), true)

    if (filtered.length > 0) {
      const primary = filtered[0]
      if (primary.appId) await this.set("GITHUB_APP_ID", primary.appId, false)
      if (primary.appSlug) await this.set("GITHUB_APP_SLUG", primary.appSlug, false)
      if (primary.privateKey) await this.set("GITHUB_APP_PRIVATE_KEY", primary.privateKey, true)
      if (primary.webhookSecret) await this.set("GITHUB_WEBHOOK_SECRET", primary.webhookSecret, true)
    } else {
      await this.delete("GITHUB_APP_ID")
      await this.delete("GITHUB_APP_SLUG")
      await this.delete("GITHUB_APP_PRIVATE_KEY")
      await this.delete("GITHUB_WEBHOOK_SECRET")
    }
  }

  /**
   * Get all configuration in one call
   */
  static async getAll(): Promise<PlatformConfig> {
    const [
      githubAppId,
      githubAppSlug,
      githubAppPrivateKey,
      githubWebhookSecret,
      containerRegistry,
      containerRegistryUsername,
      containerRegistryPassword,
      containerImageNamespace,
      zyteApiKey,
      zyteEmail,
      zytePassword,
      zyteSessionJwt,
      zyteRefreshJwt,
      zyteOrganizationId,
    ] = await Promise.all([
      this.get("GITHUB_APP_ID"),
      this.get("GITHUB_APP_SLUG"),
      this.get("GITHUB_APP_PRIVATE_KEY"),
      this.get("GITHUB_WEBHOOK_SECRET"),
      this.get("CONTAINER_REGISTRY"),
      this.get("CONTAINER_REGISTRY_USERNAME"),
      this.get("CONTAINER_REGISTRY_PASSWORD"),
      this.get("CONTAINER_IMAGE_NAMESPACE"),
      this.get("ZYTE_API_KEY", "ZYTE_SCRAPY_CLOUD_API_KEY"),
      this.get("ZYTE_EMAIL"),
      this.get("ZYTE_PASSWORD"),
      this.get("ZYTE_SESSION_JWT"),
      this.get("ZYTE_REFRESH_JWT"),
      this.get("ZYTE_ORGANIZATION_ID"),
    ])

    return {
      githubAppId,
      githubAppSlug,
      githubAppPrivateKey,
      githubWebhookSecret,
      containerRegistry,
      containerRegistryUsername,
      containerRegistryPassword,
      containerImageNamespace,
      zyteApiKey,
      zyteEmail,
      zytePassword,
      zyteSessionJwt,
      zyteRefreshJwt,
      zyteOrganizationId,
    }
  }

  /**
   * Read a JSON-encoded setting, returning null on missing/invalid
   */
  private static async getJson<T>(key: string): Promise<T | null> {
    const raw = await this.get(key)
    if (!raw) return null
    try {
      return JSON.parse(raw) as T
    } catch {
      return null
    }
  }

  // ---- Notification: SMTP ----
  static async getSmtpConfig() {
    return this.getJson<SmtpConfig>("SMTP_CONFIG")
  }

  static async setSmtpConfig(config: SmtpConfig): Promise<void> {
    await this.set("SMTP_CONFIG", JSON.stringify(config), true)
  }

  // ---- Notification: Telegram ----
  static async getTelegramConfig(): Promise<TelegramConfig | null> {
    const raw = await this.getJson<any>("TELEGRAM_CONFIG")
    if (!raw) return null
    const chatId = (raw.chatId || (Array.isArray(raw.chatIds) && raw.chatIds[0]) || "").toString().trim()
    return {
      enabled: Boolean(raw.enabled),
      botToken: raw.botToken || "",
      chatId,
      chatIds: chatId ? [chatId] : (Array.isArray(raw.chatIds) ? raw.chatIds : []),
      messageThreadId: raw.messageThreadId || undefined,
    }
  }

  static async setTelegramConfig(config: TelegramConfig): Promise<void> {
    const cleanChatId = (config.chatId || (Array.isArray(config.chatIds) && config.chatIds[0]) || "").toString().trim()
    const payload: Record<string, unknown> = {
      enabled: Boolean(config.enabled),
      botToken: config.botToken?.trim() || "",
      chatId: cleanChatId,
      chatIds: cleanChatId ? [cleanChatId] : [],
    }
    if (config.messageThreadId?.trim()) {
      payload.messageThreadId = config.messageThreadId.trim()
    }
    await this.set("TELEGRAM_CONFIG", JSON.stringify(payload), true)
  }

  // ---- Notification: Public URL for run/deployment links ----
  static async getPlatformPublicUrl(): Promise<string | null> {
    const raw = await this.get("PLATFORM_PUBLIC_URL")
    if (!raw) return null
    return raw.replace(/\/$/, "")
  }

  static async setPlatformPublicUrl(url: string): Promise<void> {
    await this.set("PLATFORM_PUBLIC_URL", url.trim(), false)
  }

  // ---- Notification Templates ----
  static async getEmailTemplates(): Promise<NotificationTemplates> {
    return (await this.getJson<NotificationTemplates>("EMAIL_TEMPLATES")) || {}
  }

  static async setEmailTemplates(templates: NotificationTemplates): Promise<void> {
    await this.set("EMAIL_TEMPLATES", JSON.stringify(templates), false)
  }

  static async getTelegramTemplates(): Promise<NotificationTemplates> {
    return (await this.getJson<NotificationTemplates>("TELEGRAM_TEMPLATES")) || {}
  }

  static async setTelegramTemplates(templates: NotificationTemplates): Promise<void> {
    await this.set("TELEGRAM_TEMPLATES", JSON.stringify(templates), false)
  }

  // ---- System Settings: Data Retention ----
  static async getLogRetentionDays(): Promise<number> {
    const raw = await this.get("LOG_RETENTION_DAYS")
    if (!raw || raw.toLowerCase() === "always") return -1
    const n = parseInt(raw, 10)
    return isNaN(n) ? 90 : n
  }

  static async setLogRetentionDays(value: string): Promise<void> {
    await this.set("LOG_RETENTION_DAYS", value, false)
  }

  static async getItemRetentionDays(): Promise<number> {
    const raw = await this.get("ITEM_RETENTION_DAYS")
    if (!raw || raw.toLowerCase() === "always") return -1
    const n = parseInt(raw, 10)
    return isNaN(n) ? 90 : n
  }

  static async setItemRetentionDays(value: string): Promise<void> {
    await this.set("ITEM_RETENTION_DAYS", value, false)
  }

  /**
   * Safe summary for UI (masks passwords and private keys)
   */
  static async getPublicSummary() {
    const config = await this.getAll()
    const isZyteConfigured = !!(config.zyteApiKey || (config.zyteEmail && (config.zyteSessionJwt || config.zytePassword)))

    const smtp = await this.getSmtpConfig()
    const telegram = await this.getTelegramConfig()
    const rawMaxConcurrent = await this.get("MAX_CONCURRENT_RUNS")
    const parsedMaxConcurrent = rawMaxConcurrent ? parseInt(rawMaxConcurrent, 10) : NaN
    const maxConcurrentRuns = Number.isFinite(parsedMaxConcurrent) && parsedMaxConcurrent >= 1 ? parsedMaxConcurrent : 2

    return {
      maxConcurrentRuns,
      githubAppConfigured: !!(config.githubAppId && config.githubAppPrivateKey),
      githubAppId: config.githubAppId,
      githubAppSlug: config.githubAppSlug,
      githubWebhookSecretConfigured: !!config.githubWebhookSecret,
      githubPrivateKeyConfigured: !!config.githubAppPrivateKey,
      containerRegistry: config.containerRegistry || "docker.io",
      containerImageNamespace: config.containerImageNamespace || "",
      containerRegistryConfigured: !!(config.containerRegistryUsername && config.containerRegistryPassword),
      containerRegistryUsername: config.containerRegistryUsername || "",
      zyteConfigured: isZyteConfigured,
      zyteEmail: config.zyteEmail,
      zyteOrganizationId: config.zyteOrganizationId,
      zyteApiKeyMasked: config.zyteApiKey
        ? `${config.zyteApiKey.slice(0, 4)}••••••••${config.zyteApiKey.slice(-4)}`
        : null,
      smtpConfigured: Boolean(smtp?.enabled && smtp?.host && smtp?.fromAddress),
      telegramConfigured: Boolean(telegram?.enabled && telegram?.botToken && (telegram?.chatId || (Array.isArray(telegram?.chatIds) && telegram.chatIds.length > 0))),
    }
  }
}
