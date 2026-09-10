import { getInstallationAccessToken } from "./app-auth"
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

function extractSpidersFromCode(fileContent: string, filePath: string): ParsedSpider[] {
  const spiders: ParsedSpider[] = []

  // Skip files that are clearly items, pipelines, middlewares, or settings
  if (
    filePath.endsWith("items.py") ||
    filePath.endsWith("pipelines.py") ||
    filePath.endsWith("middlewares.py") ||
    filePath.endsWith("settings.py") ||
    filePath.endsWith("__init__.py") ||
    filePath.endsWith("models.py")
  ) {
    return []
  }

  // Find all Python class definitions
  const classMatches = Array.from(fileContent.matchAll(/class\s+([A-Za-z0-9_]+)\s*(?:\(([^)]*)\))?\s*:/g))

  if (classMatches.length > 0) {
    for (let i = 0; i < classMatches.length; i++) {
      const match = classMatches[i]
      const className = match[1]
      const baseClasses = match[2] || ""

      // Skip Item, Pipeline, Middleware, or Extension classes
      if (
        /Item|Pipeline|Middleware|Extension|Model/i.test(className) &&
        !/Spider/i.test(className)
      ) {
        continue
      }

      // Slice the class block until the next class or EOF
      const startIdx = match.index!
      const endIdx = i < classMatches.length - 1 ? classMatches[i + 1].index! : fileContent.length
      const classBlock = fileContent.slice(startIdx, endIdx)

      const isSpider =
        /Spider/i.test(baseClasses) ||
        /Spider/i.test(className) ||
        /name\s*(?::\s*str\s*)?=\s*['"]/.test(classBlock) ||
        /start_urls\s*=/.test(classBlock) ||
        /allowed_domains\s*=/.test(classBlock) ||
        /def\s+parse\s*\(/.test(classBlock)

      if (!isSpider) continue

      // Extract spider name
      let spiderName = ""
      const nameMatch = classBlock.match(/name\s*(?::\s*str\s*)?=\s*['"]([^'"]+)['"]/)
      if (nameMatch && nameMatch[1]) {
        spiderName = nameMatch[1].trim()
      } else {
        // Derive from class name (e.g. QuotesSpider -> quotes)
        spiderName = className
          .replace(/_spider$/i, "")
          .replace(/Spider$/i, "")
          .toLowerCase()
      }

      if (!spiderName) continue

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

  // If no classes matched, but file is a standalone spider script with name = "..."
  if (spiders.length === 0) {
    const nameMatch = fileContent.match(/name\s*(?::\s*str\s*)?=\s*['"]([^'"]+)['"]/)
    const hasSpiderSignals =
      /scrapy\./.test(fileContent) ||
      /allowed_domains/.test(fileContent) ||
      /start_urls/.test(fileContent) ||
      /def\s+parse\s*\(/.test(fileContent)

    if (nameMatch && nameMatch[1] && hasSpiderSignals) {
      let allowedDomains: string[] = []
      const domainsMatch = fileContent.match(/allowed_domains\s*(?::\s*[^=]+)?=\s*(\[[^\]]*\]|\([^)]*\))/)
      if (domainsMatch && domainsMatch[1]) {
        allowedDomains = parsePythonStringList(domainsMatch[1])
      }

      let startUrls: string[] = []
      const urlsMatch = fileContent.match(/start_urls\s*(?::\s*[^=]+)?=\s*(\[[^\]]*\]|\([^)]*\))/)
      if (urlsMatch && urlsMatch[1]) {
        startUrls = parsePythonStringList(urlsMatch[1])
      }

      spiders.push({
        spiderName: nameMatch[1].trim(),
        allowedDomains,
        startUrls,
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
  const token = await getInstallationAccessToken(repo.installation_id)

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
  let treeFiles: { path: string; type: string }[] = []
  try {
    const treeRes = await fetch(
      `https://api.github.com/repos/${repo.owner}/${repo.name}/git/trees/${targetBranch}?recursive=1`,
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
        treeFiles = treeData.tree
      }
    }
  } catch (err) {
    console.error("Error fetching repository tree from GitHub:", err)
  }

  const fileSet = new Set(treeFiles.filter((f) => f.type === "blob").map((f) => f.path))

  // -------------------------------------------------------------------------
  // Step 1: Scan scrapy.cfg across repository
  // -------------------------------------------------------------------------
  const scrapyCfgFiles = treeFiles.filter((f) => f.type === "blob" && (f.path === "scrapy.cfg" || f.path.endsWith("/scrapy.cfg")))
  for (const cfgFile of scrapyCfgFiles) {
    isScrapyProject = true
    try {
      const cfgRes = await fetch(
        `https://api.github.com/repos/${repo.owner}/${repo.name}/contents/${cfgFile.path}?ref=${targetBranch}`,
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
        const settingsMatch = cfgText.match(/default\s*=\s*([a-zA-Z0-9_.]+)/)
        if (settingsMatch && settingsMatch[1] && !settingsModule) {
          settingsModule = settingsMatch[1].trim()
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
    isScrapyProject = true
    try {
      const sfRes = await fetch(
        `https://api.github.com/repos/${repo.owner}/${repo.name}/contents/${sf.path}?ref=${targetBranch}`,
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

        // Extract BOT_NAME
        const botNameMatch = sfContent.match(/BOT_NAME\s*=\s*['"]([^'"]+)['"]/)
        if (botNameMatch && botNameMatch[1] && !projectName) {
          projectName = botNameMatch[1].trim()
        }

        // Infer settings module if not already found from scrapy.cfg
        if (!settingsModule) {
          const modParts = sf.path.replace(/\.py$/, "").split("/")
          if (modParts.length > 2 && modParts[0] === modParts[1]) {
            settingsModule = modParts.slice(1).join(".")
          } else {
            settingsModule = modParts.join(".")
          }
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
      !f.path.includes("tests/") &&
      !f.path.includes("test_")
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
  // Step 4: Parse each candidate spider file accurately
  // -------------------------------------------------------------------------
  for (const filePath of candidatePaths) {
    try {
      const fileRes = await fetch(
        `https://api.github.com/repos/${repo.owner}/${repo.name}/contents/${filePath}?ref=${targetBranch}`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: "application/vnd.github.raw+json",
            "User-Agent": "Scrapy-Platform-App",
          },
        }
      )

      if (fileRes.ok) {
        const fileContent = await fileRes.text()
        const extractedSpiders = extractSpidersFromCode(fileContent, filePath)

        for (const spider of extractedSpiders) {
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
            settingsModule: settingsModule || undefined,
            assignedProjectId: assignment ? assignment.project_id : null,
            assignedProjectName: assignment ? assignment.project_name : null,
          })
        }
      }
    } catch (e) {
      console.warn(`Failed to inspect file ${filePath}:`, e)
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
