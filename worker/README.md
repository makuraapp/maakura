# Scrapy Platform — Execution & Infrastructure Layer

A self-hosted, scalable execution layer inspired by platforms like Zyte / Scrapy Cloud. It runs immutable Scrapy crawler container images in isolated Docker environments, orchestrated by a PostgreSQL-backed worker with atomic queue claiming, resource constraints, real-time log streaming, item/stat persistence, timeout/cancellation handling, and crash reconciliation.

---

## Architecture Overview

```text
                                  PostgreSQL
                     (Runs Queue, State, Items, Stats)
                                      ▲
                                      │ Atomic Claim (FOR UPDATE SKIP LOCKED)
                                      │ Log / Item / Stat Persistence
                                ┌─────┴─────┐
                                │   Worker  │
                                └─────┬─────┘
                                      │ Docker SDK (Engine API)
                        ┌─────────────┴─────────────┐
                        ▼                           ▼
                 Crawl Container             Crawl Container
              (crawler-run-<id1>)         (crawler-run-<id2>)
                 [Resource Limits]           [Resource Limits]
                 [Output Mount]              [Output Mount]
                        │                           │
                   Scrapy Run                  Scrapy Run
```

### Core Responsibilities
- **Zero-Modification Crawler Execution**: Runs standard Scrapy projects without requiring spiders to include platform-specific code. Injects output feeds (`FEEDS`) and settings dynamically.
- **Atomic Job Queue**: Concurrency-safe job claiming with `SELECT ... FOR UPDATE SKIP LOCKED` supporting multiple worker processes with zero race conditions.
- **Docker Isolation & Security**: Deterministic container naming (`crawler-run-{run_id}`), label tagging (`platform.managed=true`), resource limits (CPU cores, memory, PIDs), and bridge networking.
- **Crash Recovery & Reconciliation**: Detects orphaned containers or interrupted runs on startup and periodic intervals to guarantee system self-healing.
- **Extensible Storage Abstraction**: Local filesystem storage per run (`/data/runs/<run_id>/`) with direct PostgreSQL ingestion for items, stats, and logs.

---

## Domain Model & State Machine

### State Transitions
```text
               ┌──────────┐
               │  QUEUED  │
               └────┬─────┘
                    │
                    ▼
               ┌──────────┐
       ┌───────┤ STARTING ├───────┐
       │       └────┬─────┘       │
       │            │             │
       ▼            ▼             ▼
   ┌──────┐    ┌─────────┐    ┌───────┐
   │FAILED│    │ RUNNING │    │ LOST  │
   └──────┘    └────┬────┘    └───────┘
                    │
         ┌──────────┼──────────┬──────────┐
         ▼          ▼          ▼          ▼
   ┌─────────┐ ┌─────────┐ ┌─────────┐ ┌──────┐
   │SUCCEEDED│ │ FAILED  │ │ TIMEOUT │ │ CANCEL│
   └─────────┘ └─────────┘ └─────────┘ └──────┘
```

- **Project**: Represents a crawler workspace (`id`, `name`, `description`).
- **Deployment**: Immutable reference to a built container image (`image`, `image_digest`, `git_commit`).
- **CrawlRun**: Single execution of a spider (`spider_name`, `status`, `resource_limits`, `timeout_seconds`, `proxy_config`, `spider_args`).
- **CrawlItem**: Extracted items stored in JSONB.
- **CrawlStat**: Scrapy crawl statistics stored in JSONB.
- **CrawlLog**: Streamed stdout/stderr log lines.

---

## Directory Structure

