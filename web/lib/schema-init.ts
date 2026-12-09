import pg from "pg"
import bcrypt from "bcryptjs"
import { randomUUID } from "crypto"

const globalForSchema = globalThis as unknown as {
  __maakuraSchemaInitialized?: boolean
  __maakuraSchemaInitPromise?: Promise<void> | null
  __maakuraWorkspaceSeeded?: boolean
  __maakuraWorkspacePromise?: Promise<void> | null
}

export function isDbReady(): boolean {
  return Boolean(globalForSchema.__maakuraSchemaInitialized && globalForSchema.__maakuraWorkspaceSeeded)
}

export async function ensureDatabaseSchema(pool: pg.Pool): Promise<void> {
  if (globalForSchema.__maakuraSchemaInitialized) return
  if (globalForSchema.__maakuraSchemaInitPromise) return globalForSchema.__maakuraSchemaInitPromise

  globalForSchema.__maakuraSchemaInitPromise = (async () => {
    const client = await pool.connect()
    try {
      // 0. Extensions
      await client.query(`
        CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
        CREATE EXTENSION IF NOT EXISTS "pgcrypto";
      `)

      // 1. Users Table
      await client.query(`
        CREATE TABLE IF NOT EXISTS users (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          name VARCHAR(255) NOT NULL,
          email VARCHAR(255) UNIQUE NOT NULL,
          password_hash VARCHAR(255) NOT NULL,
          role VARCHAR(50) NOT NULL DEFAULT 'member',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE UNIQUE INDEX IF NOT EXISTS uq_users_email ON users (email);
      `)

      // 2. System Settings Table
      await client.query(`
        CREATE TABLE IF NOT EXISTS system_settings (
          key VARCHAR(255) PRIMARY KEY,
          value TEXT NOT NULL,
          is_secret BOOLEAN NOT NULL DEFAULT false,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `)

      // 3. GitHub Installations Table
      await client.query(`
        CREATE TABLE IF NOT EXISTS github_installations (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          installation_id BIGINT UNIQUE NOT NULL,
          account_login VARCHAR(255) NOT NULL,
          account_type VARCHAR(64) NOT NULL,
          account_avatar_url VARCHAR(1024),
          repository_selection VARCHAR(64) NOT NULL DEFAULT 'selected',
          permissions JSONB NOT NULL DEFAULT '{}',
          events JSONB NOT NULL DEFAULT '[]',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE UNIQUE INDEX IF NOT EXISTS uq_github_installations_installation_id ON github_installations (installation_id);
      `)

      // 4. GitHub Repositories Table
      await client.query(`
        CREATE TABLE IF NOT EXISTS github_repositories (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          github_id BIGINT UNIQUE,
          installation_id BIGINT,
          owner VARCHAR(255) NOT NULL,
          name VARCHAR(255) NOT NULL,
          full_name VARCHAR(512) NOT NULL,
          default_branch VARCHAR(128) NOT NULL DEFAULT 'main',
          private BOOLEAN NOT NULL DEFAULT false,
          html_url VARCHAR(1024),
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE UNIQUE INDEX IF NOT EXISTS uq_github_repositories_github_id ON github_repositories (github_id);
      `)

      // 5. Projects Table
      await client.query(`
        CREATE TABLE IF NOT EXISTS projects (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          name VARCHAR(255) UNIQUE NOT NULL,
          description TEXT,
          github_repository_id UUID REFERENCES github_repositories(id) ON DELETE SET NULL,
          provider VARCHAR(64) NOT NULL DEFAULT 'github',
          zyte_project_id VARCHAR(128),
          branch VARCHAR(128) NOT NULL DEFAULT 'main',
          auto_deploy BOOLEAN NOT NULL DEFAULT true,
          default_storage_id UUID,
          repository_url VARCHAR(1024),
          repository_provider VARCHAR(64),
          repository_owner VARCHAR(255),
          repository_name VARCHAR(255),
          deploy_token_hash VARCHAR(255),
          deploy_token_prefix VARCHAR(32),
          deploy_token_created_at TIMESTAMPTZ,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE UNIQUE INDEX IF NOT EXISTS uq_projects_name ON projects (name);
      `)

      // 6. Crawlers Table
      await client.query(`
        CREATE TABLE IF NOT EXISTS crawlers (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
          name VARCHAR(255) NOT NULL,
          spider_name VARCHAR(255) NOT NULL,
          path VARCHAR(1024) NOT NULL,
          enabled BOOLEAN NOT NULL DEFAULT true,
          default_export_format VARCHAR(16) NOT NULL DEFAULT 'json',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE UNIQUE INDEX IF NOT EXISTS uq_crawlers_project_path ON crawlers (project_id, path);
        CREATE UNIQUE INDEX IF NOT EXISTS uq_crawlers_project_spider ON crawlers (project_id, spider_name);
      `)

      // 6b. Project Notification Settings Table
      await client.query(`
        CREATE TABLE IF NOT EXISTS project_notifications (
          project_id UUID PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
          enabled BOOLEAN NOT NULL DEFAULT false,
          channels JSONB NOT NULL DEFAULT '[]',
          events JSONB NOT NULL DEFAULT '[]',
          spiders JSONB NOT NULL DEFAULT '[]',
          email_recipients JSONB NOT NULL DEFAULT '[]',
          telegram_chat_ids JSONB NOT NULL DEFAULT '[]',
          spider_events JSONB NOT NULL DEFAULT '{}',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `)

      // 7. Storages Table
      await client.query(`
        CREATE TABLE IF NOT EXISTS storages (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
          name VARCHAR(255) NOT NULL,
          type VARCHAR(64) NOT NULL,
          config JSONB NOT NULL DEFAULT '{}',
          credentials JSONB,
          enabled BOOLEAN NOT NULL DEFAULT true,
          is_default BOOLEAN NOT NULL DEFAULT false,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_storages_project_id ON storages (project_id);
      `)

      // 8. Crawl Schedules Table
      await client.query(`
        CREATE TABLE IF NOT EXISTS crawl_schedules (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
          spider_name VARCHAR(255) NOT NULL,
          name VARCHAR(255) NOT NULL,
          cron VARCHAR(128) NOT NULL,
          timezone VARCHAR(64) NOT NULL DEFAULT 'UTC',
          spider_args JSONB NOT NULL DEFAULT '{}',
          max_retries INT NOT NULL DEFAULT 0,
          timeout_seconds INT,
          misfire_policy VARCHAR(64) NOT NULL DEFAULT 'RUN_ONCE',
          enabled BOOLEAN NOT NULL DEFAULT true,
          last_run_at TIMESTAMPTZ,
          next_run_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_crawl_schedules_project_id ON crawl_schedules (project_id);
        CREATE INDEX IF NOT EXISTS idx_crawl_schedules_enabled_next_run ON crawl_schedules (enabled, next_run_at);
      `)

      // 9. Deployments Table
      await client.query(`
        CREATE TABLE IF NOT EXISTS deployments (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
          crawler_id UUID REFERENCES crawlers(id) ON DELETE SET NULL,
          image VARCHAR(1024) NOT NULL,
          image_digest VARCHAR(255),
          git_commit VARCHAR(128),
          git_branch VARCHAR(128),
          version VARCHAR(64),
          status VARCHAR(64) NOT NULL DEFAULT 'READY',
          build_logs TEXT,
          error TEXT,
          metadata JSONB NOT NULL DEFAULT '{}',
          build_started_at TIMESTAMPTZ,
          build_finished_at TIMESTAMPTZ,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_deployments_project_id ON deployments (project_id);
        CREATE INDEX IF NOT EXISTS idx_deployments_project_status ON deployments (project_id, status);
        CREATE INDEX IF NOT EXISTS idx_deployments_project_created ON deployments (project_id, created_at);
      `)

      // 10. Crawl Runs Table (deployment_id is nullable for Zyte Cloud runs & direct runs)
      await client.query(`
        CREATE TABLE IF NOT EXISTS crawl_runs (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
          deployment_id UUID REFERENCES deployments(id) ON DELETE SET NULL,
          storage_id UUID REFERENCES storages(id) ON DELETE SET NULL,
          schedule_id UUID REFERENCES crawl_schedules(id) ON DELETE SET NULL,
          trigger_type VARCHAR(64) NOT NULL DEFAULT 'MANUAL',
          provider VARCHAR(64) NOT NULL DEFAULT 'docker',
          external_job_id VARCHAR(255),
          spider_name VARCHAR(255) NOT NULL,
          status VARCHAR(64) NOT NULL DEFAULT 'QUEUED',
          container_id VARCHAR(255),
          worker_id VARCHAR(255),
          started_at TIMESTAMPTZ,
          finished_at TIMESTAMPTZ,
          exit_code INT,
          error TEXT,
          retry_count INT NOT NULL DEFAULT 0,
          max_retries INT NOT NULL DEFAULT 0,
          timeout_seconds INT,
          resource_limits JSONB NOT NULL DEFAULT '{}',
          proxy_config JSONB,
          spider_args JSONB NOT NULL DEFAULT '{}',
          output_format VARCHAR(64),
          output_location TEXT,
          output_size_bytes BIGINT,
          item_count INT NOT NULL DEFAULT 0,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_crawl_runs_project_id ON crawl_runs (project_id);
        CREATE INDEX IF NOT EXISTS idx_crawl_runs_status ON crawl_runs (status);
        CREATE INDEX IF NOT EXISTS idx_crawl_runs_schedule_id ON crawl_runs (schedule_id);
        CREATE INDEX IF NOT EXISTS idx_crawl_runs_deployment_id ON crawl_runs (deployment_id);
        CREATE INDEX IF NOT EXISTS idx_crawl_runs_storage_id ON crawl_runs (storage_id);
        CREATE INDEX IF NOT EXISTS crawl_runs_project_id_created_at_idx ON crawl_runs (project_id, created_at DESC);
      `)

      // 11. Crawl Items Table
      await client.query(`
        CREATE TABLE IF NOT EXISTS crawl_items (
          id BIGSERIAL PRIMARY KEY,
          run_id UUID NOT NULL REFERENCES crawl_runs(id) ON DELETE CASCADE,
          item JSONB NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_crawl_items_run_id_id ON crawl_items (run_id, id);
      `)

      // 12. Crawl Stats Table
      await client.query(`
        CREATE TABLE IF NOT EXISTS crawl_stats (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          run_id UUID UNIQUE NOT NULL REFERENCES crawl_runs(id) ON DELETE CASCADE,
          stats JSONB NOT NULL DEFAULT '{}',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE UNIQUE INDEX IF NOT EXISTS uq_crawl_stats_run_id ON crawl_stats (run_id);
      `)

      // 13. Crawl Logs Table
      await client.query(`
        CREATE TABLE IF NOT EXISTS crawl_logs (
          id BIGSERIAL PRIMARY KEY,
          run_id UUID NOT NULL REFERENCES crawl_runs(id) ON DELETE CASCADE,
          stream VARCHAR(32) NOT NULL DEFAULT 'stdout',
          message TEXT NOT NULL,
          timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_crawl_logs_run_id ON crawl_logs (run_id);
      `)

      // 13b. Crawl Requests & Telemetry Table
      await client.query(`
        CREATE TABLE IF NOT EXISTS crawl_requests (
          id BIGSERIAL PRIMARY KEY,
          run_id UUID NOT NULL REFERENCES crawl_runs(id) ON DELETE CASCADE,
          url TEXT NOT NULL,
          method VARCHAR(16) NOT NULL DEFAULT 'GET',
          status INTEGER,
          status_text VARCHAR(64),
          duration_ms INTEGER,
          request_headers JSONB,
          request_params JSONB,
          request_payload TEXT,
          request_cookies JSONB,
          response_headers JSONB,
          response_size INTEGER,
          response_preview TEXT,
          error TEXT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_crawl_requests_run_id_id ON crawl_requests (run_id, id);
      `)

      // -------------------------------------------------------------
      // Self-Healing Safe Migrations for Pre-existing Databases
      // -------------------------------------------------------------

      // Relax deployment_id null constraint on crawl_runs
      await client.query(`
        ALTER TABLE crawl_runs ALTER COLUMN deployment_id DROP NOT NULL;
      `)

      // Ensure all columns exist on crawl_runs
      await client.query(`
        ALTER TABLE crawl_runs
        ADD COLUMN IF NOT EXISTS trigger_type VARCHAR(64) NOT NULL DEFAULT 'MANUAL',
        ADD COLUMN IF NOT EXISTS provider VARCHAR(64) NOT NULL DEFAULT 'docker',
        ADD COLUMN IF NOT EXISTS external_job_id VARCHAR(255),
        ADD COLUMN IF NOT EXISTS storage_id UUID REFERENCES storages(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS schedule_id UUID REFERENCES crawl_schedules(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS output_format VARCHAR(64),
        ADD COLUMN IF NOT EXISTS output_location TEXT,
        ADD COLUMN IF NOT EXISTS output_size_bytes BIGINT,
        ADD COLUMN IF NOT EXISTS item_count INT NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS retry_count INT NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS max_retries INT NOT NULL DEFAULT 3,
        ADD COLUMN IF NOT EXISTS timeout_seconds INT,
        ADD COLUMN IF NOT EXISTS resource_limits JSONB NOT NULL DEFAULT '{}',
        ADD COLUMN IF NOT EXISTS proxy_config JSONB,
        ADD COLUMN IF NOT EXISTS spider_args JSONB NOT NULL DEFAULT '{}',
        ADD COLUMN IF NOT EXISTS qa_status VARCHAR(64),
        ADD COLUMN IF NOT EXISTS notified_events JSONB NOT NULL DEFAULT '[]';

        ALTER TABLE crawl_runs ALTER COLUMN retry_count SET DEFAULT 0;
        ALTER TABLE crawl_runs ALTER COLUMN max_retries SET DEFAULT 3;
        ALTER TABLE crawl_runs ALTER COLUMN item_count SET DEFAULT 0;
        ALTER TABLE crawl_runs ALTER COLUMN resource_limits SET DEFAULT '{}';
        ALTER TABLE crawl_runs ALTER COLUMN spider_args SET DEFAULT '{}';
        UPDATE crawl_runs SET retry_count = 0 WHERE retry_count IS NULL;
        UPDATE crawl_runs SET max_retries = 3 WHERE max_retries IS NULL;
        UPDATE crawl_runs SET item_count = 0 WHERE item_count IS NULL;
      `)

      // Ensure all columns exist on projects
      await client.query(`
        ALTER TABLE projects
        ADD COLUMN IF NOT EXISTS github_repository_id UUID REFERENCES github_repositories(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS branch VARCHAR(128) NOT NULL DEFAULT 'main',
        ADD COLUMN IF NOT EXISTS auto_deploy BOOLEAN NOT NULL DEFAULT true,
        ADD COLUMN IF NOT EXISTS default_storage_id UUID,
        ADD COLUMN IF NOT EXISTS deploy_token_hash VARCHAR(255),
        ADD COLUMN IF NOT EXISTS deploy_token_prefix VARCHAR(32),
        ADD COLUMN IF NOT EXISTS deploy_token_created_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS repository_url VARCHAR(1024),
        ADD COLUMN IF NOT EXISTS repository_provider VARCHAR(64),
        ADD COLUMN IF NOT EXISTS repository_owner VARCHAR(255),
        ADD COLUMN IF NOT EXISTS repository_name VARCHAR(255),
        ADD COLUMN IF NOT EXISTS provider VARCHAR(64) NOT NULL DEFAULT 'github',
        ADD COLUMN IF NOT EXISTS zyte_project_id VARCHAR(128),
        ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES users(id) ON DELETE SET NULL;

        UPDATE projects SET created_by = (SELECT id FROM users ORDER BY created_at ASC LIMIT 1) WHERE created_by IS NULL;
      `)

      // Ensure all columns exist on deployments
      await client.query(`
        ALTER TABLE deployments
        ADD COLUMN IF NOT EXISTS crawler_id UUID REFERENCES crawlers(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS image_digest VARCHAR(255),
        ADD COLUMN IF NOT EXISTS git_commit VARCHAR(128),
        ADD COLUMN IF NOT EXISTS git_branch VARCHAR(128),
        ADD COLUMN IF NOT EXISTS version VARCHAR(64),
        ADD COLUMN IF NOT EXISTS build_logs TEXT,
        ADD COLUMN IF NOT EXISTS error TEXT,
        ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}',
        ADD COLUMN IF NOT EXISTS build_started_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS build_finished_at TIMESTAMPTZ;

        ALTER TABLE deployments ALTER COLUMN crawler_id DROP NOT NULL;
        UPDATE deployments SET version = COALESCE(SUBSTRING(git_commit FROM 1 FOR 7), 'v1') WHERE version IS NULL;
      `)

      // Ensure crawl_schedules columns and defaults
      await client.query(`
        ALTER TABLE crawl_schedules
        ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        ADD COLUMN IF NOT EXISTS misfire_policy VARCHAR(64) NOT NULL DEFAULT 'RUN_ONCE',
        ADD COLUMN IF NOT EXISTS spider_args JSONB NOT NULL DEFAULT '{}';

        ALTER TABLE crawl_schedules ALTER COLUMN created_at SET DEFAULT NOW();
        ALTER TABLE crawl_schedules ALTER COLUMN updated_at SET DEFAULT NOW();
        ALTER TABLE crawl_schedules ALTER COLUMN timezone SET DEFAULT 'UTC';
        ALTER TABLE crawl_schedules ALTER COLUMN enabled SET DEFAULT true;
      `)

      // Ensure crawlers table columns
      await client.query(`
        ALTER TABLE crawlers ALTER COLUMN path TYPE VARCHAR(1024);
        ALTER TABLE crawlers ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES users(id) ON DELETE SET NULL;
        UPDATE crawlers SET created_by = (SELECT id FROM users ORDER BY created_at ASC LIMIT 1) WHERE created_by IS NULL;
      `)

      // Ensure project_notifications table columns
      await client.query(`
        ALTER TABLE project_notifications
        ADD COLUMN IF NOT EXISTS spider_events JSONB NOT NULL DEFAULT '{}';
      `)

      // Ensure notification_history table for cross-process deduplication
      await client.query(`
        CREATE TABLE IF NOT EXISTS notification_history (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          entity_type VARCHAR(32) NOT NULL,
          entity_id UUID NOT NULL,
          event VARCHAR(64) NOT NULL,
          channels JSONB NOT NULL DEFAULT '[]',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          CONSTRAINT uq_notification_history_entity_event UNIQUE (entity_id, event)
        );
        CREATE INDEX IF NOT EXISTS idx_notification_history_entity ON notification_history (entity_id, event);
      `)

      // 13c. Proxy Profiles Table (reusable proxy pools & rotation settings)
      await client.query(`
        CREATE TABLE IF NOT EXISTS proxy_profiles (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          name VARCHAR(255) NOT NULL UNIQUE,
          description TEXT,
          proxies JSONB NOT NULL DEFAULT '[]',
          rotation_strategy VARCHAR(32) NOT NULL DEFAULT 'round_robin',
          bypass_domains JSONB NOT NULL DEFAULT '[]',
          rotate_on_status JSONB NOT NULL DEFAULT '[403, 429, 503]',
          enabled BOOLEAN NOT NULL DEFAULT true,
          is_default BOOLEAN NOT NULL DEFAULT false,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_proxy_profiles_enabled ON proxy_profiles (enabled);
        CREATE INDEX IF NOT EXISTS idx_proxy_profiles_is_default ON proxy_profiles (is_default);

        ALTER TABLE crawlers
        ADD COLUMN IF NOT EXISTS default_proxy_profile_id UUID REFERENCES proxy_profiles(id) ON DELETE SET NULL;

        ALTER TABLE crawl_schedules
        ADD COLUMN IF NOT EXISTS proxy_profile_id UUID REFERENCES proxy_profiles(id) ON DELETE SET NULL;

        ALTER TABLE crawl_runs
        ADD COLUMN IF NOT EXISTS proxy_profile_id UUID REFERENCES proxy_profiles(id) ON DELETE SET NULL;

        -- Normalized proxies library (many-to-many with proxy_profiles, like videos & playlists)
        CREATE TABLE IF NOT EXISTS proxies (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          url TEXT NOT NULL UNIQUE,
          protocol VARCHAR(16) NOT NULL DEFAULT 'http',
          country VARCHAR(32),
          proxy_type VARCHAR(32),
          label VARCHAR(255),
          enabled BOOLEAN NOT NULL DEFAULT true,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_proxies_protocol ON proxies (protocol);
        CREATE INDEX IF NOT EXISTS idx_proxies_country ON proxies (country);
        CREATE INDEX IF NOT EXISTS idx_proxies_enabled ON proxies (enabled);

        CREATE TABLE IF NOT EXISTS proxy_profile_members (
          profile_id UUID NOT NULL REFERENCES proxy_profiles(id) ON DELETE CASCADE,
          proxy_id UUID NOT NULL REFERENCES proxies(id) ON DELETE CASCADE,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          PRIMARY KEY (profile_id, proxy_id)
        );
        CREATE INDEX IF NOT EXISTS idx_proxy_profile_members_proxy ON proxy_profile_members (proxy_id);
      `)

      // 13d. Compute Targets Table (AWS ECS Fargate, Google Cloud Run Jobs)
      await client.query(`
        CREATE TABLE IF NOT EXISTS compute_targets (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          name VARCHAR(255) NOT NULL UNIQUE,
          description TEXT,
          type VARCHAR(32) NOT NULL,
          config JSONB NOT NULL DEFAULT '{}',
          credentials TEXT,
          enabled BOOLEAN NOT NULL DEFAULT true,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_compute_targets_type ON compute_targets (type);
        CREATE INDEX IF NOT EXISTS idx_compute_targets_enabled ON compute_targets (enabled);

        ALTER TABLE crawlers
        ADD COLUMN IF NOT EXISTS default_compute_target_id UUID REFERENCES compute_targets(id) ON DELETE SET NULL;

        ALTER TABLE crawl_schedules
        ADD COLUMN IF NOT EXISTS compute_target_id UUID REFERENCES compute_targets(id) ON DELETE SET NULL;

        ALTER TABLE crawl_runs
        ADD COLUMN IF NOT EXISTS compute_target_id UUID REFERENCES compute_targets(id) ON DELETE SET NULL;
      `)

      // 14. Workspaces Table (single default workspace for self-hosted)
      await client.query(`
        CREATE TABLE IF NOT EXISTS workspaces (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          name VARCHAR(255) NOT NULL,
          slug VARCHAR(255) UNIQUE NOT NULL,
          owner_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `)

      // 15. Workspace Members Table
      await client.query(`
        CREATE TABLE IF NOT EXISTS workspace_members (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
          user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          role VARCHAR(50) NOT NULL DEFAULT 'member',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          CONSTRAINT uq_workspace_members UNIQUE (workspace_id, user_id)
        );
        CREATE INDEX IF NOT EXISTS idx_workspace_members_user ON workspace_members (user_id);
      `)

      // 16. Project Members Table
      await client.query(`
        CREATE TABLE IF NOT EXISTS project_members (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
          user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          role VARCHAR(50) NOT NULL DEFAULT 'viewer',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          CONSTRAINT uq_project_members UNIQUE (project_id, user_id)
        );
        CREATE INDEX IF NOT EXISTS idx_project_members_user ON project_members (user_id);
      `)

      // 17. Audit Log Table
      await client.query(`
        CREATE TABLE IF NOT EXISTS audit_log (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          actor_id UUID REFERENCES users(id) ON DELETE SET NULL,
          actor_email VARCHAR(255),
          action VARCHAR(100) NOT NULL,
          resource_type VARCHAR(50) NOT NULL,
          resource_id UUID,
          resource_name VARCHAR(255),
          metadata JSONB NOT NULL DEFAULT '{}',
          ip_address VARCHAR(45),
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_audit_log_actor ON audit_log (actor_id);
        CREATE INDEX IF NOT EXISTS idx_audit_log_resource ON audit_log (resource_type, resource_id);
        CREATE INDEX IF NOT EXISTS idx_audit_log_created ON audit_log (created_at);
      `)

      // 18. Two-Factor Authentication columns on users table
      await client.query(`
        ALTER TABLE users
        ADD COLUMN IF NOT EXISTS two_factor_enabled BOOLEAN NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS two_factor_secret VARCHAR(255),
        ADD COLUMN IF NOT EXISTS backup_codes JSONB NOT NULL DEFAULT '[]';
      `)

      // 19. Notification tracking column on crawl_runs
      await client.query(`
        ALTER TABLE crawl_runs
        ADD COLUMN IF NOT EXISTS notified_events JSONB NOT NULL DEFAULT '[]';
      `)

      // 20. QA Configuration — per-spider QA rules config
      await client.query(`
        CREATE TABLE IF NOT EXISTS qa_configs (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          spider_id UUID NOT NULL REFERENCES crawlers(id) ON DELETE CASCADE,
          version INT NOT NULL DEFAULT 1,
          enabled BOOLEAN NOT NULL DEFAULT true,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_qa_configs_spider ON qa_configs (spider_id);
      `)

      // 21. QA Rules — individual rules within a config
      await client.query(`
        CREATE TABLE IF NOT EXISTS qa_rules (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          config_id UUID NOT NULL REFERENCES qa_configs(id) ON DELETE CASCADE,
          name VARCHAR(255) NOT NULL,
          scope VARCHAR(32) NOT NULL DEFAULT 'item',
          field_path VARCHAR(512),
          operator VARCHAR(64) NOT NULL,
          configuration JSONB NOT NULL DEFAULT '{}',
          severity VARCHAR(16) NOT NULL DEFAULT 'error',
          enabled BOOLEAN NOT NULL DEFAULT true,
          sort_order INT NOT NULL DEFAULT 0,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_qa_rules_config ON qa_rules (config_id);
      `)

      // 22. QA Runs — one per crawl run execution of QA
      await client.query(`
        CREATE TABLE IF NOT EXISTS qa_runs (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          run_id UUID NOT NULL REFERENCES crawl_runs(id) ON DELETE CASCADE,
          config_id UUID REFERENCES qa_configs(id) ON DELETE SET NULL,
          config_version INT NOT NULL DEFAULT 1,
          status VARCHAR(32) NOT NULL DEFAULT 'PENDING',
          checked_count INT NOT NULL DEFAULT 0,
          passed_count INT NOT NULL DEFAULT 0,
          failed_count INT NOT NULL DEFAULT 0,
          warning_count INT NOT NULL DEFAULT 0,
          info_count INT NOT NULL DEFAULT 0,
          failure_rate NUMERIC(5,2) NOT NULL DEFAULT 0,
          failure_samples JSONB NOT NULL DEFAULT '[]',
          error_message TEXT,
          started_at TIMESTAMPTZ,
          finished_at TIMESTAMPTZ,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_qa_runs_run ON qa_runs (run_id);
        CREATE INDEX IF NOT EXISTS idx_qa_runs_config ON qa_runs (config_id);
        CREATE INDEX IF NOT EXISTS idx_qa_runs_status ON qa_runs (status);
      `)

      // 23. QA Rule Results — per-rule aggregate results within a QA run
      await client.query(`
        CREATE TABLE IF NOT EXISTS qa_rule_results (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          qa_run_id UUID NOT NULL REFERENCES qa_runs(id) ON DELETE CASCADE,
          rule_id UUID NOT NULL REFERENCES qa_rules(id) ON DELETE CASCADE,
          rule_name VARCHAR(255) NOT NULL,
          rule_operator VARCHAR(64) NOT NULL,
          rule_severity VARCHAR(16) NOT NULL,
          status VARCHAR(16) NOT NULL,
          checked_count INT NOT NULL DEFAULT 0,
          passed_count INT NOT NULL DEFAULT 0,
          failed_count INT NOT NULL DEFAULT 0,
          failure_samples JSONB NOT NULL DEFAULT '[]',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_qa_rule_results_run ON qa_rule_results (qa_run_id);
        CREATE INDEX IF NOT EXISTS idx_qa_rule_results_rule ON qa_rule_results (rule_id);
      `)

      // 24. QA status column on crawl_runs
      await client.query(`
        ALTER TABLE crawl_runs
        ADD COLUMN IF NOT EXISTS qa_status VARCHAR(32);
      `)

      // 24b. Make qa_runs.config_id nullable (was NOT NULL + ON DELETE SET NULL — contradictory)
      await client.query(`
        DO $$ BEGIN
          ALTER TABLE qa_runs ALTER COLUMN config_id DROP NOT NULL;
        EXCEPTION WHEN undefined_column THEN null;
        END $$;
      `)

      // 25. Exports and shareable links
      // Migrate export_jobs to exports table if pre-existing
      await client.query(`
        DO $$ BEGIN
          IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'export_jobs')
             AND NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'exports') THEN
            ALTER TABLE export_jobs RENAME TO exports;
          END IF;
          IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'export_links' AND column_name = 'export_job_id')
             AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'export_links' AND column_name = 'export_id') THEN
            ALTER TABLE export_links RENAME COLUMN export_job_id TO export_id;
          END IF;
          -- Drop exported from crawl_runs if previously added
          IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'crawl_runs' AND column_name = 'exported') THEN
            ALTER TABLE crawl_runs DROP COLUMN exported;
          END IF;

          -- Ensure crawl_runs default values for non-null columns
          IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'crawl_runs' AND column_name = 'retry_count') THEN
            ALTER TABLE crawl_runs ALTER COLUMN retry_count SET DEFAULT 0;
          END IF;
          IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'crawl_runs' AND column_name = 'max_retries') THEN
            ALTER TABLE crawl_runs ALTER COLUMN max_retries SET DEFAULT 3;
          END IF;
          IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'crawl_runs' AND column_name = 'item_count') THEN
            ALTER TABLE crawl_runs ALTER COLUMN item_count SET DEFAULT 0;
          END IF;
          IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'crawl_runs' AND column_name = 'resource_limits') THEN
            ALTER TABLE crawl_runs ALTER COLUMN resource_limits SET DEFAULT '{}'::jsonb;
          END IF;
          IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'crawl_runs' AND column_name = 'spider_args') THEN
            ALTER TABLE crawl_runs ALTER COLUMN spider_args SET DEFAULT '{}'::jsonb;
          END IF;
        END $$;
      `)

      await client.query(`
        CREATE TABLE IF NOT EXISTS exports (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          run_id UUID NOT NULL REFERENCES crawl_runs(id) ON DELETE CASCADE,
          project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
          format VARCHAR(16) NOT NULL,
          status VARCHAR(24) NOT NULL DEFAULT 'QUEUED',
          file_path TEXT,
          file_size BIGINT,
          item_count BIGINT,
          error_message TEXT,
          worker_id VARCHAR(128),
          is_auto BOOLEAN NOT NULL DEFAULT false,
          created_by UUID REFERENCES users(id),
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          started_at TIMESTAMPTZ,
          completed_at TIMESTAMPTZ,
          expires_at TIMESTAMPTZ
        );
        CREATE INDEX IF NOT EXISTS idx_exports_run ON exports (run_id);
        CREATE INDEX IF NOT EXISTS idx_exports_project ON exports (project_id);
        CREATE INDEX IF NOT EXISTS idx_exports_status ON exports (status);
      `)

      // Ensure exports has all columns (added incrementally)
      const exportsCols = await client.query(`
        SELECT column_name FROM information_schema.columns
        WHERE table_name = 'exports' AND column_name IN ('is_auto','created_by','started_at','completed_at','expires_at')
      `)
      const existingExportCols = new Set(exportsCols.rows.map((r: any) => r.column_name))
      if (!existingExportCols.has('is_auto')) {
        await client.query(`ALTER TABLE exports ADD COLUMN is_auto BOOLEAN NOT NULL DEFAULT false`)
      }
      if (!existingExportCols.has('created_by')) {
        await client.query(`ALTER TABLE exports ADD COLUMN created_by UUID REFERENCES users(id)`)
      }
      if (!existingExportCols.has('started_at')) {
        await client.query(`ALTER TABLE exports ADD COLUMN started_at TIMESTAMPTZ`)
      }
      if (!existingExportCols.has('completed_at')) {
        await client.query(`ALTER TABLE exports ADD COLUMN completed_at TIMESTAMPTZ`)
      }
      if (!existingExportCols.has('expires_at')) {
        await client.query(`ALTER TABLE exports ADD COLUMN expires_at TIMESTAMPTZ`)
      }

      // Ensure crawlers has default_export_format and spider_args
      const crawlerCols = await client.query(`
        SELECT column_name FROM information_schema.columns
        WHERE table_name = 'crawlers' AND column_name = 'default_export_format'
      `)
      if (crawlerCols.rows.length === 0) {
        await client.query(`ALTER TABLE crawlers ADD COLUMN default_export_format VARCHAR(16) NOT NULL DEFAULT 'json'`)
      }

      const crawlerArgsCol = await client.query(`
        SELECT column_name FROM information_schema.columns
        WHERE table_name = 'crawlers' AND column_name = 'spider_args'
      `)
      if (crawlerArgsCol.rows.length === 0) {
        await client.query(`ALTER TABLE crawlers ADD COLUMN spider_args JSONB NOT NULL DEFAULT '{}'::jsonb`)
      }

      const crawlerTelCol = await client.query(`
        SELECT column_name FROM information_schema.columns
        WHERE table_name = 'crawlers' AND column_name = 'telemetry_config'
      `)
      if (crawlerTelCol.rows.length === 0) {
        await client.query(`ALTER TABLE crawlers ADD COLUMN telemetry_config JSONB NOT NULL DEFAULT '{}'::jsonb`)
      }

      await client.query(`
        CREATE TABLE IF NOT EXISTS export_links (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          export_id UUID NOT NULL REFERENCES exports(id) ON DELETE CASCADE,
          token VARCHAR(64) NOT NULL UNIQUE,
          created_by UUID REFERENCES users(id),
          max_downloads INTEGER,
          download_count INTEGER NOT NULL DEFAULT 0,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          expires_at TIMESTAMPTZ,
          revoked_at TIMESTAMPTZ
        );
        CREATE INDEX IF NOT EXISTS idx_export_links_token ON export_links (token);
        CREATE INDEX IF NOT EXISTS idx_export_links_export ON export_links (export_id);
      `)

      // 26. Workflow Automations
      await client.query(`
        CREATE TABLE IF NOT EXISTS workflows (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
          name VARCHAR(255) NOT NULL,
          description TEXT,
          enabled BOOLEAN NOT NULL DEFAULT true,
          current_version INT NOT NULL DEFAULT 1,
          definition JSONB NOT NULL DEFAULT '{}',
          inputs JSONB NOT NULL DEFAULT '[]',
          created_by UUID REFERENCES users(id),
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_workflows_project ON workflows (project_id);

        CREATE TABLE IF NOT EXISTS workflow_runs (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          workflow_id UUID NOT NULL REFERENCES workflows(id) ON DELETE CASCADE,
          workflow_version INT NOT NULL,
          status VARCHAR(32) NOT NULL DEFAULT 'QUEUED',
          inputs JSONB NOT NULL DEFAULT '{}',
          error TEXT,
          started_at TIMESTAMPTZ,
          finished_at TIMESTAMPTZ,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_workflow_runs_workflow ON workflow_runs (workflow_id);
        CREATE INDEX IF NOT EXISTS idx_workflow_runs_status ON workflow_runs (status);

        CREATE TABLE IF NOT EXISTS workflow_node_runs (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          workflow_run_id UUID NOT NULL REFERENCES workflow_runs(id) ON DELETE CASCADE,
          node_id VARCHAR(128) NOT NULL,
          node_type VARCHAR(64) NOT NULL,
          status VARCHAR(32) NOT NULL DEFAULT 'QUEUED',
          crawl_run_id UUID REFERENCES crawl_runs(id) ON DELETE SET NULL,
          input_data JSONB,
          output_data JSONB,
          output_ref TEXT,
          error TEXT,
          started_at TIMESTAMPTZ,
          finished_at TIMESTAMPTZ,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_workflow_node_runs_workflow_run ON workflow_node_runs (workflow_run_id);
        CREATE INDEX IF NOT EXISTS idx_workflow_node_runs_crawl_run ON workflow_node_runs (crawl_run_id);
      `)

      // 27. API Keys for AI Agents & MCP
      await client.query(`
        CREATE TABLE IF NOT EXISTS api_keys (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          name VARCHAR(255) NOT NULL,
          key_hash VARCHAR(255) NOT NULL UNIQUE,
          key_prefix VARCHAR(32) NOT NULL,
          user_id UUID REFERENCES users(id) ON DELETE CASCADE,
          role VARCHAR(50) NOT NULL DEFAULT 'member',
          project_id UUID REFERENCES projects(id) ON DELETE CASCADE,
          expires_at TIMESTAMPTZ,
          last_used_at TIMESTAMPTZ,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_api_keys_hash ON api_keys(key_hash);
        CREATE INDEX IF NOT EXISTS idx_api_keys_user ON api_keys(user_id);

        -- 27b. MCP OAuth 2.1 + PKCE tables (zero-config URL connect like n8n)
        CREATE TABLE IF NOT EXISTS mcp_oauth_clients (
          client_id VARCHAR(128) PRIMARY KEY,
          client_name VARCHAR(255) NOT NULL DEFAULT 'MCP Client',
          redirect_uris JSONB NOT NULL DEFAULT '[]',
          client_secret_hash VARCHAR(255),
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS mcp_oauth_codes (
          code_hash VARCHAR(255) PRIMARY KEY,
          client_id VARCHAR(128) NOT NULL REFERENCES mcp_oauth_clients(client_id) ON DELETE CASCADE,
          user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          role VARCHAR(50) NOT NULL DEFAULT 'admin',
          redirect_uri TEXT NOT NULL,
          code_challenge TEXT NOT NULL,
          code_challenge_method VARCHAR(16) NOT NULL DEFAULT 'S256',
          scope TEXT NOT NULL DEFAULT 'mcp:tools',
          expires_at TIMESTAMPTZ NOT NULL,
          used_at TIMESTAMPTZ,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS mcp_oauth_tokens (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          client_id VARCHAR(128) NOT NULL REFERENCES mcp_oauth_clients(client_id) ON DELETE CASCADE,
          client_name VARCHAR(255) NOT NULL DEFAULT 'MCP Client',
          user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          role VARCHAR(50) NOT NULL DEFAULT 'admin',
          access_token_hash VARCHAR(255) NOT NULL UNIQUE,
          refresh_token_hash VARCHAR(255) UNIQUE,
          scope TEXT NOT NULL DEFAULT 'mcp:tools',
          expires_at TIMESTAMPTZ NOT NULL,
          last_used_at TIMESTAMPTZ,
          revoked_at TIMESTAMPTZ,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_mcp_oauth_tokens_access ON mcp_oauth_tokens(access_token_hash);
        CREATE INDEX IF NOT EXISTS idx_mcp_oauth_tokens_user ON mcp_oauth_tokens(user_id);
      `)

      // 28. Composite indexes for fast dashboard, runs, and items queries
      await client.query(`
        CREATE INDEX IF NOT EXISTS crawl_runs_project_id_created_at_idx ON crawl_runs (project_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS crawl_runs_created_at_desc_idx ON crawl_runs (created_at DESC);
        CREATE INDEX IF NOT EXISTS crawl_runs_status_idx ON crawl_runs (status);
        CREATE INDEX IF NOT EXISTS crawl_items_run_id_id_idx ON crawl_items (run_id, id);
        CREATE INDEX IF NOT EXISTS exports_run_id_status_idx ON exports (run_id, status);
      `)

      // Seed RBAC data for pre-existing databases
      const { seedRbac } = await import("./rbac/seed")
      await seedRbac(pool)

      globalForSchema.__maakuraSchemaInitialized = true
    } catch (err) {
      console.error("[SchemaInit] Error ensuring database schema:", err)
      globalForSchema.__maakuraSchemaInitPromise = null
      throw err
    } finally {
      client.release()
    }
  })()

  return globalForSchema.__maakuraSchemaInitPromise
}

export async function ensureWorkspace(pool: pg.Pool): Promise<void> {
  if (globalForSchema.__maakuraWorkspaceSeeded) return
  if (globalForSchema.__maakuraWorkspacePromise) return globalForSchema.__maakuraWorkspacePromise

  globalForSchema.__maakuraWorkspacePromise = (async () => {
    try {
      const ws = await pool.query("SELECT id FROM workspaces LIMIT 1")
      if (ws.rows.length > 0) {
        globalForSchema.__maakuraWorkspaceSeeded = true
        return
      }

      // No workspace — seed one
      const { seedRbac } = await import("./rbac/seed")
      await seedRbac(pool)
      globalForSchema.__maakuraWorkspaceSeeded = true
    } catch (err) {
      console.warn("[SchemaInit] ensureWorkspace warning:", err)
    } finally {
      globalForSchema.__maakuraWorkspacePromise = null
    }
  })()

  return globalForSchema.__maakuraWorkspacePromise
}
