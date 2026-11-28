CREATE INDEX IF NOT EXISTS "crawl_runs_project_id_created_at_idx" ON "crawl_runs"("project_id", "created_at" DESC);
