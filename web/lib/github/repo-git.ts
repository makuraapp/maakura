import { execFile } from "child_process"
import { promisify } from "util"
import fs from "fs/promises"
import path from "path"

const execFileAsync = promisify(execFile)

export interface PushCodeOptions {
  localCodeDir: string
  repoFullName: string // e.g. "octocat/hello-world"
  token: string // PAT or GitHub App installation access token
  branch?: string // default "main"
  commitMessage?: string
  projectName?: string
  spiders?: string[]
}

export interface PushCodeResult {
  success: boolean
  commitSha?: string
  error?: string
}

/**
 * Initialize a local git repository in localCodeDir, commit all extracted Scrapy project
 * files (including auto-generated .gitignore and README.md if missing), and push
 * to GitHub using token-based HTTPS authentication.
 *
 * Security: The authentication token is never committed to git config and is masked in all errors.
 */
export async function pushCodeToGitHubRepository(options: PushCodeOptions): Promise<PushCodeResult> {
  const { localCodeDir, repoFullName, token, branch = "main" } = options

  if (!token || !token.trim()) {
    return {
      success: false,
      error: "Authentication token is required to push code to GitHub repository.",
    }
  }

  // 1. Verify that the local code directory exists
  try {
    const stat = await fs.stat(localCodeDir)
    if (!stat.isDirectory()) {
      return { success: false, error: `Local code path is not a directory: ${localCodeDir}` }
    }
  } catch (err: any) {
    return { success: false, error: `Code directory does not exist: ${err.message}` }
  }

  // 2. Ensure a .gitignore file exists in the directory
  const gitignorePath = path.join(localCodeDir, ".gitignore")
  try {
    await fs.access(gitignorePath)
  } catch {
    const defaultGitignore = [
      "# Byte-compiled / optimized / DLL files",
      "__pycache__/",
      "*.py[cod]",
      "*$py.class",
      "",
      "# C extensions",
      "*.so",
      "",
      "# Distribution / packaging",
      ".Python",
      "build/",
      "develop-eggs/",
      "dist/",
      "downloads/",
      "eggs/",
      ".eggs/",
      "lib/",
      "lib64/",
      "parts/",
      "sdist/",
      "var/",
      "wheels/",
      "*.egg-info/",
      ".installed.cfg",
      "*.egg",
      "",
      "# Virtual environments",
      ".env",
      ".venv",
      "env/",
      "venv/",
      "ENV/",
      "",
      "# Testing & IDE",
      ".pytest_cache/",
      ".coverage",
      "htmlcov/",
      ".vscode/",
      ".idea/",
      ".DS_Store",
      "Thumbs.db",
      "",
    ].join("\n")
    try {
      await fs.writeFile(gitignorePath, defaultGitignore, "utf-8")
    } catch {}
  }

  // 3. Ensure a README.md exists
  const readmePath = path.join(localCodeDir, "README.md")
  try {
    await fs.access(readmePath)
  } catch {
    const pName = options.projectName || path.basename(localCodeDir)
    const spidersList =
      options.spiders && options.spiders.length > 0
        ? options.spiders.map((s) => `- \`${s}\``).join("\n")
        : "- (spiders detected in project)"
    const defaultReadme = [
      `# ${pName}`,
      "",
      "Scrapy spider project migrated from Zyte Scrapy Cloud to Maakura Platform.",
      "",
      "## Available Spiders",
      spidersList,
      "",
      "## Running Spiders Locally",
      "```bash",
      "# Install dependencies",
      "pip install -r requirements.txt",
      "",
      "# List spiders",
      "scrapy list",
      "",
      "# Run spider",
      "scrapy crawl <spider_name>",
      "```",
      "",
      "## Deploying to Maakura",
      "This project is connected to Maakura Scrapy Platform. Pushing changes to this repository automatically triggers crawler container builds and autonomous scheduling.",
      "",
    ].join("\n")
    try {
      await fs.writeFile(readmePath, defaultReadme, "utf-8")
    } catch {}
  }

  // Helper to run git commands in localCodeDir
  const runGit = async (args: string[]) => {
    return await execFileAsync("git", args, {
      cwd: localCodeDir,
      timeout: 45000,
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: "0",
      },
    })
  }

  const cleanTokenInError = (msg: string) => {
    let cleaned = msg
    if (token) {
      cleaned = cleaned.replace(new RegExp(token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"), "***")
    }
    return cleaned
  }

  try {
    // 4. Initialize Git repository if needed
    const gitDir = path.join(localCodeDir, ".git")
    let hasGit = false
    try {
      const s = await fs.stat(gitDir)
      hasGit = s.isDirectory()
    } catch {}

    if (!hasGit) {
      await runGit(["init"])
    }

    // Configure user identity locally if not set
    try {
      await runGit(["config", "user.name", "Maakura Migration"])
      await runGit(["config", "user.email", "migration@maakura.local"])
    } catch {}

    // Checkout / create target branch (e.g. main)
    await runGit(["checkout", "-B", branch])

    // Stage all files
    await runGit(["add", "-A"])

    // Check if there are changes to commit
    const status = await runGit(["status", "--porcelain"])
    if (status.stdout.trim().length > 0) {
      const commitMsg =
        options.commitMessage ||
        `Initial Scrapy code migration from Zyte Cloud (${options.projectName || "project"})`
      await runGit(["commit", "-m", commitMsg])
    }

    // Resolve HEAD commit SHA
    const revResult = await runGit(["rev-parse", "HEAD"])
    const commitSha = revResult.stdout.trim()

    // Configure origin remote with clean public URL (never write token to disk)
    try {
      await runGit(["remote", "remove", "origin"])
    } catch {}
    await runGit(["remote", "add", "origin", `https://github.com/${repoFullName}.git`])

    // Push using authenticated HTTPS URL
    const pushAuthUrl = `https://${encodeURIComponent(token.trim())}@github.com/${repoFullName}.git`
    await runGit(["push", pushAuthUrl, `${branch}:${branch}`, "--force"])

    return {
      success: true,
      commitSha,
    }
  } catch (err: any) {
    const safeError = cleanTokenInError(err.message || String(err))
    console.error("Failed to push code to GitHub repository:", safeError)
    return {
      success: false,
      error: safeError,
    }
  }
}