```text
worker/
├── src/
│   ├── config.py                 # Pydantic settings & env configurations
│   ├── main.py                   # Worker daemon entrypoint & CLI commands
│   ├── database/
│   │   ├── models.py             # SQLAlchemy models & state machine
│   │   ├── connection.py         # DB connection & session factory
│   │   └── repository.py         # CRUD repository operations
│   ├── queue/
│   │   ├── interface.py          # JobQueue protocol
│   │   └── postgres_queue.py     # Atomic claim using FOR UPDATE SKIP LOCKED
│   ├── docker_runtime/
│   │   ├── client.py             # Docker Engine API client
│   │   ├── image_manager.py      # Image verification & pull with registry auth
│   │   └── container_manager.py  # Container creation, limits, labels & streaming
│   ├── execution/
│   │   ├── interface.py          # ExecutionBackend protocol & ExecutionResult
│   │   └── docker_backend.py     # Docker execution orchestration
│   ├── storage/
│   │   ├── interface.py          # StorageProvider protocol
│   │   └── local.py              # Local per-run filesystem storage
│   ├── registry/
│   │   ├── interface.py          # RegistryClient protocol
│   │   └── client.py             # Docker Hub, GHCR, and private registry resolver
│   ├── scrapy_integration/
│   │   ├── settings.py           # Feed injection & Scrapy command builder
│   │   └── collector.py          # JSONL items & Scrapy stats extractor
│   └── worker/
│       ├── runner.py             # Single run lifecycle execution
│       ├── scheduler.py          # Concurrency pool & queue polling loop
│       └── reconciler.py         # Orphan container cleanup & crash recovery
├── sample_spider/                # Reference Scrapy project + Dockerfile
├── tests/                        # Comprehensive test suite (pytest)
├── Dockerfile                    # Worker container image
└── requirements.txt              # Dependencies
```

---

## Local Development Without Docker (Native Python)

You can run the worker locally directly on your host system without running Docker containers for the worker or database.

### 1. Configure `.env`
Edit [worker/.env](file:///d:/Projects/scrapy-platform/worker/.env) or set the environment variable:

```env
DATABASE_URL=postgresql://platform:platform@192.168.1.66:5432/platform?schema=public&sslmode=disable
DATA_DIR=./data
MAX_CONCURRENT_RUNS=2
LOG_LEVEL=INFO
```

> **Note**: Both standard Prisma/Postgres URLs (`postgresql://...`) and SQLAlchemy driver URLs (`postgresql+psycopg://...`) along with query parameters like `?schema=public&sslmode=disable` are automatically parsed and normalized.

### 2. Install Dependencies & Activate Venv
```powershell
cd worker
py -m venv .venv
.\.venv\Scripts\pip install -r requirements.txt
```

### 3. Initialize Database Tables
Create the schema and tables in your PostgreSQL database:
```powershell
.\.venv\Scripts\python -m src.main init-db
```

### 4. Run the Worker
```powershell
.\.venv\Scripts\python -m src.main run-worker --concurrency 2
```

---

## Deployment & Distribution Using Docker

When deploying or distributing the worker as a container:

```bash
docker compose up -d
```
You can override the database URL at runtime:
```bash
DATABASE_URL="postgresql://platform:platform@192.168.1.66:5432/platform?schema=public&sslmode=disable" docker compose up -d
```

---

## CLI & Testing Usage

### 1. Create Project & Deployment
```bash
python -m src.main create-project "my-scraper" --description "Quotes crawler"
python -m src.main create-deployment <PROJECT_UUID> "test-crawler:latest"
```

### 2. Enqueue Crawl Run
```bash
python -m src.main enqueue \
  --project-id <PROJECT_UUID> \
  --deployment-id <DEPLOYMENT_UUID> \
  --spider "quotes" \
  --cpu 1.5 \
  --memory "512m" \
  --timeout 1800 \
  --args '{"max_items": 10}'
```

### 3. Inspect Results
```bash
python -m src.main get-run <RUN_UUID>
python -m src.main get-items <RUN_UUID>
python -m src.main get-stats <RUN_UUID>
python -m src.main get-logs <RUN_UUID>
```

---

## Running Tests

Run the full pytest suite:

```bash
pytest -v worker/tests/
```
