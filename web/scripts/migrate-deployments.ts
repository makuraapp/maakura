import { db } from "../lib/prisma"

async function migrate() {
  console.log("Starting deployments table schema migration...")

  try {
    await db.sql`
      ALTER TABLE deployments
      ADD COLUMN IF NOT EXISTS error TEXT,
      ADD COLUMN IF NOT EXISTS build_started_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS build_finished_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();
    `
    console.log("Added error, build_started_at, build_finished_at, updated_at columns to deployments table.")

    await db.sql`
      CREATE INDEX IF NOT EXISTS idx_deployments_project_status ON deployments (project_id, status);
      CREATE INDEX IF NOT EXISTS idx_deployments_project_created ON deployments (project_id, created_at DESC);
    `
    console.log("Created indexes on deployments table.")

    console.log("Deployments table schema migration completed successfully!")
  } catch (error) {
    console.error("Migration failed:", error)
    process.exit(1)
  }
}

migrate()
