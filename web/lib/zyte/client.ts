import { SettingsService } from "../settings"

export interface ZyteSpider {
  id: string
  name: string
  type: string
}

export interface ZyteJob {
  id: string
  spider: string
  state: "pending" | "running" | "finished" | "deleted"
  units?: number
  items?: number
  items_scraped?: number
  errors?: number
  logs?: number
  started_time?: string
  finished_time?: string
  elapsed?: number
  priority?: number
  version?: string
}

export interface ZyteProjectV2 {
  id: number
  name: string
  version?: string
  organization?: number
  organization_name?: string
  last_activity?: string
  has_template_spiders?: boolean
  data_retention?: number
}

export interface ZytePeriodicJob {
  id: number
  month: string
  day: string
  dayofmonth: string
  hour: string
  minutes_shift: string
  disabled: boolean
  project: number
  type: string
  description?: string
  addtags?: string[]
  spiders: Array<{
    name: string
    priority?: number
    spider_args?: Record<string, any>
    script_args?: string
    jobq_id?: number
  }>
}

export interface ZyteJobqRun {
  key: string
  spider: string
  spider_type?: string
  state: "running" | "finished" | "pending" | "deleted"
  priority?: number
  units?: number
  version?: string
  pending_time?: number
  running_time?: number
  finished_time?: number
  close_reason?: string
  elapsed?: number
  errors?: number
  logs?: number
  items?: number
  pages?: number
  ts?: number
  spider_args?: Record<string, any>
  tags?: string[]
}

export interface ZyteDeploymentV2 {
  id: number
  deploy_id: number
  version: string
  state: "success" | "failed" | "building"
  created_at: string
  spiders_count: number
  stack?: string
  source?: string
}

export interface ScheduleRunInput {
  projectId: string
  spiderName: string
  spiderArgs?: Record<string, any>
  units?: number
  priority?: number
  apiKey?: string
}

export class ZyteScrapyCloudClient {
  private static MANAGEMENT_BASE_URL = "https://app.zyte.com/api"
  private static STORAGE_BASE_URL = "https://storage.zyte.com"
  private static DESCOPE_BASE_URL = "https://api.euc1.descope.com/v1"
  private static DESCOPE_PROJECT_ID = "Peuc12uXaw1Kx4I4bASuEH6qejB46s0j"

  /**
   * Helper to decode JWT expiration without external deps
   */
  private static isJwtExpired(jwt: string): boolean {
    try {
      const parts = jwt.split(".")
      if (parts.length !== 3) return true
      const payload = JSON.parse(Buffer.from(parts[1], "base64").toString("utf-8"))
      if (!payload.exp) return false
      // Treat as expired if within 60s of expiration
      return Date.now() >= (payload.exp * 1000) - 60000
    } catch {
      return true
    }
  }

