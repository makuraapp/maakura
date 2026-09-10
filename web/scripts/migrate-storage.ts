import { db } from "../lib/prisma"

async function runMigration() {
  console.log("=== Running Migration: Storages, Project Default Storage & CrawlRun Output Metadata ===")

  // 1. Create storages table
  await db.sql`
    CREATE TABLE IF NOT EXISTS storages (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      name VARCHAR(255) NOT NULL,
      type VARCHAR(64) NOT NULL,
      config JSONB NOT NULL DEFAULT '{}'::jsonb,
      credentials JSONB,
      enabled BOOLEAN NOT NULL DEFAULT true,
      is_default BOOLEAN NOT NULL DEFAULT false,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `
  console.log("✓ Created 'storages' table")

  // Indexes on storages
  await db.sql`CREATE INDEX IF NOT EXISTS idx_storages_project_id ON storages(project_id)`

  // 2. Add default_storage_id to projects
  await db.sql`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'projects' AND column_name = 'default_storage_id'
      ) THEN
        ALTER TABLE projects ADD COLUMN default_storage_id UUID REFERENCES storages(id) ON DELETE SET NULL;
      END IF;
    END $$;
  `
  console.log("✓ Added 'default_storage_id' to projects")

  // 3. Add storage and output metadata columns to crawl_runs
  await db.sql`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'crawl_runs' AND column_name = 'storage_id'
      ) THEN
        ALTER TABLE crawl_runs ADD COLUMN storage_id UUID REFERENCES storages(id) ON DELETE SET NULL;
      END IF;

      IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'crawl_runs' AND column_name = 'output_format'
      ) THEN
        ALTER TABLE crawl_runs ADD COLUMN output_format VARCHAR(32);
      END IF;

      IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'crawl_runs' AND column_name = 'output_location'
      ) THEN
        ALTER TABLE crawl_runs ADD COLUMN output_location VARCHAR(1024);
      END IF;

      IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'crawl_runs' AND column_name = 'output_size_bytes'
      ) THEN
        ALTER TABLE crawl_runs ADD COLUMN output_size_bytes BIGINT;
      END IF;

      IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'crawl_runs' AND column_name = 'item_count'
      ) THEN
        ALTER TABLE crawl_runs ADD COLUMN item_count INTEGER NOT NULL DEFAULT 0;
      END IF;
    END $$;
  `
  console.log("✓ Added storage and output columns to crawl_runs")

  // 4. Index on crawl_items(run_id, id) for high performance batch pagination
  await db.sql`CREATE INDEX IF NOT EXISTS idx_crawl_items_run_id_id ON crawl_items(run_id, id)`
  console.log("✓ Created composite index on crawl_items(run_id, id)")

  console.log("\n✅ Migration completed successfully!")
}

runMigration().catch((err) => {
  console.error("Migration failed:", err)
  process.exit(1)
})
