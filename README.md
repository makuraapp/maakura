<div align="center">

<img src="web/public/logo-for-dark-name-side.png" alt="Maakura Logo" width="400" />

# Maakura

A self-hosted, scalable web scraping orchestration platform — named after the Nepali word for spider.

[![License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Next.js](https://img.shields.io/badge/Next.js-16-black?logo=next.js)](https://nextjs.org)
[![Python](https://img.shields.io/badge/Python-3.11+-3776AB?logo=python)](https://www.python.org)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql)](https://www.postgresql.org)
[![Docker](https://img.shields.io/badge/Docker-24-2496ED?logo=docker)](https://www.docker.com)

</div>

---

## Overview

Maakura provides a complete control plane for managing, deploying, and monitoring Scrapy crawlers at scale. It handles the entire lifecycle — from defining crawlers and scheduling runs to collecting extracted data and exporting results — all through a modern web interface.

### Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                        Web Control Plane                         │
│              Next.js 16 · React 19 · TypeScript                 │
│    ┌──────────┬──────────┬──────────┬──────────┬──────────┐     │
│    │Dashboard │ Projects │  Spiders │   Runs   │ Proxies  │     │
│    └──────────┴──────────┴──────────┴──────────┴──────────┘     │
└───────────────────────────┬─────────────────────────────────────┘
                            │ Prisma ORM
                            ▼
                   ┌────────────────┐
                   │   PostgreSQL   │
                   │   16 Alpine    │
                   └────────┬───────┘
                            │ Atomic Queue (FOR UPDATE SKIP LOCKED)
                            ▼
┌───────────────────────────┬─────────────────────────────────────┐
│                     Python Worker                               │
│          SQLAlchemy · Docker SDK · asyncio                       │
│    ┌──────────────┬──────────────┬──────────────┐               │
│    │   Queue      │   Docker     │   Storage    │               │
│    │  Claiming    │  Runtime     │  Provider    │               │
│    └──────────────┴──────────────┴──────────────┘               │
└───────────────────────────┬─────────────────────────────────────┘
                            │ Docker Engine API
                            ▼
              ┌─────────────────────────────┐
              │    Isolated Spider          │
              │    Containers              │
              │  ┌─────┐  ┌─────┐  ┌─────┐ │
              │  │Run 1│  │Run 2│  │Run N│ │
              │  └─────┘  └─────┘  └─────┘ │
              └─────────────────────────────┘
```

---

## Features

| Feature | Description |
|---------|-------------|
| **Project Management** | Organize crawlers into projects with team access controls |
| **Spider Registry** | Register and version-control Scrapy spider deployments |
| **Crawl Scheduling** | Cron-based scheduling with configurable triggers and proxy inheritance |
| **Proxy Profiles & Pools** | UI-managed proxy pools, rotation strategies, per-spider default profiles, and transparent Scrapy middleware injection |
| **Remote Cloud Containers** | Run spiders on AWS ECS Fargate or Google Cloud Run Jobs alongside local Docker with HTTPS item/log streaming |
| **Real-time Monitoring** | Live logs, request telemetry, progress tracking, and crawl statistics |
| **Data Export** | CSV, JSON, and JSONL exports with shareable public links |
| **Team Collaboration** | Role-based access control (Owner, Admin, Developer, Operator, Viewer) |
| **QA System** | Automated quality checks on extracted data |
| **Docker Isolation** | Each crawl runs in a resource-limited, isolated container |
| **Crash Recovery** | Automatic reconciliation of orphaned containers and interrupted runs |
| **API Integration** | Connect external services and webhooks |

---

## Proxy Management

Maakura lets you configure and rotate proxies entirely from the UI — **no proxy code required in your Scrapy spiders**:

1. **Create Proxy Profiles (`/proxies`):**
   - Add a single gateway URL or a multi-proxy pool (individual entries or bulk paste) supporting `http`, `https`, `socks4`, and `socks5` with authentication.
   - Test proxy reachability and latency directly from the dialog.
   - Configure **rotation strategy** (`Round Robin`, `Random`, or `Sticky`), **auto-rotate HTTP status codes** (default `403, 429, 503`), and **bypass domains (`NO_PROXY`)**.
2. **Assign Per-Spider Defaults (Spider Settings):**
   - Each spider can have its own default proxy profile (e.g., Spider 1 → Residential US Pool, Spider 2 → Datacenter EU Pool, Spider 3 → Direct).
3. **Run & Schedule Precedence:**
   - **Manual runs** pre-select the spider's default profile and let you switch to another profile, an ad-hoc custom pool, or **None (Direct)** for that run.
   - **Scheduled runs** default to **"Use Spider Default"** and can optionally override with a specific profile per schedule.
4. **Zero-Code Scrapy Execution:**
   - The worker mounts `PlatformProxyMiddleware` into the crawler container automatically (alongside `HTTP_PROXY`/`HTTPS_PROXY`/`NO_PROXY`), handling pool rotation and status-code retries transparently.

---

## Remote Cloud Containers (AWS ECS & Google Cloud Run)

In addition to local Docker containers, Maakura can execute crawlers remotely on **AWS ECS Fargate / Fargate Spot** and **Google Cloud Run Jobs**:

1. **Add Compute Targets (`/compute`):** Configure AWS ECS (cluster, task definition, VPC subnets, IAM credentials) or Google Cloud Run Jobs (GCP project, region, job name, Service Account JSON). Credentials are encrypted with AES-256-GCM.
2. **Assign Per-Spider or Per-Run:** Set a default compute target in **Spider Settings**, or override per run in the **Run Spider** / **Schedule** dialogs.
3. **Zero-Code Streaming & Proxies:** Remote containers automatically inject `PlatformProxyMiddleware` (when a proxy profile is active) and stream scraped items and logs back to `/api/runs/<id>/ingest` using a signed per-run HMAC token.

---

## Tech Stack

| Layer | Technology |
|-------|------------|
| **Frontend** | Next.js 16, React 19, Tailwind CSS 4, shadcn/ui |
| **Backend** | Next.js API Routes, Prisma ORM, NextAuth v5 |
| **Worker** | Python 3.11+, SQLAlchemy, Docker SDK |
| **Database** | PostgreSQL 16 |
| **Infrastructure** | Docker, Docker Compose |

---

## Getting Started

### Prerequisites

- [Node.js](https://nodejs.org/) 18+
- [Python](https://www.python.org/) 3.11+
- [Docker](https://www.docker.com/) & Docker Compose
- [PostgreSQL](https://www.postgresql.org/) 16+

### Local Development (without Docker)

From the repository root, `npm run dev` starts the whole stack:

```bash
npm run dev
```

- `predev` starts a user-space PostgreSQL instance at `127.0.0.1:5432` (data in `~/.local/pg/data`, no sudo/Docker required).
- Web control plane: [http://localhost:3000](http://localhost:3000)
- Python worker: runs directly from `worker/.venv` against the same database.
- Cloudflare tunnel: a quick tunnel URL is printed in the log (set `TUNNEL_TOKEN` to use a named tunnel instead).
- First login: there are no seeded users — complete the **Super Admin** setup at `/login`.
- Configuration lives in `web/.env` and `worker/.env` (both gitignored). Keep `ENCRYPTION_KEY` identical in both.
- `npm run db:init` re-runs schema initialization for both services.

One-time setup on a fresh machine: install web deps (`cd web && npm install`), worker deps (`cd worker && .venv/bin/pip install -r requirements.txt`), and PostgreSQL binaries (or use Docker Compose below).

### Quick Start (Docker)

The fastest way to get running:

```bash
# Clone the repository
git clone https://github.com/aakashdhakal/maakura.git
cd maakura

# Copy environment variables
cp .env.example .env

# Start all services
docker compose up -d
```

The platform will be available at [http://localhost:3000](http://localhost:3000).

### Local Development

#### 1. Database

```bash
# Start only PostgreSQL
docker compose up postgres -d

# Wait for healthy status, then initialize
cd web
npx prisma db push
```

#### 2. Web Control Plane

```bash
cd web
npm install
npm run dev
```

#### 3. Python Worker

```bash
cd worker
python -m venv .venv
source .venv/bin/activate  # Windows: .venv\Scripts\activate
pip install -r requirements.txt

# Initialize database tables
python -m src.main init-db

# Start the worker
python -m src.main run-worker --concurrency 2
```

---

## Configuration

### Environment Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `POSTGRES_USER` | Database username | `platform` |
| `POSTGRES_PASSWORD` | Database password | `platform` |
| `POSTGRES_DB` | Database name | `platform` |
| `AUTH_SECRET` | NextAuth secret (min 32 chars) | — |
| `AUTH_URL` | App base URL | `http://localhost:3000` |
| `MAX_CONCURRENT_RUNS` | Worker concurrency limit | `5` |
| `POLL_INTERVAL_SECONDS` | Queue polling interval | `2.0` |

See [`.env.example`](.env.example) for the full list.

---

## Project Structure

```
maakura/
├── web/                          # Next.js Web Control Plane
│   ├── app/                      # App Router routes
│   │   ├── (dashboard)/          # Dashboard, projects, runs, proxies, settings
│   │   ├── api/                  # API endpoints
│   │   ├── login/                # Auth pages
│   │   └── share/                # Public export links
│   ├── features/                 # Feature modules
│   │   ├── crawlers/             # Spider definitions
│   │   ├── deployments/          # Container images
│   │   ├── exports/              # Data export & sharing
│   │   ├── projects/             # Project organization
│   │   ├── proxies/              # Proxy profiles & pools
│   │   ├── runs/                 # Crawl execution
│   │   ├── schedules/            # Cron scheduling
│   │   └── ...
│   ├── components/               # Shared UI components
│   ├── lib/                      # Utilities, auth, RBAC
│   └── prisma/                   # Schema & migrations
│
├── worker/                       # Python Execution Worker
│   ├── src/
│   │   ├── database/             # Models & repositories
│   │   ├── docker_runtime/       # Container orchestration
│   │   ├── execution/            # Run lifecycle
│   │   ├── queue/                # Job queue (SKIP LOCKED)
│   │   ├── registry/             # Image registry client
│   │   ├── scrapy_integration/   # Feed, telemetry & proxy middleware injection
│   │   ├── storage/              # File storage
│   │   └── worker/               # Scheduler & reconciler
│   ├── sample_spider/            # Reference Scrapy project
│   └── tests/                    # Test suite
│
├── docker-compose.yml            # Production deployment
└── .env.example                  # Environment template
```

---

## CLI Commands

### Worker

```bash
# Initialize database
python -m src.main init-db

# Create a project
python -m src.main create-project "my-scraper" --description "Description"

# Create a deployment
python -m src.main create-deployment <PROJECT_UUID> "image:tag"

# Enqueue a crawl run
python -m src.main enqueue \
  --project-id <PROJECT_UUID> \
  --spider "quotes" \
  --cpu 1.5 \
  --memory "512m" \
  --timeout 1800

# Inspect results
python -m src.main get-run <RUN_UUID>
python -m src.main get-items <RUN_UUID>
python -m src.main get-logs <RUN_UUID>
```

### Web

```bash
npm run dev          # Start development server
npm run build        # Build for production
npm run start        # Start production server
npm run lint         # Run ESLint
npm run test         # Run tests
```

---

## Testing

```bash
# Web tests
cd web
npm test

# Worker tests
cd worker
pytest -v tests/
```

---

## Deployment

### Docker Compose (Production)

```bash
# Build and start all services
docker compose up -d --build

# View logs
docker compose logs -f

# Stop services
docker compose down
```

### Custom Registry

Override images in your `docker-compose.yml`:

```yaml
services:
  web:
    image: your-registry/platform-web:latest
  worker:
    image: your-registry/platform-worker:latest
```

---

## Contributing

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/amazing`)
3. Commit changes (`git commit -m 'Add amazing feature'`)
4. Push to branch (`git push origin feature/amazing`)
5. Open a Pull Request

---

## License

This project is licensed under the MIT License — see the [LICENSE](LICENSE) file for details.