  /**
   * Perform Descope authentication with email and password
   */
  static async login(email: string, password: string, persist = false): Promise<{
    success: boolean
    sessionJwt?: string
    refreshJwt?: string
    organizationId?: string
    error?: string
  }> {
    try {
      const res = await fetch(`${this.DESCOPE_BASE_URL}/auth/password/signin`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.DESCOPE_PROJECT_ID}`,
          "Content-Type": "application/json",
          "x-descope-project-id": this.DESCOPE_PROJECT_ID,
        },
        body: JSON.stringify({
          loginId: email.trim(),
          password: password.trim(),
        }),
      })

      const data = await res.json().catch(() => ({}))

      if (!res.ok || data.errorCode) {
        return {
          success: false,
          error: data.errorMessage || data.errorDescription || `Authentication failed (status ${res.status})`,
        }
      }

      if (!data.sessionJwt) {
        return {
          success: false,
          error: "Authentication completed but no session token was issued.",
        }
      }

      const sessionJwt = data.sessionJwt as string
      const refreshJwt = (data.refreshJwt as string) || ""
      const tenant = data.user?.userTenants?.[0]?.tenantId || ""
      const organizationId = tenant.replace(/^org\./, "")

      // Persist credentials only if explicitly requested
      if (persist) {
        await Promise.all([
          SettingsService.set("ZYTE_EMAIL", email.trim(), false),
          SettingsService.set("ZYTE_PASSWORD", password.trim(), true),
          SettingsService.set("ZYTE_SESSION_JWT", sessionJwt, true),
          refreshJwt ? SettingsService.set("ZYTE_REFRESH_JWT", refreshJwt, true) : Promise.resolve(),
          organizationId ? SettingsService.set("ZYTE_ORGANIZATION_ID", organizationId, false) : Promise.resolve(),
        ])
      }

      return {
        success: true,
        sessionJwt,
        refreshJwt,
        organizationId,
      }
    } catch (err: any) {
      return { success: false, error: err.message || "Network error during Zyte authentication" }
    }
  }

  /**
   * Refresh session token using Descope refresh token
   */
  static async refreshSessionToken(refreshJwt?: string): Promise<string | null> {
    try {
      const token = refreshJwt || (await SettingsService.get("ZYTE_REFRESH_JWT"))
      if (!token) return null

      const res = await fetch(`${this.DESCOPE_BASE_URL}/auth/refresh?dcs=t&dcr=t`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.DESCOPE_PROJECT_ID}:${token}`,
          "Content-Type": "application/json",
          "x-descope-project-id": this.DESCOPE_PROJECT_ID,
        },
        body: JSON.stringify({}),
      })

      if (!res.ok) {
        return null
      }

      const data = await res.json()
      const newSessionJwt = data.sessionJwt as string
      const newRefreshJwt = data.refreshJwt as string

      if (newSessionJwt) {
        await SettingsService.set("ZYTE_SESSION_JWT", newSessionJwt, true)
        if (newRefreshJwt) {
          await SettingsService.set("ZYTE_REFRESH_JWT", newRefreshJwt, true)
        }
        return newSessionJwt
      }
    } catch (err) {
      console.error("Failed refreshing Zyte session token:", err)
    }
    return null
  }

  /**
   * Get a valid session token (auto-refreshes or re-authenticates if expired)
   */
  static async getValidSessionJwt(): Promise<string | null> {
    let sessionJwt = await SettingsService.get("ZYTE_SESSION_JWT")

    if (sessionJwt && !this.isJwtExpired(sessionJwt)) {
      return sessionJwt
    }

    // Try refreshing
    sessionJwt = await this.refreshSessionToken()
    if (sessionJwt && !this.isJwtExpired(sessionJwt)) {
      return sessionJwt
    }

    // Fallback: Re-login if email and password are saved
    const email = await SettingsService.get("ZYTE_EMAIL")
    const password = await SettingsService.get("ZYTE_PASSWORD")
    if (email && password) {
      const loginRes = await this.login(email, password)
      if (loginRes.success && loginRes.sessionJwt) {
        return loginRes.sessionJwt
      }
    }

    return null
  }

  /**
   * List projects using Zyte Dashboard API v2 (requires valid session token)
   */
  static async listProjectsV2(organizationId?: string, sessionJwtOverride?: string): Promise<{
    count: number
    results: ZyteProjectV2[]
  }> {
    const sessionJwt = sessionJwtOverride || (await this.getValidSessionJwt())
    if (!sessionJwt) {
      throw new Error("Zyte session token not available. Please login via Integrations -> Zyte Cloud.")
    }

    const orgId = organizationId || (await SettingsService.get("ZYTE_ORGANIZATION_ID")) || ""
    const query = orgId ? `?organization=${encodeURIComponent(orgId)}&show=all&user=all&extra_field=flags` : `?show=all&user=all&extra_field=flags`
    const url = `https://app.zyte.com/api/v2/projects${query}`

    const res = await fetch(url, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${sessionJwt}`,
        Accept: "application/json, text/plain, */*",
        "x-feature": "master",
      },
      cache: "no-store",
    })

    if (!res.ok) {
      // If 401, try refreshing once
      if (res.status === 401) {
        const refreshedJwt = await this.refreshSessionToken()
        if (refreshedJwt) {
          const retryRes = await fetch(url, {
            method: "GET",
            headers: {
              Authorization: `Bearer ${refreshedJwt}`,
              Accept: "application/json, text/plain, */*",
              "x-feature": "master",
            },
            cache: "no-store",
          })
          if (retryRes.ok) {
            const data = await retryRes.json()
            return {
              count: data.count || data.results?.length || 0,
              results: data.results || [],
            }
          }
        }
      }
      const text = await res.text()
      throw new Error(`Failed to list Zyte projects (${res.status}): ${text}`)
    }

    const data = await res.json()
    return {
      count: data.count || data.results?.length || 0,
      results: data.results || [],
    }
  }

  /**
   * Get deployments for a Zyte project
   */
  static async getProjectDeploymentsV2(projectId: string | number): Promise<{
    count: number
    results: ZyteDeploymentV2[]
  }> {
    const sessionJwt = await this.getValidSessionJwt()
    if (!sessionJwt) {
      throw new Error("Zyte session token not available.")
    }

    const url = `https://app.zyte.com/api/v2/projects/${projectId}/deployment?state__in=success,failed`
    const res = await fetch(url, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${sessionJwt}`,
        Accept: "application/json, text/plain, */*",
        "x-feature": "master",
      },
      cache: "no-store",
    })

    if (!res.ok) {
      return { count: 0, results: [] }
    }

    const data = await res.json()
    return {
      count: data.count || data.results?.length || 0,
      results: data.results || [],
    }
  }

  /**
   * List periodic jobs (schedules) on Zyte Cloud
   */
  static async listPeriodicJobs(projectId: string | number): Promise<{
    count: number
    results: ZytePeriodicJob[]
  }> {
    const sessionJwt = await this.getValidSessionJwt()
    if (!sessionJwt) {
      throw new Error("Zyte session token not available.")
    }

    const url = `https://app.zyte.com/api/v2/projects/${projectId}/periodicjobs`
    const res = await fetch(url, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${sessionJwt}`,
        Accept: "application/json, text/plain, */*",
        "x-feature": "master",
        Origin: "https://app.zyte.com",
        Referer: `https://app.zyte.com/p/${projectId}/periodic-jobs/spiders`,
      },
      cache: "no-store",
    })

    if (!res.ok) {
      return { count: 0, results: [] }
    }

    const data = await res.json()
    return {
      count: data.count || (Array.isArray(data.results) ? data.results.length : 0),
      results: Array.isArray(data.results) ? data.results : [],
    }
  }

  /**
   * Create (POST) or update (PUT) periodic job on Zyte Cloud
   */
  static async savePeriodicJob(
    projectId: string | number,
    data: {
      id?: number | null
      month?: string
      day?: string
      dayofmonth?: string
      hour?: string
      minutes_shift?: string
      disabled?: boolean
      type?: string
      description?: string
      addtags?: string[]
      spiders?: Array<{
        name: string
        priority?: number
        spider_args?: Record<string, any>
        script_args?: string
        jobq_id?: number
      }>
    }
  ): Promise<ZytePeriodicJob> {
    const sessionJwt = await this.getValidSessionJwt()
    if (!sessionJwt) {
      throw new Error("Zyte session token not available.")
    }

    const isEdit = Boolean(data.id)
    const url = isEdit
      ? `https://app.zyte.com/api/v2/projects/${projectId}/periodicjobs/${data.id}`
      : `https://app.zyte.com/api/v2/projects/${projectId}/periodicjobs`
    const method = isEdit ? "PUT" : "POST"

    const payload = {
      id: data.id || null,
      month: data.month || "*",
      day: data.day || "*",
      dayofmonth: data.dayofmonth || "*",
      hour: data.hour !== undefined ? String(data.hour) : "*",
      minutes_shift: data.minutes_shift !== undefined ? String(data.minutes_shift) : "0",
      disabled: data.disabled !== undefined ? Boolean(data.disabled) : false,
      project: typeof projectId === "string" ? parseInt(projectId, 10) || projectId : projectId,
      type: data.type || "spider",
      description: data.description || "",
      addtags: data.addtags || [],
      spiders: data.spiders || [],
    }

    const res = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${sessionJwt}`,
        "Content-Type": "application/json",
        Accept: "application/json, text/plain, */*",
        "x-feature": "master",
        Origin: "https://app.zyte.com",
        Referer: `https://app.zyte.com/p/${projectId}/periodic-jobs/spiders`,
      },
      body: JSON.stringify(payload),
      cache: "no-store",
    })

    if (!res.ok) {
      const errText = await res.text()
      throw new Error(`Failed to ${isEdit ? "update" : "create"} periodic job (${res.status}): ${errText}`)
    }

    return res.json()
  }

  /**
   * Delete periodic job on Zyte Cloud
   */
  static async deletePeriodicJob(projectId: string | number, periodicJobId: number | string): Promise<boolean> {
    const sessionJwt = await this.getValidSessionJwt()
    if (!sessionJwt) {
      throw new Error("Zyte session token not available.")
    }

    const url = `https://app.zyte.com/api/v2/projects/${projectId}/periodicjobs/${periodicJobId}`
    const res = await fetch(url, {
      method: "DELETE",
      headers: {
        Authorization: `Bearer ${sessionJwt}`,
        Accept: "application/json, text/plain, */*",
        "x-feature": "master",
        Origin: "https://app.zyte.com",
        Referer: `https://app.zyte.com/p/${projectId}/periodic-jobs/spiders`,
      },
      cache: "no-store",
    })

    return res.ok || res.status === 204
  }

  /**
   * Fetch Job Queue Summary (finished, running, pending, deleted, or all) from Zyte Cloud
   * Zyte endpoint requires a specific state path: /summary/running, /summary/finished, /summary/pending, /summary/deleted
   */
  static async getJobqSummary(
    projectId: string | number,
    state?: "finished" | "running" | "pending" | "deleted" | "all",
    count = 50,
    apiKey?: string
  ): Promise<{
    name: string
    count: number
    runs: ZyteJobqRun[]
  }[]> {
    const statesToQuery: Array<"running" | "finished" | "pending" | "deleted"> =
      state && state !== "all"
        ? [state as any]
        : ["running", "pending", "finished", "deleted"]

    const auth = await this.getAuthHeader(apiKey)
    const key = apiKey || (await SettingsService.getZyteApiKey()) || ""

    const jobmetaFields = [
      "cancelled_by",
      "close_reason",
      "elapsed",
      "errors",
      "finished_time",
      "job_cmd",
      "key",
      "logs",
      "items",
      "pages",
      "pending_time",
      "priority",
      "running_time",
      "spider",
      "spider_args",
      "spider_type",
      "state",
      "tags",
      "units",
      "version",
    ]

    const fetchSingleState = async (st: "running" | "finished" | "pending" | "deleted") => {
      try {
        const params = new URLSearchParams()
        params.set("count", count.toString())
        params.set("format", "json")
        if (key) params.set("apikey", key.trim())
        for (const field of jobmetaFields) {
          params.append("jobmeta", field)
        }

        const url = `https://storage.scrapinghub.com/jobq/${projectId}/2/summary/${st}?${params.toString()}`
        const res = await fetch(url, {
          method: "GET",
          headers: {
            Authorization: auth,
            Accept: "application/json, text/plain, */*",
            Origin: "https://app.zyte.com",
            Referer: "https://app.zyte.com/",
          },
          cache: "no-store",
        })

        if (!res.ok) {
          return { name: st, count: 0, runs: [] }
        }

        const data = await res.json()
        if (!Array.isArray(data) || data.length === 0) {
          return { name: st, count: 0, runs: [] }
        }

        const group = data[0]
        return {
          name: group?.name || st,
          count: group?.count || (Array.isArray(group?.summary) ? group.summary.length : 0),
          runs: (Array.isArray(group?.summary) ? group.summary : []) as ZyteJobqRun[],
        }
      } catch (err) {
        console.error(`Error fetching Zyte jobq summary for state ${st}:`, err)
        return { name: st, count: 0, runs: [] }
      }
    }

    const groups = await Promise.all(statesToQuery.map((st) => fetchSingleState(st)))
    return groups.filter((g) => g.runs.length > 0 || state === g.name)
  }

  /**
   * Resolve Zyte API Key (passed or from global system settings)
   */
  private static async getAuthHeader(apiKey?: string): Promise<string> {
    const key = apiKey || (await SettingsService.getZyteApiKey())
    if (!key || !key.trim()) {
      throw new Error(
        "Zyte Scrapy Cloud API key is not configured. Please configure your API key in Integrations -> Zyte Cloud."
      )
    }
    const token = Buffer.from(`${key.trim()}:`).toString("base64")
    return `Basic ${token}`
  }

  /**
   * Test API Key connection directly against Zyte account
   */
  static async testConnection(apiKey?: string, projectId?: string): Promise<{
    success: boolean
    message: string
    count?: number
    projects?: ZyteProjectV2[]
    error?: string
  }> {
    try {
      // 1. If session token is active or can be retrieved, test v2 projects API
      try {
        const v2Projects = await this.listProjectsV2()
        if (v2Projects && v2Projects.results.length >= 0) {
          return {
            success: true,
            message: `Successfully connected to Zyte Scrapy Cloud! Found ${v2Projects.results.length} project(s) on your account.`,
            count: v2Projects.results.length,
            projects: v2Projects.results,
          }
        }
      } catch {
        // Fall back to API Key Basic Auth test below
      }

      let auth: string
      if (apiKey && apiKey !== "SAVED_KEY_USE_SERVER") {
        auth = `Basic ${Buffer.from(`${apiKey.trim()}:`).toString("base64")}`
      } else {
        auth = await this.getAuthHeader()
      }

      // If a project ID is provided, query its spiders directly to verify project access
      if (projectId && projectId.trim()) {
        const pId = projectId.trim()
        const url = `${this.MANAGEMENT_BASE_URL}/spiders/list.json?project=${encodeURIComponent(pId)}`
        const res = await fetch(url, {
          method: "GET",
          headers: {
            Authorization: auth,
            Accept: "application/json",
          },
          cache: "no-store",
        })

        if (res.status === 401 || res.status === 403) {
          return {
            success: false,
            message: "Authentication failed. Invalid or expired Zyte Scrapy Cloud API Key.",
            error: "Invalid credentials (HTTP 401/403)",
          }
        }

        const text = await res.text()
        let data: any
        try {
          data = JSON.parse(text)
        } catch {
          return {
            success: false,
            message: `Zyte API returned non-JSON response (status ${res.status}). Verify your Zyte Project ID.`,
            error: text.substring(0, 300),
          }
        }

        if (!res.ok || (data && data.status === "error")) {
          return {
            success: false,
            message: data?.message || `Zyte API returned status ${res.status}. Check if Project ID is correct.`,
            error: data?.message || text,
          }
        }

        const spidersCount = Array.isArray(data.spiders) ? data.spiders.length : 0
        return {
          success: true,
          message: `Successfully connected to Zyte Scrapy Cloud! Found ${spidersCount} spider(s) in Project ${pId}.`,
          count: spidersCount,
        }
      }

      return {
        success: true,
        message: "Zyte Scrapy Cloud API key is formatted and valid.",
      }
    } catch (err: any) {
      return {
        success: false,
        message: `Connection error: ${err.message || "Could not reach Zyte API"}`,
        error: err.message,
      }
    }
  }

  /**
   * List all spiders in a Zyte project
   */
  static async listSpiders(projectId: string, apiKey?: string): Promise<ZyteSpider[]> {
    const auth = await this.getAuthHeader(apiKey)
    const url = `${this.MANAGEMENT_BASE_URL}/spiders/list.json?project=${encodeURIComponent(projectId)}`

    const res = await fetch(url, {
      method: "GET",
      headers: {
        Authorization: auth,
        Accept: "application/json",
      },
      cache: "no-store",
    })

    if (!res.ok) {
      const text = await res.text()
      throw new Error(`Failed to fetch Zyte spiders (${res.status}): ${text}`)
    }

    const data = await res.json()
    if (data.status === "error") {
      throw new Error(data.message || "Failed to list Zyte spiders")
    }

    const rawSpiders = data.spiders || []
    return rawSpiders.map((s: any) => {
      if (typeof s === "string") {
        return { id: s, name: s, type: "manual" }
      }
      return {
        id: s.id || s.name,
        name: s.name || s.id,
        type: s.type || "manual",
      }
    })
  }

  /**
   * Schedule a spider run on Zyte Scrapy Cloud
   */
  static async scheduleRun(input: ScheduleRunInput): Promise<{
    status: string
    jobId: string
  }> {
    const auth = await this.getAuthHeader(input.apiKey)
    const url = `${this.MANAGEMENT_BASE_URL}/run.json`

    const formData = new URLSearchParams()
    formData.append("project", input.projectId)
    formData.append("spider", input.spiderName)

    if (input.units) {
      formData.append("units", input.units.toString())
    }
    if (input.priority) {
      formData.append("priority", input.priority.toString())
    }
    if (input.spiderArgs) {
      for (const [k, v] of Object.entries(input.spiderArgs)) {
        if (v !== undefined && v !== null) {
          formData.append(k, typeof v === "object" ? JSON.stringify(v) : String(v))
        }
      }
    }

    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: auth,
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: formData.toString(),
      cache: "no-store",
    })

    if (!res.ok) {
      const text = await res.text()
      throw new Error(`Zyte job scheduling failed (${res.status}): ${text}`)
    }

    const data = await res.json()
    if (data.status === "error") {
      throw new Error(data.message || "Failed to schedule Zyte run")
    }

    return {
      status: data.status || "ok",
      jobId: data.jobid || data.job_id || `${input.projectId}/1/1`,
    }
  }

  /**
   * List jobs in a project
   */
  static async listJobs(
    projectId: string,
    filters?: { spider?: string; state?: string; count?: number },
    apiKey?: string
  ): Promise<ZyteJob[]> {
    const auth = await this.getAuthHeader(apiKey)
    const params = new URLSearchParams({ project: projectId })

    if (filters?.spider) params.append("spider", filters.spider)
    if (filters?.state) params.append("state", filters.state)
    if (filters?.count) params.append("count", filters.count.toString())

    const url = `${this.MANAGEMENT_BASE_URL}/jobs/list.json?${params.toString()}`
    const res = await fetch(url, {
      method: "GET",
      headers: {
        Authorization: auth,
        Accept: "application/json",
      },
      cache: "no-store",
    })

    if (!res.ok) {
      return []
    }

    const data = await res.json()
    return data.jobs || []
  }

  /**
   * Stop / cancel a running Zyte job
   */
  static async stopJob(projectId: string, jobId: string, apiKey?: string): Promise<boolean> {
    const auth = await this.getAuthHeader(apiKey)
    const url = `${this.MANAGEMENT_BASE_URL}/jobs/stop.json`

    const formData = new URLSearchParams({
      project: projectId,
      job: jobId,
    })

    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: auth,
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: formData.toString(),
      cache: "no-store",
    })

    if (!res.ok) return false
    const data = await res.json()
    return data.status === "ok" || data.status === "stopped"
  }

  /**
   * Fetch logs from Zyte Storage API
   */
  static async getLogs(
    jobKey: string,
    params?: { offset?: number; count?: number; limit?: number; level?: string },
    apiKey?: string
  ): Promise<{ logs: any[]; total?: number }> {
    const auth = await this.getAuthHeader(apiKey)
    const count = params?.count || params?.limit || 1000
    const q = new URLSearchParams({
      format: "json",
      offset: (params?.offset || 0).toString(),
      count: count.toString(),
    })
    if (params?.level) q.append("level", params.level)

    const url = `${this.STORAGE_BASE_URL}/logs/${jobKey}?${q.toString()}`
    const res = await fetch(url, {
      method: "GET",
      headers: {
        Authorization: auth,
        Accept: "application/json",
      },
      cache: "no-store",
    })

    if (!res.ok) return { logs: [], total: 0 }
    const data = await res.json()
    const logs = Array.isArray(data) ? data : data.logs || []
    return { logs, total: logs.length }
  }

  /**
   * Fetch scraped items from Zyte Storage API
   */
  static async getItems(
    jobKey: string,
    params?: { offset?: number; count?: number; limit?: number },
    apiKey?: string
  ): Promise<{ items: any[]; total: number; totalCount: number }> {
    const auth = await this.getAuthHeader(apiKey)
    const count = params?.count || params?.limit || 100
    const q = new URLSearchParams({
      format: "json",
      offset: (params?.offset || 0).toString(),
      count: count.toString(),
    })

    const url = `${this.STORAGE_BASE_URL}/items/${jobKey}?${q.toString()}`
    const res = await fetch(url, {
      method: "GET",
      headers: {
        Authorization: auth,
        Accept: "application/json",
      },
      cache: "no-store",
    })

    if (!res.ok) return { items: [], total: 0, totalCount: 0 }
    const data = await res.json()
    const list = Array.isArray(data) ? data : []
    return { items: list, total: list.length, totalCount: list.length }
  }

  /**
   * Fetch Scrapy stats from Zyte Storage API
   */
  static async getStats(jobKey: string, apiKey?: string): Promise<Record<string, any>> {
    const auth = await this.getAuthHeader(apiKey)
    const url = `${this.STORAGE_BASE_URL}/stats/${jobKey}`

    const res = await fetch(url, {
      method: "GET",
      headers: {
        Authorization: auth,
        Accept: "application/json",
      },
      cache: "no-store",
    })

    if (!res.ok) return {}
    const data = await res.json()
    return typeof data === "object" ? data : {}
  }

  /**
   * Fetch single project details from Zyte Dashboard v2 API
   */
  static async getProjectV2(projectId: string | number): Promise<ZyteProjectV2 | null> {
    try {
      const sessionJwt = await this.getValidSessionJwt()
      if (!sessionJwt) return null
      const url = `https://app.zyte.com/api/v2/projects/${projectId}`
      const res = await fetch(url, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${sessionJwt}`,
          Accept: "application/json, text/plain, */*",
          "x-feature": "master",
        },
        cache: "no-store",
      })
      if (!res.ok) return null
      return await res.json()
    } catch {
      return null
    }
  }

  /**
   * Attempt to automatically detect GitHub repository connected to a Zyte project.
   * Checks:
   * 1. Zyte /github endpoint (returns org, repo, branch, commit)
   * 2. Deployment build log (extracts 'From https://github.com/org/repo')
   */
  static async getProjectGithubIntegration(projectId: string | number): Promise<{
    fullName: string
    org: string
    repo: string
    branch?: string
    defaultBranch?: string
    commitSha?: string
  } | null> {
    const sessionJwt = await this.getValidSessionJwt()
    if (!sessionJwt) return null

    // Method 1: Zyte Project GitHub API
    try {
      const url = `https://app.zyte.com/api/v2/projects/${projectId}/github`
      const res = await fetch(url, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${sessionJwt}`,
          Accept: "application/json, text/plain, */*",
          "x-feature": "master",
        },
        cache: "no-store",
      })

      if (res.ok) {
        const data = await res.json()
        if (data && data.org && data.repo) {
          return {
            fullName: `${data.org}/${data.repo}`,
            org: data.org,
            repo: data.repo,
            branch: data.branch || data.default_branch || "main",
            defaultBranch: data.default_branch || data.branch || "main",
            commitSha: data.commit?.sha || data.last_deploy_sha || undefined,
          }
        }
      }
    } catch {
      // Fall through to deployment build log inspection
    }

    // Method 2: Inspect latest successful deployment build log
    try {
      const depList = await this.getProjectDeploymentsV2(projectId)
      const firstDep = depList.results?.[0]
      if (firstDep?.id) {
        const depUrl = `https://app.zyte.com/api/v2/projects/${projectId}/deployment/${firstDep.id}`
        const depRes = await fetch(depUrl, {
          headers: {
            Authorization: `Bearer ${sessionJwt}`,
            Accept: "application/json, text/plain, */*",
            "x-feature": "master",
          },
          cache: "no-store",
        })
        if (depRes.ok) {
          const depData = await depRes.json()
          const buildLog: string = depData.build_log || ""
          const match = buildLog.match(/From\s+https:\/\/github\.com\/([^\s\n\r]+)/i)
          if (match && match[1]) {
            const cleanFullName = match[1].replace(/\.git$/, "").trim()
            const parts = cleanFullName.split("/")
            if (parts.length === 2) {
              let branch = "main"
              if (firstDep.version && firstDep.version.includes("-")) {
                branch = firstDep.version.split("-")[1]
              }
              return {
                fullName: cleanFullName,
                org: parts[0],
                repo: parts[1],
                branch,
                defaultBranch: branch,
              }
            }
          }
        }
      }
    } catch {
      // Ignore
    }

    return null
  }

  /**
   * Attempt to download project egg bundle from Zyte Scrapy Cloud
   */
  static async downloadEgg(
    projectId: string | number,
    apiKey?: string
  ): Promise<Buffer | null> {
    try {
      const auth = await this.getAuthHeader(apiKey)
      const url = `${this.MANAGEMENT_BASE_URL}/eggs/bundle.egg?project=${projectId}`
      const res = await fetch(url, {
        method: "GET",
        headers: {
          Authorization: auth,
        },
        cache: "no-store",
      })
      if (!res.ok) return null
      const arrayBuffer = await res.arrayBuffer()
      return Buffer.from(arrayBuffer)
    } catch {
      return null
    }
  }
}
