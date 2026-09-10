import { db } from "../prisma"

export interface AffectedCrawlerTarget {
  crawlerId: string
  crawlerName: string
  spiderName: string
  crawlerPath: string
  projectId: string
  projectName: string
  projectAutoDeploy: boolean
}

export interface DiffAnalysisResult {
  affectedAll: boolean
  affectedCrawlerPaths: string[]
  ignoredFiles: string[]
  targets: AffectedCrawlerTarget[]
}

/**
 * Pure function: Analyze a list of changed files to determine affected crawler paths
 */
export function getAffectedCrawlerPaths(changedFiles: string[]): {
  affectedAll: boolean
  affectedCrawlerPaths: string[]
  ignoredFiles: string[]
} {
  const affectedPaths = new Set<string>()
  let affectedAll = false
  const ignored: string[] = []

  for (const rawPath of changedFiles) {
    const filePath = rawPath.replace(/\\/g, "/").trim()
    if (!filePath) continue

    // 1. Ignored files (documentation, git configs, etc.)
    if (
      filePath.startsWith("docs/") ||
      filePath === "README.md" ||
      filePath.startsWith(".github/") ||
      filePath === ".gitignore" ||
      filePath === "LICENSE"
    ) {
      ignored.push(filePath)
      continue
    }

    // 2. Monorepo layout: `crawlers/<name>/*` (items, spiders, etc. under a crawler folder belong only to that crawler)
    if (filePath.startsWith("crawlers/")) {
      const parts = filePath.split("/")
      if (parts.length >= 2) {
        const crawlerDir = parts[1] // e.g. "bbc", "daraz"
        affectedPaths.add(`crawlers/${crawlerDir}`)
        continue
      }
    }

    // 3. Standard Scrapy layout: `spiders/*.py` or `<module>/spiders/*.py`
    if (filePath.includes("/spiders/") || filePath.startsWith("spiders/")) {
      affectedPaths.add(filePath)
      continue
    }

    // 4. Global triggers (shared core code, root scrapy.cfg, root dependencies, shared pipelines)
    if (
      filePath.startsWith("core/") ||
      filePath === "scrapy.cfg" ||
      filePath.endsWith("settings.py") ||
      filePath.endsWith("items.py") ||
      filePath.endsWith("pipelines.py") ||
      filePath.endsWith("middlewares.py") ||
      filePath === "requirements.txt" ||
      filePath === "Dockerfile" ||
      filePath === "pyproject.toml" ||
      filePath === "setup.py" ||
      filePath === "Pipfile"
    ) {
      affectedAll = true
      continue
    }

    // Any other unmatched source code in standard project triggers rebuild
    affectedAll = true
  }

  return {
    affectedAll,
    affectedCrawlerPaths: Array.from(affectedPaths),
    ignoredFiles: ignored,
  }
}

/**
 * Determine which database crawlers & projects are affected by a push commit
 */
export async function getAffectedCrawlersForRepository(
  repositoryId: string,
  changedFiles: string[]
): Promise<DiffAnalysisResult> {
  const { affectedAll, affectedCrawlerPaths, ignoredFiles } = getAffectedCrawlerPaths(changedFiles)

  // Query all crawlers belonging to projects attached to this repository
  const rows = await db.sql<{
    crawler_id: string
    crawler_name: string
    spider_name: string
    crawler_path: string
    project_id: string
    project_name: string
    project_auto_deploy: boolean
    crawler_enabled: boolean
  }>`
    SELECT
      c.id as crawler_id,
      c.name as crawler_name,
      c.spider_name as spider_name,
      c.path as crawler_path,
      p.id as project_id,
      p.name as project_name,
      p.auto_deploy as project_auto_deploy,
      c.enabled as crawler_enabled
    FROM crawlers c
    JOIN projects p ON p.id = c.project_id
    WHERE p.github_repository_id = ${repositoryId}::uuid
      AND c.enabled = true
  `

  let matchingTargets: AffectedCrawlerTarget[] = []

  if (affectedAll) {
    // All enabled crawlers for this repo are affected
    matchingTargets = rows.map((r) => ({
      crawlerId: r.crawler_id,
      crawlerName: r.crawler_name,
      spiderName: r.spider_name,
      crawlerPath: r.crawler_path,
      projectId: r.project_id,
      projectName: r.project_name,
      projectAutoDeploy: r.project_auto_deploy,
    }))
  } else {
    // Check path or spider file matches
    matchingTargets = rows
      .filter((r) => {
        return affectedCrawlerPaths.some((changedPath) => {
          // Direct match e.g. "crawlers/bbc" === "crawlers/bbc"
          if (r.crawler_path === changedPath) return true
          // Spider file match e.g. r.crawler_path "tutorial/spiders/quotes.py:quotes" startsWith "tutorial/spiders/quotes.py"
          if (r.crawler_path.startsWith(changedPath)) return true
          // Or changedPath startsWith crawler_path
          if (changedPath.startsWith(r.crawler_path)) return true
          return false
        })
      })
      .map((r) => ({
        crawlerId: r.crawler_id,
        crawlerName: r.crawler_name,
        spiderName: r.spider_name,
        crawlerPath: r.crawler_path,
        projectId: r.project_id,
        projectName: r.project_name,
        projectAutoDeploy: r.project_auto_deploy,
      }))
  }

  return {
    affectedAll,
    affectedCrawlerPaths,
    ignoredFiles,
    targets: matchingTargets,
  }
}
