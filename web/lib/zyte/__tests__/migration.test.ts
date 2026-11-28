import { describe, it, expect, vi, beforeEach } from "vitest"
import { convertZyteScheduleToCron, ZyteMigrationService } from "../migration"
import { ZyteScrapyCloudClient } from "../client"
import { db } from "@/lib/prisma"
import * as appAuth from "@/lib/github/app-auth"
import * as repoGit from "@/lib/github/repo-git"

describe("ZyteMigrationService", () => {
  describe("convertZyteScheduleToCron", () => {
    it("converts standard Zyte periodic job parameters to cron string", () => {
      const zyteJob = {
        minutes_shift: "59",
        hour: "20",
        dayofmonth: "*",
        month: "*",
        day: "*",
      }

      const cron = convertZyteScheduleToCron(zyteJob)
      expect(cron).toBe("59 20 * * *")
    })

    it("handles zero or missing minutes_shift gracefully", () => {
      const zyteJob = {
        minutes_shift: 0,
        hour: 3,
        dayofmonth: 15,
        month: "*",
        day: "1-5",
      }

      const cron = convertZyteScheduleToCron(zyteJob)
      expect(cron).toBe("0 3 15 * 1-5")
    })

    it("handles missing values by supplying wildcard defaults", () => {
      const zyteJob = {}
      const cron = convertZyteScheduleToCron(zyteJob)
      expect(cron).toBe("0 * * * *")
    })
  })

  describe("migrateProject", () => {
    beforeEach(() => {
      vi.clearAllMocks()
    })

    it("executes full migration structure and returns aggregated results", async () => {
      // Mock db.sql calls
      vi.spyOn(db, "sql").mockImplementation((async (strings: TemplateStringsArray) => {
        const queryText = strings[0] || ""
        if (queryText.includes("FROM crawl_stats") || queryText.includes("FROM crawl_items") || queryText.includes("FROM crawl_logs")) {
          return []
        }
        return [{ id: "mock-project-id", name: "Mock Project", zyte_project_id: "855145" }]
      }) as any)

      vi.spyOn(db, "query").mockImplementation((async () => {
        return []
      }) as any)

      // Mock Zyte client methods
      vi.spyOn(ZyteScrapyCloudClient, "listProjectsV2").mockResolvedValue({
        count: 1,
        results: [
          {
            id: 855145,
            name: "Test E-commerce Crawlers",
            organization_name: "Test Org",
          },
        ],
      })

      vi.spyOn(ZyteScrapyCloudClient, "listSpiders").mockResolvedValue([
        { id: "products_spider", name: "products_spider", type: "manual" },
        { id: "categories_spider", name: "categories_spider", type: "manual" },
      ])

      vi.spyOn(ZyteScrapyCloudClient, "getProjectDeploymentsV2").mockResolvedValue({
        count: 1,
        results: [
          {
            id: 21075033,
            deploy_id: 6,
            version: "79f4a7c-main",
            state: "success",
            created_at: "2026-03-28T12:46:20.628Z",
            spiders_count: 2,
            stack: "scrapy:2.11",
          },
        ],
      })

      vi.spyOn(ZyteScrapyCloudClient, "listPeriodicJobs").mockResolvedValue({
        count: 1,
        results: [
          {
            id: 17949893,
            month: "*",
            day: "*",
            dayofmonth: "*",
            hour: "12",
            minutes_shift: "0",
            disabled: false,
            project: 855145,
            type: "spider",
            spiders: [
              {
                name: "products_spider",
                priority: 2,
                spider_args: { category: "electronics" },
              },
            ],
          },
        ],
      })

      vi.spyOn(ZyteScrapyCloudClient, "getJobqSummary").mockResolvedValue([
        {
          name: "finished",
          count: 1,
          runs: [
            {
              key: "855145/2/100",
              spider: "products_spider",
              state: "finished",
              items: 45,
              errors: 0,
              logs: 12,
              running_time: 1786615215966,
              finished_time: 1786615241216,
              version: "79f4a7c-main",
              spider_args: {},
            },
          ],
        },
      ])

      vi.spyOn(ZyteScrapyCloudClient, "getStats").mockResolvedValue({
        "item_scraped_count": 45,
        "downloader/response_status_count/200": 50,
      })

      vi.spyOn(ZyteScrapyCloudClient, "getItems").mockResolvedValue({
        items: [{ id: 1, title: "Product 1", price: 99.99 }],
        total: 1,
        totalCount: 1,
      })

      vi.spyOn(ZyteScrapyCloudClient, "getLogs").mockResolvedValue({
        logs: [{ time: 1786615216000, level: 20, message: "Spider started" }],
        total: 1,
      })

      vi.spyOn(ZyteScrapyCloudClient, "downloadEgg").mockResolvedValue(null)

      const result = await ZyteMigrationService.migrateProject("855145")

      expect(result.success).toBe(true)
      expect(result.zyteProjectId).toBe("855145")
      expect(result.isIndependent).toBe(true)
      expect(result.githubRepositoryId).toBeNull()
      expect(result.stats.spiders).toBe(2)
      expect(result.stats.deployments).toBe(1)
      expect(result.stats.schedules).toBe(1)
      expect(result.stats.runs).toBe(1)
      expect(result.stats.items).toBe(1)
      expect(result.stats.logs).toBe(1)
      expect(result.stats.stats).toBe(1)
    })

    it("respects requireGithubRepo requirement and throws if repository is missing", async () => {
      vi.spyOn(db, "sql").mockImplementation((async () => {
        return []
      }) as any)

      await expect(
        ZyteMigrationService.migrateProject("855145", {
          requireGithubRepo: true,
        })
      ).resolves.toMatchObject({
        success: false,
        error: expect.stringContaining("connected GitHub repository is required"),
      })
    })

    it("links specified GitHub repository on migration", async () => {
      vi.spyOn(db, "sql").mockImplementation((async (strings: TemplateStringsArray) => {
        const queryText = strings[0] || ""
        if (queryText.includes("FROM github_repositories")) {
          return [{ id: "mock-repo-uuid", full_name: "acme/crawlers-monorepo", default_branch: "main" }]
        }
        if (queryText.includes("FROM crawl_stats") || queryText.includes("FROM crawl_items") || queryText.includes("FROM crawl_logs")) {
          return []
        }
        return [{ id: "mock-project-id", name: "Mock Project", zyte_project_id: "855145", github_repository_id: "mock-repo-uuid" }]
      }) as any)

      const result = await ZyteMigrationService.migrateProject("855145", {
        githubRepositoryId: "mock-repo-uuid",
      })

      expect(result.success).toBe(true)
      expect(result.githubRepositoryId).toBe("mock-repo-uuid")
      expect(result.githubRepositoryFullName).toBe("acme/crawlers-monorepo")
    })

    it("creates a brand new GitHub repository and pushes extracted Scrapy code when createNewRepo is requested", async () => {
      vi.spyOn(db, "sql").mockImplementation((async (strings: TemplateStringsArray) => {
        const queryText = strings[0] || ""
        if (queryText.includes("FROM crawl_stats") || queryText.includes("FROM crawl_items") || queryText.includes("FROM crawl_logs")) {
          return []
        }
        return [{ id: "mock-project-id", name: "Mock Project", zyte_project_id: "855145" }]
      }) as any)

      const createRepoSpy = vi.spyOn(appAuth, "createGitHubRepository").mockResolvedValue({
        id: "new-repo-uuid",
        githubId: 998877,
        owner: "aakashdhakal",
        name: "zyte-ecommerce-scrapers",
        fullName: "aakashdhakal/zyte-ecommerce-scrapers",
        defaultBranch: "main",
        htmlUrl: "https://github.com/aakashdhakal/zyte-ecommerce-scrapers",
        cloneUrl: "https://github.com/aakashdhakal/zyte-ecommerce-scrapers.git",
      })

      const pushCodeSpy = vi.spyOn(repoGit, "pushCodeToGitHubRepository").mockResolvedValue({
        success: true,
        commitSha: "abc123commitsha",
      })

      const result = await ZyteMigrationService.migrateProject("855145", {
        createNewRepo: true,
        newRepoName: "zyte-ecommerce-scrapers",
        newRepoPrivate: true,
        githubPat: "ghp_mock_token_123",
      })

      expect(createRepoSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "zyte-ecommerce-scrapers",
          isPrivate: true,
          personalAccessToken: "ghp_mock_token_123",
        })
      )
      expect(result.success).toBe(true)
      expect(result.githubRepositoryId).toBe("new-repo-uuid")
      expect(result.githubRepositoryFullName).toBe("aakashdhakal/zyte-ecommerce-scrapers")
      expect(result.isNewRepoCreated).toBe(true)
      expect(result.repoUrl).toBe("https://github.com/aakashdhakal/zyte-ecommerce-scrapers")
    })

    it("throws clear error if createNewRepo fails and requireGithubRepo is enabled", async () => {
      vi.spyOn(db, "sql").mockImplementation((async () => []) as any)

      vi.spyOn(appAuth, "createGitHubRepository").mockRejectedValue(
        new Error("Repository already exists on GitHub")
      )

      await expect(
        ZyteMigrationService.migrateProject("855145", {
          createNewRepo: true,
          newRepoName: "already-existing-repo",
          requireGithubRepo: true,
        })
      ).resolves.toMatchObject({
        success: false,
        error: expect.stringContaining("Failed to create new GitHub repository: Repository already exists on GitHub"),
      })
    })
  })
})
