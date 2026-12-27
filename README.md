<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="web/public/logo-for-dark-name-side.png" />
  <source media="(prefers-color-scheme: light)" srcset="web/public/logo-for-light-name-side.png" />
  <img src="web/public/logo-for-dark-name-side.png" alt="Maakura" width="380" />
</picture>

<h3>Open-source, self-hosted orchestration platform for Scrapy spiders</h3>

<p>
  Deploy, schedule, chain, and monitor web crawlers at scale — locally with Docker or remotely on AWS ECS and Google Cloud Run.<br />
  Named after <em>maakura</em> (माकुरा), the Nepali word for spider.
</p>

<p>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-AGPL%20v3-blue.svg?style=flat-square" alt="License: AGPL v3" /></a>
  <a href="https://hub.docker.com/r/maakura/web"><img src="https://img.shields.io/badge/Docker-maakura%2Fweb-2496ED?style=flat-square&logo=docker&logoColor=white" alt="Docker Hub" /></a>
  <a href="https://nextjs.org"><img src="https://img.shields.io/badge/Next.js-16-000000?style=flat-square&logo=next.js&logoColor=white" alt="Next.js 16" /></a>
  <a href="https://www.python.org"><img src="https://img.shields.io/badge/Python-3.11+-3776AB?style=flat-square&logo=python&logoColor=white" alt="Python 3.11+" /></a>
  <a href="https://www.postgresql.org"><img src="https://img.shields.io/badge/PostgreSQL-16-4169E1?style=flat-square&logo=postgresql&logoColor=white" alt="PostgreSQL 16" /></a>
</p>

<p>
  <a href="#quick-start">Quick Start</a> •
  <a href="#key-features">Features</a> •
  <a href="#architecture">Architecture</a> •
  <a href="#local-development">Development</a> •
  <a href="#contributing">Contributing</a> •
  <a href="#license">License</a>
</p>

</div>

---

## Why Maakura?

Running Scrapy spiders in production quickly outgrows cron jobs and SSH sessions. You end up rebuilding the same plumbing over and over: container isolation, proxy rotation, log streaming, data exports, retries, QA checks, and team permissions.

**Maakura** gives you a single, self-hosted control plane that handles the entire crawler lifecycle out of the box — with zero vendor lock-in and full control over your infrastructure and data.

- **Zero-code proxy rotation** — manage proxy pools, rotation strategies, and retry status codes in the UI without touching spider code.
- **Hybrid compute** — run crawls in isolated local Docker containers or burst to **AWS ECS Fargate** and **Google Cloud Run Jobs**.
- **Visual workflows** — chain spiders and multi-step pipelines in a drag-and-drop workflow editor.
- **AI-native via MCP** — connect Claude, Cursor, or custom AI agents directly to your platform over the **Model Context Protocol (MCP)** with OAuth 2.1 or API keys.
- **Built for teams** — role-based access control, TOTP 2FA, shareable dataset exports, automated QA checks, and Email/Telegram alerts.

---

## Quick Start

Run the entire stack in under a minute using the prebuilt Docker Hub images (`maakura/web` and `maakura/worker`):

```bash
git clone https://github.com/aakashdhakal/maakura.git
cd maakura

# Create your environment file and set a strong AUTH_SECRET (32+ chars)
cp .env.example .env

# Pull prebuilt images and start PostgreSQL, Web, and Worker
docker compose up -d
```

