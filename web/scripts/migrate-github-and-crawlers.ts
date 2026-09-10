import { db } from "../lib/prisma"

async function runMigration() {
  console.log("=== Running Database Migration for GitHub App, Crawlers & System Settings ===")

  // 1. System Settings Table (Stores GitHub App credentials and Container Registry settings from UI)
  console.log("[1/5] Creating system_settings table...")
  await db.sql`
    CREATE TABLE IF NOT EXISTS system_settings (
      key VARCHAR(255) PRIMARY KEY,
      value TEXT NOT NULL,
      is_secret BOOLEAN NOT NULL DEFAULT false,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `

  // 2. GitHub Repositories Table
  console.log("[2/5] Creating github_repositories table...")
  await db.sql`
    CREATE TABLE IF NOT EXISTS github_repositories (
      id UUID PRIMARY KEY,
      github_id BIGINT UNIQUE NOT NULL,
      owner VARCHAR(255) NOT NULL,
      name VARCHAR(255) NOT NULL,
      full_name VARCHAR(512) NOT NULL,
      default_branch VARCHAR(128) NOT NULL DEFAULT 'main',
      installation_id BIGINT NOT NULL,
      private BOOLEAN NOT NULL DEFAULT false,
      html_url VARCHAR(1024),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `

  // 3. Update Projects Table
  console.log("[3/5] Updating projects table with github_repository_id, branch, auto_deploy...")
  await db.sql`
    ALTER TABLE projects
    ADD COLUMN IF NOT EXISTS github_repository_id UUID REFERENCES github_repositories(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS branch VARCHAR(128) NOT NULL DEFAULT 'main',
    ADD COLUMN IF NOT EXISTS auto_deploy BOOLEAN NOT NULL DEFAULT true
  `

  // 4. Crawlers Table (maps individual crawlers from the monorepo to platform Projects)
  console.log("[4/5] Creating crawlers table...")
  await db.sql`
    CREATE TABLE IF NOT EXISTS crawlers (
      id UUID PRIMARY KEY,
      project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      name VARCHAR(255) NOT NULL,
      spider_name VARCHAR(255) NOT NULL,
      path VARCHAR(512) NOT NULL,
      enabled BOOLEAN NOT NULL DEFAULT true,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT uq_crawlers_project_path UNIQUE (project_id, path),
      CONSTRAINT uq_crawlers_project_spider UNIQUE (project_id, spider_name)
    )
  `

  // 5. Update Deployments Table
  console.log("[5/5] Updating deployments table with crawler_id, build_logs...")
  await db.sql`
    ALTER TABLE deployments
    ADD COLUMN IF NOT EXISTS crawler_id UUID REFERENCES crawlers(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS build_logs TEXT
  `

  console.log("\n=======================================================")
  console.log("✅ DATABASE MIGRATION APPLIED SUCCESSFULLY!")
  console.log("=======================================================\n")
  process.exit(0)
}

runMigration().catch((err) => {
  console.error("Migration failed:", err)
  process.exit(1)
})
