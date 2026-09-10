import { db } from "../lib/prisma"

async function migrate() {
  console.log("Migrating database for CI/CD GitHub deployments & tokens...")

  // 1. Projects table enhancements
  await db.sql`
    ALTER TABLE projects
    ADD COLUMN IF NOT EXISTS repository_url VARCHAR(1024),
    ADD COLUMN IF NOT EXISTS repository_provider VARCHAR(64),
    ADD COLUMN IF NOT EXISTS repository_owner VARCHAR(255),
    ADD COLUMN IF NOT EXISTS repository_name VARCHAR(255),
    ADD COLUMN IF NOT EXISTS deploy_token_hash VARCHAR(255),
    ADD COLUMN IF NOT EXISTS deploy_token_prefix VARCHAR(32),
    ADD COLUMN IF NOT EXISTS deploy_token_created_at TIMESTAMPTZ
  `

  // 2. Deployments table enhancements
  await db.sql`
    ALTER TABLE deployments
    ADD COLUMN IF NOT EXISTS git_branch VARCHAR(128),
    ADD COLUMN IF NOT EXISTS status VARCHAR(64) NOT NULL DEFAULT 'READY',
    ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'
  `

  console.log("✓ Database migration for CI/CD automatic deployment successfully applied!")
  process.exit(0)
}

migrate().catch((err) => {
  console.error("Migration error:", err)
  process.exit(1)
})