Open **[http://localhost:3000](http://localhost:3000)** and complete the first-run **Super Admin** setup at `/login`.

> [!TIP]
> To update to the latest release later, run `docker compose pull && docker compose up -d`.

---

## Key Features

### Crawl Operations & Deployments
- **Projects & Spider Registry** — Organize spiders by project, connect GitHub repositories, sync spider catalogs, and build versioned container deployments.
- **Cron Scheduling** — Schedule recurring crawls with cron expressions, per-schedule compute targets, and proxy profile inheritance.
- **Visual Workflows (`/workflows`)** — Build node-based DAG pipelines with React Flow to chain spiders and automate downstream steps.
- **Real-Time Telemetry & Logs** — Stream live container logs, request counts, item throughput, and run status, with dynamic worker concurrency controls in `/settings`.
- **Crash Recovery** — Atomic PostgreSQL job claiming (`FOR UPDATE SKIP LOCKED`) with automatic reconciliation of orphaned containers and interrupted runs.

### Zero-Code Proxy Management (`/proxies`)
Configure and rotate proxies entirely from the UI — no proxy boilerplate needed in your Scrapy spiders:
- Create single-gateway or multi-proxy pools (`http`, `https`, `socks4`, `socks5` with auth) via individual entries or bulk paste, with built-in reachability and latency checks.
- Choose **Round Robin**, **Random**, or **Sticky** rotation, set auto-rotate HTTP status codes (default `403, 429, 503`), and configure `NO_PROXY` bypass domains.
- Assign per-spider defaults and override per manual run or schedule. The worker automatically injects `PlatformProxyMiddleware` into crawler containers.

### Remote Cloud Compute (`/compute`)
Run spiders alongside local Docker on **AWS ECS Fargate / Fargate Spot** and **Google Cloud Run Jobs**:
- Store cloud credentials encrypted at rest with **AES-256-GCM**.
- Assign default compute targets per spider or override per run/schedule.
- Remote containers automatically inherit active proxy profiles and stream scraped items and logs back to `/api/runs/<id>/ingest` using signed per-run HMAC tokens.

### MCP Server & Integrations (`/integrations`, `/api-keys`)
- **MCP Server** — Expose projects, spiders, runs, schedules, deployments, and workflows to AI assistants via OAuth 2.1 URL connect or scoped API keys.
- **Data Exports & QA** — Export scraped datasets as CSV, JSON, or JSONL, generate shareable public links, run automated QA checks, and configure storage backends.
- **Notifications & Ecosystem** — Send customizable Email and Telegram alerts on crawl events, sync GitHub repos, or migrate existing projects from Zyte.
- **Security & RBAC** — Five built-in roles (`Owner`, `Admin`, `Developer`, `Operator`, `Viewer`) with optional TOTP two-factor authentication.

---

## Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                        Web Control Plane                         │
│              Next.js 16 · React 19 · TypeScript                 │
│  ┌──────────┬──────────┬──────────┬───────────┬──────────────┐  │
│  │ Projects │Workflows │   Runs   │  Proxies  │ Compute/MCP  │  │
│  └──────────┴──────────┴──────────┴───────────┴──────────────┘  │
└───────────────────────────┬─────────────────────────────────────┘
                            │ node-postgres (pg)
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
│    │   Queue      │   Docker /   │   Storage    │               │
│    │  Claiming    │   Cloud Run  │  Provider    │               │
│    └──────────────┴──────────────┴──────────────┘               │
└───────────────────────────┬─────────────────────────────────────┘
                            │ Docker Engine API / AWS ECS / GCP Cloud Run
                            ▼
              ┌─────────────────────────────┐
              │    Isolated Spider          │
              │    Containers              │
              │  ┌─────┐  ┌─────┐  ┌─────┐ │
              │  │Run 1│  │Run 2│  │Run N│ │
              │  └─────┘  └─────┘  └─────┘ │
              └─────────────────────────────┘
```

### Tech Stack

| Layer | Technologies |
|-------|--------------|
| **Frontend** | Next.js 16, React 19, TypeScript, Tailwind CSS 4, shadcn/ui, React Flow, TanStack Query |
| **Backend** | Next.js API Routes, `node-postgres` (`pg`), NextAuth v5 |
| **Worker** | Python 3.11+, SQLAlchemy, psycopg, Docker SDK, Typer, structlog |
| **Database** | PostgreSQL 16 |
| **Packaging** | Docker, Docker Compose (`maakura/web`, `maakura/worker`) |

---

## Configuration

Copy [`.env.example`](.env.example) to `.env` and adjust as needed:

| Variable | Description | Default |
|----------|-------------|---------|
| `POSTGRES_USER` | PostgreSQL username | `platform` |
| `POSTGRES_PASSWORD` | PostgreSQL password | `platform` |
| `POSTGRES_DB` | PostgreSQL database name | `platform` |
| `WEB_PORT` | Host port exposed for the web UI | `3000` |
| `AUTH_SECRET` | NextAuth signing secret (**change in production**, 32+ chars) | — |
| `AUTH_URL` | Public base URL of the web app | `http://localhost:3000` |
| `WORKER_ID` | Unique identifier for the worker instance | `worker-1` |
| `MAX_CONCURRENT_RUNS` | Maximum concurrent spider containers per worker | `5` |
| `POLL_INTERVAL_SECONDS` | Job queue polling interval (seconds) | `2.0` |
| `LOG_LEVEL` | Worker log level (`DEBUG`, `INFO`, `WARNING`, `ERROR`) | `INFO` |

> [!NOTE]
> When running web and worker outside Docker, keep `ENCRYPTION_KEY` identical in `web/.env` and `worker/.env` so both services can decrypt stored credentials.

---

## Local Development

### Prerequisites

- [Node.js](https://nodejs.org/) 20+
- [Python](https://www.python.org/) 3.11+
- [Docker](https://www.docker.com/) & Docker Compose
- [PostgreSQL](https://www.postgresql.org/) 16+ (or via Docker Compose)

### 1. Start PostgreSQL

```bash
docker compose up postgres -d
```

### 2. Run the Web Control Plane

```bash
cd web
npm install
npm run db:migrate
npm run dev
```

### 3. Run the Python Worker

```bash
cd worker
python -m venv .venv
source .venv/bin/activate  # Windows: .venv\Scripts\activate
pip install -r requirements.txt

python -m src.main init-db
python -m src.main run-worker --concurrency 2
```

### Running Tests

```bash
# Web (Vitest)
cd web && npm test

# Worker (Pytest)
cd worker && pytest -v tests/
```

---

## CLI & Project Structure

<details>
<summary><strong>Worker & Web CLI commands</strong></summary>

```bash
# Worker CLI (from worker/)
python -m src.main init-db
python -m src.main run-worker --concurrency 2
python -m src.main reconcile
python -m src.main create-project "my-scraper" --description "Description"
python -m src.main create-deployment <PROJECT_UUID> "image:tag"
python -m src.main enqueue --project-id <PROJECT_UUID> --spider "quotes" --cpu 1.5 --memory "512m" --timeout 1800
python -m src.main get-run <RUN_UUID>
python -m src.main get-items <RUN_UUID>
python -m src.main get-logs <RUN_UUID>

# Web scripts (from web/)
npm run dev          # Development server
npm run build        # Production build
npm run start        # Production server
npm run lint         # ESLint
npm run test         # Vitest suite
npm run db:migrate   # Initialize / migrate PostgreSQL schema
```

</details>

<details>
<summary><strong>Repository layout</strong></summary>

```text
maakura/
├── web/                          # Next.js Web Control Plane
│   ├── app/                      # App Router pages & REST/MCP API routes
│   ├── features/                 # Domain modules (projects, runs, workflows, proxies, compute, mcp, qa, storage, integrations, api-keys, ...)
│   ├── components/               # Shared UI components
│   ├── lib/                      # DB pool, schema init, auth, RBAC
│   └── scripts/                  # Migration & utility scripts
├── worker/                       # Python Execution Worker
│   ├── src/
│   │   ├── database/             # SQLAlchemy models & repositories
│   │   ├── docker_runtime/       # Container & image orchestration
│   │   ├── execution/            # Docker & cloud execution backends
│   │   ├── notifications/        # Alert dispatchers
│   │   ├── queue/                # PostgreSQL SKIP LOCKED queue
│   │   ├── registry/             # Container registry client
│   │   ├── scrapy_integration/   # Feed, telemetry & proxy middleware injection
│   │   ├── storage/              # Local & object storage providers
│   │   ├── worker/               # Scheduler, cron, builder & reconciler
│   │   └── zyte/                 # Zyte integration
│   ├── sample_spider/            # Reference Scrapy project
│   └── tests/                    # Pytest test suite
├── docker-compose.yml            # Self-hosted deployment stack
├── .env.example                  # Environment template
└── LICENSE                       # GNU AGPL-3.0
```

</details>

---

## Contributing

Contributions, bug reports, and feature ideas are warmly welcome!

1. Fork the repository and create a branch from `main` (`git checkout -b feat/your-feature`).
2. Make your changes and add tests where appropriate.
3. Verify linting and tests pass (`cd web && npm run lint && npm test`, `cd worker && pytest`).
4. Open a Pull Request describing the motivation and changes.

By contributing to Maakura, you agree that your contributions will be licensed under the [GNU Affero General Public License v3.0 (AGPL-3.0)](LICENSE).

### Reporting Issues & Security

- **Bugs & Feature Requests:** Please open an issue on [GitHub Issues](https://github.com/aakashdhakal/maakura/issues).
- **Security Vulnerabilities:** Please avoid opening public issues for security-sensitive bugs — use GitHub's private security advisory reporting or contact the maintainers directly.

---

## License

Maakura is free and open-source software licensed under the **GNU Affero General Public License v3.0 (AGPL-3.0)** — an [OSI-approved open source license](https://opensource.org/license/agpl-3-0).

You are free to use, study, modify, and redistribute this software under the terms of the AGPL-3.0. If you modify the software and make it available to users over a network (such as a hosted or managed service), you must also make the corresponding source code of your modified version available under the AGPL-3.0.

See [LICENSE](LICENSE) for the full text.
