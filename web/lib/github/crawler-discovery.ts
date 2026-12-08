import { getGitHubAccessToken } from "./app-auth"
import { db } from "../prisma"

export interface DiscoveredCrawler {
  name: string
  spiderName: string
  path: string
  className?: string
  description?: string
  allowedDomains?: string[]
  startUrls?: string[]
  settingsModule?: string
  assignedProjectId?: string | null
  assignedProjectName?: string | null
}

export interface RepositoryInspectionResult {
  isScrapyProject: boolean
  message?: string
  settingsModule?: string
  projectName?: string
  crawlers: DiscoveredCrawler[]
}

function formatDisplayName(raw: string): string {
  const clean = raw
    .replace(/_spider$/i, "")
    .replace(/Spider$/i, "")
    .replace(/[-_]/g, " ")
    .trim()
  if (clean.length <= 4) return clean.toUpperCase()
  return clean
    .split(" ")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ")
}

function parsePythonStringList(rawBlock: string): string[] {
  const inner = rawBlock.replace(/^[[({]\s*/, "").replace(/\s*[\])}]$/, "")
  return inner
    .split(/[\n,]/)
    .map((item) => item.replace(/['"\s]/g, "").trim())
    .filter((item) => item.length > 0 && !item.startsWith("#"))
}

interface ParsedSpider {
  spiderName: string
  className?: string
  allowedDomains: string[]
  startUrls: string[]
  docstring?: string
}

const IGNORED_PATH_SEGMENTS = new Set([
  "node_modules",
  ".git",
  ".venv",
  "venv",
  "env",
  "site-packages",
  "__pycache__",
  "build",
  "dist",
  ".tox",
  ".pytest_cache",
  "migrations",
  "tests",
  "test",
])

function isIgnoredRepoPath(filePath: string): boolean {
  const parts = filePath.split("/")
  for (let i = 0; i < parts.length - 1; i++) {
    if (IGNORED_PATH_SEGMENTS.has(parts[i].toLowerCase())) {
      return true
    }
  }
  const base = parts[parts.length - 1].toLowerCase()
  return base.startsWith("test_") || base.endsWith("_test.py")
}

function stripPythonComments(code: string): string {
  return code
    .split(/\r?\n/)
    .map((line) => (line.trimStart().startsWith("#") ? "" : line))
    .join("\n")
}

function extractSpidersFromCode(fileContent: string, filePath: string): ParsedSpider[] {
  const spiders: ParsedSpider[] = []

  // Skip files that are clearly items, pipelines, middlewares, settings, or setup scripts
  const baseName = filePath.split("/").pop()?.toLowerCase() || ""
  if (
    baseName === "items.py" ||
    baseName === "pipelines.py" ||
    baseName === "middlewares.py" ||
    baseName === "settings.py" ||
    baseName === "__init__.py" ||
    baseName === "models.py" ||
    baseName === "setup.py" ||
    baseName === "conftest.py"
  ) {
    return []
  }

  const cleanedContent = stripPythonComments(fileContent)

  // Find all top-level Python class definitions (anchored to start of line)
  const classMatches = Array.from(
    cleanedContent.matchAll(/^class\s+([A-Za-z_][A-Za-z0-9_]*)\s*(?:\(([^)]*)\))?\s*:/gm)
  )

  if (classMatches.length > 0) {
    for (let i = 0; i < classMatches.length; i++) {
      const match = classMatches[i]
      const className = match[1]
      const baseClasses = match[2] || ""

      // Skip Item, Pipeline, Middleware, Extension, or Model classes
      if (
        /Item|Pipeline|Middleware|Extension|Model/i.test(className) &&
        !/Spider/i.test(className)
      ) {
        continue
      }

      // Slice the class block until the next top-level class or EOF
      const startIdx = match.index!
      const endIdx = i < classMatches.length - 1 ? classMatches[i + 1].index! : cleanedContent.length
      const classBlock = cleanedContent.slice(startIdx, endIdx)

      // Slice class attributes before the first method definition so local `name = ...`
      // inside `def parse()` doesn't get mistaken for the spider's `name` attribute.
      const firstDefMatch = classBlock.match(/\n[ \t]+(?:async\s+)?def\s+/)
      const classHeaderBlock = firstDefMatch ? classBlock.slice(0, firstDefMatch.index!) : classBlock

      const isSpider =
        /Spider/i.test(baseClasses) ||
        /Spider/i.test(className) ||
        /^[ \t]+name\s*(?::\s*str\s*)?=\s*['"]/m.test(classHeaderBlock) ||
        /^[ \t]+start_urls\s*=/m.test(classHeaderBlock) ||
        /^[ \t]+allowed_domains\s*=/m.test(classHeaderBlock) ||
        /^[ \t]+rules\s*=/m.test(classHeaderBlock) ||
        /\b(?:async\s+)?def\s+(?:parse|start_requests|start)\s*\(/.test(classBlock)

      if (!isSpider) continue

      // In Scrapy, only concrete spiders with an explicit `name = "..."` are runnable.
      // Abstract / base spider classes (e.g. BaseSpider) without `name` must be skipped.
      const nameMatch =
        classHeaderBlock.match(/^[ \t]+name\s*(?::\s*str\s*)?=\s*['"]([^'"]+)['"]/m) ||
        classBlock.match(/^[ \t]{1,8}name\s*(?::\s*str\s*)?=\s*['"]([^'"]+)['"]/m)

      if (!nameMatch || !nameMatch[1]?.trim()) {
        continue
      }

      const spiderName = nameMatch[1].trim()

      // Extract allowed_domains
      let allowedDomains: string[] = []
      const domainsMatch = classBlock.match(/allowed_domains\s*(?::\s*[^=]+)?=\s*(\[[^\]]*\]|\([^)]*\))/)
      if (domainsMatch && domainsMatch[1]) {
        allowedDomains = parsePythonStringList(domainsMatch[1])
      }

      // Extract start_urls
      let startUrls: string[] = []
      const urlsMatch = classBlock.match(/start_urls\s*(?::\s*[^=]+)?=\s*(\[[^\]]*\]|\([^)]*\))/)
      if (urlsMatch && urlsMatch[1]) {
        startUrls = parsePythonStringList(urlsMatch[1])
      } else {
        // Fallback: look for urls = [...] inside start_requests
        const startReqUrlsMatch = classBlock.match(/urls\s*=\s*(\[[^\]]*\]|\([^)]*\))/)
        if (startReqUrlsMatch && startReqUrlsMatch[1]) {
          startUrls = parsePythonStringList(startReqUrlsMatch[1])
        }
      }

      // Extract docstring
      let docstring = ""
      const docMatch = classBlock.match(/:\s*\n\s*(?:"""([\s\S]*?)"""|'''([\s\S]*?)''')/)
      if (docMatch && (docMatch[1] || docMatch[2])) {
        docstring = (docMatch[1] || docMatch[2]).trim()
      }

      spiders.push({
        spiderName,
        className,
        allowedDomains,
        startUrls,
        docstring,
      })
    }
  }

  return spiders
}

