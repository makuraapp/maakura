import { db } from "../lib/prisma"

async function runMigration() {
  console.log("=== Running Migration: Crawl Schedules & Run Trigger Types ===")

  // 1. Create crawl_schedules table
  await db.sql`
    CREATE TABLE IF NOT EXISTS crawl_schedules (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      spider_name VARCHAR(255) NOT NULL,
      name VARCHAR(255) NOT NULL,
      cron VARCHAR(128) NOT NULL,
      timezone VARCHAR(64) NOT NULL DEFAULT 'UTC',
      spider_args JSONB NOT NULL DEFAULT '{}'::jsonb,
      max_retries INTEGER NOT NULL DEFAULT 0,
      timeout_seconds INTEGER,
      misfire_policy VARCHAR(32) NOT NULL DEFAULT 'RUN_ONCE',
      enabled BOOLEAN NOT NULL DEFAULT true,
      last_run_at TIMESTAMPTZ,
      next_run_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `
  console.log("✓ Created 'crawl_schedules' table")

  // Indexes on crawl_schedules
  await db.sql`CREATE INDEX IF NOT EXISTS idx_crawl_schedules_project ON crawl_schedules(project_id)`
  await db.sql`CREATE INDEX IF NOT EXISTS idx_crawl_schedules_due ON crawl_schedules(enabled, next_run_at) WHERE enabled = true`
  console.log("✓ Created indexes on 'crawl_schedules'")

  // 2. Add schedule_id and trigger_type to crawl_runs
  await db.sql`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'crawl_runs' AND column_name = 'schedule_id'
      ) THEN
        ALTER TABLE crawl_runs ADD COLUMN schedule_id UUID REFERENCES crawl_schedules(id) ON DELETE SET NULL;
      END IF;

      IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'crawl_runs' AND column_name = 'trigger_type'
      ) THEN
        ALTER TABLE crawl_runs ADD COLUMN trigger_type VARCHAR(32) NOT NULL DEFAULT 'MANUAL';
      END IF;
    END $$;
  `
  console.log("✓ Added 'schedule_id' and 'trigger_type' to crawl_runs")

  // Index on crawl_runs(schedule_id)
  await db.sql`CREATE INDEX IF NOT EXISTS idx_crawl_runs_schedule_id ON crawl_runs(schedule_id)`
  console.log("✓ Created index on crawl_runs(schedule_id)")

  console.log("\n✅ Migration completed successfully!")
}

runMigration().catch((err) => {
  console.error("Migration failed:", err)
  process.exit(1)
})
