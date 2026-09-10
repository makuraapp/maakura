-- Migration: 20260830000000_init
-- Description: Complete Scrapy Platform schema with users, projects, crawlers, schedules, deployments, runs, and settings.

-- 0. Enable cryptographic and UUID extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Users Table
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

-- 2. System Settings Table
CREATE TABLE IF NOT EXISTS system_settings (
    key VARCHAR(255) PRIMARY KEY,
    value TEXT NOT NULL,
    is_secret BOOLEAN NOT NULL DEFAULT false,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. GitHub Installations Table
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

-- 4. GitHub Repositories Table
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

-- 5. Projects Table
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

-- 6. Crawlers Table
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

-- 6b. Project Notifications Table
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

-- 7. Storages Table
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

-- 8. Crawl Schedules Table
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

-- 9. Deployments Table
CREATE TABLE IF NOT EXISTS deployments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    crawler_id UUID REFERENCES crawlers(id) ON DELETE SET NULL,
    image VARCHAR(1024) NOT NULL,
    image_digest VARCHAR(255),
    git_commit VARCHAR(128),
    git_branch VARCHAR(128),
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

-- 10. Crawl Runs Table (deployment_id is NULLABLE)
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

-- 11. Crawl Items Table
CREATE TABLE IF NOT EXISTS crawl_items (
    id BIGSERIAL PRIMARY KEY,
    run_id UUID NOT NULL REFERENCES crawl_runs(id) ON DELETE CASCADE,
    item JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_crawl_items_run_id_id ON crawl_items (run_id, id);

-- 12. Crawl Stats Table
CREATE TABLE IF NOT EXISTS crawl_stats (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    run_id UUID UNIQUE NOT NULL REFERENCES crawl_runs(id) ON DELETE CASCADE,
    stats JSONB NOT NULL DEFAULT '{}',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_crawl_stats_run_id ON crawl_stats (run_id);

-- 13. Crawl Logs Table
CREATE TABLE IF NOT EXISTS crawl_logs (
    id BIGSERIAL PRIMARY KEY,
    run_id UUID NOT NULL REFERENCES crawl_runs(id) ON DELETE CASCADE,
    stream VARCHAR(32) NOT NULL DEFAULT 'stdout',
    message TEXT NOT NULL,
    timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_crawl_logs_run_id ON crawl_logs (run_id);

-- Schema migration fixes for pre-existing tables
ALTER TABLE crawl_runs ALTER COLUMN deployment_id DROP NOT NULL;
ALTER TABLE crawl_runs ADD COLUMN IF NOT EXISTS trigger_type VARCHAR(64) NOT NULL DEFAULT 'MANUAL';
ALTER TABLE crawl_runs ADD COLUMN IF NOT EXISTS provider VARCHAR(64) NOT NULL DEFAULT 'docker';
ALTER TABLE crawl_runs ADD COLUMN IF NOT EXISTS external_job_id VARCHAR(255);
ALTER TABLE crawl_runs ADD COLUMN IF NOT EXISTS storage_id UUID REFERENCES storages(id) ON DELETE SET NULL;
ALTER TABLE crawl_runs ADD COLUMN IF NOT EXISTS schedule_id UUID REFERENCES crawl_schedules(id) ON DELETE SET NULL;
ALTER TABLE crawl_runs ADD COLUMN IF NOT EXISTS output_format VARCHAR(64);
ALTER TABLE crawl_runs ADD COLUMN IF NOT EXISTS output_location TEXT;
ALTER TABLE crawl_runs ADD COLUMN IF NOT EXISTS output_size_bytes BIGINT;
ALTER TABLE crawl_runs ADD COLUMN IF NOT EXISTS item_count INT NOT NULL DEFAULT 0;
ALTER TABLE crawl_runs ADD COLUMN IF NOT EXISTS resource_limits JSONB NOT NULL DEFAULT '{}';
ALTER TABLE crawl_runs ADD COLUMN IF NOT EXISTS proxy_config JSONB;
ALTER TABLE crawl_runs ADD COLUMN IF NOT EXISTS spider_args JSONB NOT NULL DEFAULT '{}';

ALTER TABLE projects ADD COLUMN IF NOT EXISTS provider VARCHAR(64) NOT NULL DEFAULT 'github';
ALTER TABLE projects ADD COLUMN IF NOT EXISTS zyte_project_id VARCHAR(128);
ALTER TABLE projects ADD COLUMN IF NOT EXISTS branch VARCHAR(128) NOT NULL DEFAULT 'main';
ALTER TABLE projects ADD COLUMN IF NOT EXISTS auto_deploy BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS default_storage_id UUID;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS deploy_token_hash VARCHAR(255);
ALTER TABLE projects ADD COLUMN IF NOT EXISTS deploy_token_prefix VARCHAR(32);
ALTER TABLE projects ADD COLUMN IF NOT EXISTS deploy_token_created_at TIMESTAMPTZ;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS repository_url VARCHAR(1024);
ALTER TABLE projects ADD COLUMN IF NOT EXISTS repository_provider VARCHAR(64);
ALTER TABLE projects ADD COLUMN IF NOT EXISTS repository_owner VARCHAR(255);
ALTER TABLE projects ADD COLUMN IF NOT EXISTS repository_name VARCHAR(255);

ALTER TABLE deployments ALTER COLUMN crawler_id DROP NOT NULL;
ALTER TABLE deployments ADD COLUMN IF NOT EXISTS crawler_id UUID REFERENCES crawlers(id) ON DELETE SET NULL;
ALTER TABLE deployments ADD COLUMN IF NOT EXISTS image_digest VARCHAR(255);
ALTER TABLE deployments ADD COLUMN IF NOT EXISTS git_commit VARCHAR(128);
ALTER TABLE deployments ADD COLUMN IF NOT EXISTS git_branch VARCHAR(128);
ALTER TABLE deployments ADD COLUMN IF NOT EXISTS build_logs TEXT;
ALTER TABLE deployments ADD COLUMN IF NOT EXISTS error TEXT;
ALTER TABLE deployments ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}';
ALTER TABLE deployments ADD COLUMN IF NOT EXISTS build_started_at TIMESTAMPTZ;
ALTER TABLE deployments ADD COLUMN IF NOT EXISTS build_finished_at TIMESTAMPTZ;

ALTER TABLE crawlers ALTER COLUMN path TYPE VARCHAR(1024);

ALTER TABLE project_notifications ADD COLUMN IF NOT EXISTS spider_events JSONB NOT NULL DEFAULT '{}';

-- Make qa_runs.config_id nullable (was NOT NULL + ON DELETE SET NULL — contradictory)
ALTER TABLE qa_runs ALTER COLUMN config_id DROP NOT NULL;

-- 26. Exports table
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

-- 27. Export shareable links table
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