/**
 * Inspect a GitHub repository and dynamically detect all Scrapy spiders/crawlers.
 * 
 * Supports:
 * 1. Standard Scrapy project layouts (tutorial/spiders/*.py, scrapy.cfg)
 * 2. Monorepos with nested Scrapy configurations and SPIDER_MODULES in settings.py
 * 3. Custom spider classes and multi-spider modules across any directory
 */
export async function inspectAndDiscoverCrawlers(
  repositoryId: string,
  branch = "main"
): Promise<RepositoryInspectionResult> {
  // 1. Get repository info from DB
  const repos = await db.sql<{
    id: string
    owner: string
    name: string
    full_name: string
    installation_id: string
    default_branch: string
  }>`
    SELECT id, owner, name, full_name, installation_id, default_branch
    FROM github_repositories
    WHERE id = ${repositoryId}::uuid
    LIMIT 1
  `

  if (repos.length === 0) {
    throw new Error(`Repository "${repositoryId}" not found`)
  }

  const repo = repos[0]
  const targetBranch = branch || repo.default_branch || "main"
  const token = await getGitHubAccessToken(repo.installation_id)

  // Get existing assigned crawlers across all projects for this repository
  const assigned = await db.sql<{
    path: string
    spider_name: string
    project_id: string
    project_name: string
  }>`
    SELECT c.path, c.spider_name, c.project_id, p.name as project_name
    FROM crawlers c
    JOIN projects p ON p.id = c.project_id
    WHERE p.github_repository_id = ${repositoryId}::uuid
  `
  const assignedByPath = new Map(assigned.map((a) => [a.path, a]))
  const assignedByName = new Map(assigned.map((a) => [a.spider_name, a]))

  const discoveredList: DiscoveredCrawler[] = []
  let isScrapyProject = false
  let projectName: string | undefined
  let settingsModule: string | undefined

  // -------------------------------------------------------------------------
  // Fetch Full Repository Tree in One Fast Recursive Call
  // -------------------------------------------------------------------------
  const encodedBranch = encodeURIComponent(targetBranch)
  let treeFiles: { path: string; type: string }[] = []
  try {
    const treeRes = await fetch(
      `https://api.github.com/repos/${repo.owner}/${repo.name}/git/trees/${encodedBranch}?recursive=1`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github+json",
          "User-Agent": "Scrapy-Platform-App",
        },
      }
    )

    if (treeRes.ok) {
      const treeData = await treeRes.json()
      if (Array.isArray(treeData.tree)) {
        treeFiles = treeData.tree.filter((f: { path: string; type: string }) => !isIgnoredRepoPath(f.path))
      }
    }
  } catch (err) {
    console.error("Error fetching repository tree from GitHub:", err)
  }

  const fileSet = new Set(treeFiles.filter((f) => f.type === "blob").map((f) => f.path))

  // Track per-directory Scrapy settings so monorepos with multiple scrapy.cfg files
  // associate each spider with its nearest enclosing project settings module.
  const dirSettingsMap = new Map<string, string>()

  const resolveSettingsModuleForPath = (filePath: string): string | undefined => {
    const parts = filePath.split("/")
    for (let i = parts.length - 1; i >= 0; i--) {
      const prefix = parts.slice(0, i).join("/")
      const found = dirSettingsMap.get(prefix)
      if (found) return found
    }
    return settingsModule
  }

  // -------------------------------------------------------------------------
  // Step 1: Scan scrapy.cfg across repository
  // -------------------------------------------------------------------------
  const scrapyCfgFiles = treeFiles.filter((f) => f.type === "blob" && (f.path === "scrapy.cfg" || f.path.endsWith("/scrapy.cfg")))
  for (const cfgFile of scrapyCfgFiles) {
    isScrapyProject = true
    try {
      const cfgRes = await fetch(
        `https://api.github.com/repos/${repo.owner}/${repo.name}/contents/${cfgFile.path}?ref=${encodedBranch}`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: "application/vnd.github.raw+json",
            "User-Agent": "Scrapy-Platform-App",
          },
        }
      )
      if (cfgRes.ok) {
        const cfgText = await cfgRes.text()
        const cfgDir = cfgFile.path.includes("/") ? cfgFile.path.slice(0, cfgFile.path.lastIndexOf("/")) : ""
        const settingsMatch = cfgText.match(/default\s*=\s*([a-zA-Z0-9_.]+)/)
        if (settingsMatch && settingsMatch[1]) {
          const mod = settingsMatch[1].trim()
          dirSettingsMap.set(cfgDir, mod)
          if (!settingsModule) {
            settingsModule = mod
          }
        }

        const projMatch = cfgText.match(/project\s*=\s*([a-zA-Z0-9_-]+)/)
        if (projMatch && projMatch[1] && !projectName) {
          projectName = projMatch[1].trim()
        }
      }
    } catch {}
  }

  // -------------------------------------------------------------------------
  // Step 2: Find all settings.py and parse SPIDER_MODULES & BOT_NAME
  // -------------------------------------------------------------------------
  const settingsFiles = treeFiles.filter(
    (f) => f.type === "blob" && (f.path === "settings.py" || f.path.endsWith("/settings.py"))
  )

  const explicitSpiderModulePaths = new Set<string>()

  for (const sf of settingsFiles) {
    try {
      const sfRes = await fetch(
        `https://api.github.com/repos/${repo.owner}/${repo.name}/contents/${sf.path}?ref=${encodedBranch}`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: "application/vnd.github.raw+json",
            "User-Agent": "Scrapy-Platform-App",
          },
        }
      )
      if (sfRes.ok) {
        const sfContent = await sfRes.text()
        const looksLikeScrapySettings =
          /\b(?:SPIDER_MODULES|NEWSPIDER_MODULE|BOT_NAME|ITEM_PIPELINES|DOWNLOADER_MIDDLEWARES|ROBOTSTXT_OBEY)\b/.test(
            sfContent
          )
        if (!looksLikeScrapySettings) continue

        isScrapyProject = true

        // Extract BOT_NAME
        const botNameMatch = sfContent.match(/BOT_NAME\s*=\s*['"]([^'"]+)['"]/)
        if (botNameMatch && botNameMatch[1] && !projectName) {
          projectName = botNameMatch[1].trim()
        }

        // Infer settings module for this directory if not already found from scrapy.cfg
        const modParts = sf.path.replace(/\.py$/, "").split("/")
        const inferredMod =
          modParts.length > 2 && modParts[0] === modParts[1]
            ? modParts.slice(1).join(".")
            : modParts.join(".")
        const sfParentDir = modParts.length > 1 ? modParts.slice(0, -1).join("/") : ""
        if (!dirSettingsMap.has(sfParentDir)) {
          dirSettingsMap.set(sfParentDir, inferredMod)
        }
        if (!settingsModule) {
          settingsModule = inferredMod
        }

        // Extract SPIDER_MODULES = [ ... ]
        const spiderModulesMatch = sfContent.match(/SPIDER_MODULES\s*=\s*\[([\s\S]*?)\]/)
        if (spiderModulesMatch && spiderModulesMatch[1]) {
          const rawEntries = spiderModulesMatch[1]
            .split(",")
            .map((item) => item.replace(/['"\s]/g, "").trim())
            .filter(Boolean)

          for (const entry of rawEntries) {
            const convertedPath = entry.replace(/\./g, "/") + ".py"
            if (fileSet.has(convertedPath)) {
              explicitSpiderModulePaths.add(convertedPath)
            } else if (fileSet.has(entry.replace(/\./g, "/") + "/__init__.py")) {
              explicitSpiderModulePaths.add(entry.replace(/\./g, "/") + "/__init__.py")
            } else {
              // Module directory prefix (e.g. tutorial/spiders/)
              const dirPrefix = entry.replace(/\./g, "/") + "/"
              for (const f of treeFiles) {
                if (
                  f.type === "blob" &&
                  (f.path.startsWith(dirPrefix) || f.path.includes("/" + dirPrefix)) &&
                  f.path.endsWith(".py") &&
                  !f.path.endsWith("__init__.py")
                ) {
                  explicitSpiderModulePaths.add(f.path)
                }
              }
            }
          }
        }
      }
    } catch {}
  }

  // -------------------------------------------------------------------------
  // Step 3: Collect All Candidate Spider Files
  // -------------------------------------------------------------------------
  const candidatePaths = new Set<string>(explicitSpiderModulePaths)

  const allPythonFiles = treeFiles.filter(
    (f) =>
      f.type === "blob" &&
      f.path.endsWith(".py") &&
      !f.path.endsWith("__init__.py") &&
      !f.path.endsWith("settings.py") &&
      !f.path.endsWith("items.py") &&
      !f.path.endsWith("pipelines.py") &&
      !f.path.endsWith("middlewares.py") &&
      !f.path.endsWith("models.py") &&
      !f.path.endsWith("setup.py") &&
      !f.path.endsWith("conftest.py")
  )

  for (const f of allPythonFiles) {
    const pathLower = f.path.toLowerCase()
    if (
      pathLower.includes("/spiders/") ||
      pathLower.startsWith("spiders/") ||
      pathLower.endsWith("spider.py") ||
      pathLower.endsWith("_spider.py") ||
      pathLower.includes("/crawlers/") ||
      pathLower.startsWith("crawlers/") ||
      pathLower.includes("/sources/") ||
      pathLower.startsWith("sources/")
    ) {
      candidatePaths.add(f.path)
    }
  }

  // If repo has fewer than 60 python files, inspect all of them for Scrapy Spiders
  if (allPythonFiles.length <= 60) {
    for (const f of allPythonFiles) {
      candidatePaths.add(f.path)
    }
  }

  // -------------------------------------------------------------------------
  // Step 4: Parse each candidate spider file in parallel batches
  // -------------------------------------------------------------------------
  const candidateArray = Array.from(candidatePaths)
  const seenSpiders = new Set<string>()
  const BATCH_SIZE = 8

  for (let i = 0; i < candidateArray.length; i += BATCH_SIZE) {
    const batch = candidateArray.slice(i, i + BATCH_SIZE)
    const results = await Promise.all(
      batch.map(async (filePath) => {
        try {
          const fileRes = await fetch(
            `https://api.github.com/repos/${repo.owner}/${repo.name}/contents/${filePath}?ref=${encodedBranch}`,
            {
              headers: {
                Authorization: `Bearer ${token}`,
                Accept: "application/vnd.github.raw+json",
                "User-Agent": "Scrapy-Platform-App",
              },
            }
          )
          if (!fileRes.ok) return null
          const fileContent = await fileRes.text()
          return { filePath, extractedSpiders: extractSpidersFromCode(fileContent, filePath) }
        } catch (e) {
          console.warn(`Failed to inspect file ${filePath}:`, e)
          return null
        }
      })
    )

    for (const item of results) {
      if (!item) continue
      const { filePath, extractedSpiders } = item
      const resolvedSettingsMod = resolveSettingsModuleForPath(filePath)

      for (const spider of extractedSpiders) {
        const dedupeKey = `${spider.spiderName}::${filePath}`
        if (seenSpiders.has(dedupeKey)) continue
        seenSpiders.add(dedupeKey)

        isScrapyProject = true

        const assignment = assignedByPath.get(filePath) || assignedByName.get(spider.spiderName)
        const displayName = formatDisplayName(spider.spiderName)

        let description = spider.docstring
        if (!description && spider.allowedDomains.length > 0) {
          description = `Target: ${spider.allowedDomains.join(", ")}`
        } else if (!description && spider.startUrls.length > 0) {
          description = `Start URL: ${spider.startUrls[0]}`
        }

        discoveredList.push({
          name: displayName,
          spiderName: spider.spiderName,
          className: spider.className,
          path: filePath,
          description: description || undefined,
          allowedDomains: spider.allowedDomains.length > 0 ? spider.allowedDomains : undefined,
          startUrls: spider.startUrls.length > 0 ? spider.startUrls : undefined,
          settingsModule: resolvedSettingsMod || undefined,
          assignedProjectId: assignment ? assignment.project_id : null,
          assignedProjectName: assignment ? assignment.project_name : null,
        })
      }
    }
  }

  return {
    isScrapyProject: isScrapyProject || discoveredList.length > 0,
    projectName: projectName || repo.name,
    settingsModule,
    crawlers: discoveredList,
  }
}

export const discoverCrawlersInRepository = inspectAndDiscoverCrawlers
