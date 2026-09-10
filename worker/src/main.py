from __future__ import annotations

import json
import logging
import sys
from typing import Optional
import uuid

from rich.console import Console
from rich.table import Table
import structlog
import typer

from src.config import settings
from src.database.connection import get_engine, get_session, get_session_factory, init_db
from src.database.models import RunStatus
from src.database.repository import Repository
from src.docker_runtime.client import DockerClientProvider
from src.docker_runtime.container_manager import ContainerManager
from src.docker_runtime.image_manager import ImageManager
from src.execution.docker_backend import DockerExecutionBackend
from src.queue.postgres_queue import PostgresJobQueue
from src.registry.client import DockerRegistryClient
from src.storage.local import LocalStorageProvider
from src.worker.cron_scheduler import CronScheduler
from src.worker.deployment_builder import DeploymentBuilder
from src.worker.reconciler import Reconciler
from src.worker.runner import RunRunner
from src.worker.scheduler import WorkerScheduler

app = typer.Typer(help="Scrapy Platform Execution Layer CLI & Worker")
console = Console()


def configure_logging(log_level: str = "INFO") -> None:
    logging.basicConfig(
        format="%(message)s",
        stream=sys.stdout,
        level=getattr(logging, log_level.upper(), logging.INFO),
    )
    structlog.configure(
        processors=[
            structlog.stdlib.add_log_level,
            structlog.stdlib.PositionalArgumentsFormatter(),
            structlog.processors.TimeStamper(fmt="iso"),
            structlog.processors.StackInfoRenderer(),
            structlog.processors.format_exc_info,
            structlog.dev.ConsoleRenderer(colors=True),
        ],
        context_class=dict,
        logger_factory=structlog.stdlib.LoggerFactory(),
        wrapper_class=structlog.stdlib.BoundLogger,
        cache_logger_on_first_use=True,
    )


@app.command("init-db")
def cmd_init_db():
    """Initialize database tables."""
    console.print(f"[bold green]Initializing database at {settings.database_url}...[/bold green]")
    engine = get_engine()
    init_db(engine)
    console.print("[bold green]Database tables created successfully.[/bold green]")


@app.command("run-worker")
def cmd_run_worker(
    concurrency: Optional[int] = typer.Option(None, "--concurrency", "-c", help="Max concurrent runs"),
    poll_interval: Optional[float] = typer.Option(None, "--poll-interval", "-p", help="Queue poll interval in seconds"),
):
    """Start the background execution worker."""
    configure_logging(settings.log_level)
    init_db()

    docker_provider = DockerClientProvider()
    docker_client = docker_provider.get_client()

    registry_client = DockerRegistryClient()
    image_manager = ImageManager(docker_client, registry_client)
    container_manager = ContainerManager(docker_client)
    storage_provider = LocalStorageProvider()

    backend = DockerExecutionBackend(
        docker_client=docker_client,
        storage_provider=storage_provider,
        image_manager=image_manager,
        container_manager=container_manager,
    )

    session_factory = get_session_factory()
    queue = PostgresJobQueue(session_factory)
    reconciler = Reconciler(container_manager, session_factory)
    runner = RunRunner(backend, storage_provider, session_factory)
    cron_scheduler = CronScheduler(session_factory, worker_id=settings.worker_id)
    deployment_builder = DeploymentBuilder(session_factory, docker_client=docker_client, worker_id=settings.worker_id)

    scheduler = WorkerScheduler(
        runner=runner,
        queue=queue,
        reconciler=reconciler,
        cron_scheduler=cron_scheduler,
        deployment_builder=deployment_builder,
        worker_id=settings.worker_id,
        max_concurrency=concurrency or settings.max_concurrent_runs,
        poll_interval=poll_interval or settings.poll_interval_seconds,
    )

    scheduler.start()


@app.command("reconcile")
def cmd_reconcile():
    """Run manual reconciliation cycle."""
    init_db()
    docker_provider = DockerClientProvider()
    container_manager = ContainerManager(docker_provider.get_client())
    reconciler = Reconciler(container_manager)
    results = reconciler.reconcile()
    console.print(f"[bold green]Reconciliation complete:[/bold green] {results}")


@app.command("create-project")
def cmd_create_project(
    name: str = typer.Argument(..., help="Project name"),
    description: Optional[str] = typer.Option(None, "--description", "-d", help="Project description"),
):
    """Create a new crawler project."""
    init_db()
    with get_session() as session:
        repo = Repository(session)
        existing = repo.get_project_by_name(name)
        if existing:
            console.print(f"[yellow]Project '{name}' already exists with ID: {existing.id}[/yellow]")
            return
        proj = repo.create_project(name, description)
        console.print(f"[bold green]Project created:[/bold green] ID={proj.id}, Name={proj.name}")


@app.command("create-deployment")
def cmd_create_deployment(
    project_id: uuid.UUID = typer.Argument(..., help="Target project UUID"),
    image: str = typer.Argument(..., help="Docker/OCI image reference, e.g. docker.io/org/crawler:v1"),
    git_commit: Optional[str] = typer.Option(None, "--git-commit", "-g", help="Git commit hash"),
    image_digest: Optional[str] = typer.Option(None, "--digest", help="Image sha256 digest"),
):
    """Create an immutable crawler deployment."""
    init_db()
    with get_session() as session:
        repo = Repository(session)
        proj = repo.get_project(project_id)
        if not proj:
            console.print(f"[red]Error: Project {project_id} not found[/red]")
            raise typer.Exit(1)
        dep = repo.create_deployment(
            project_id=project_id,
            image=image,
            image_digest=image_digest,
            git_commit=git_commit,
        )
        console.print(f"[bold green]Deployment created:[/bold green] ID={dep.id}, Image={dep.image}")


@app.command("enqueue")
def cmd_enqueue(
    project_id: uuid.UUID = typer.Option(..., "--project-id", "-p", help="Project UUID"),
    deployment_id: uuid.UUID = typer.Option(..., "--deployment-id", "-d", help="Deployment UUID"),
    spider: str = typer.Option(..., "--spider", "-s", help="Spider name to crawl"),
    cpu: Optional[float] = typer.Option(None, "--cpu", help="CPU cores limit (e.g. 1.5)"),
    memory: Optional[str] = typer.Option(None, "--memory", "-m", help="Memory limit (e.g. 512m, 2g)"),
    timeout: Optional[int] = typer.Option(None, "--timeout", "-t", help="Timeout in seconds"),
    proxy_url: Optional[str] = typer.Option(None, "--proxy", help="Proxy URL"),
    spider_args_json: Optional[str] = typer.Option(None, "--args", help="Spider args as JSON string"),
):
    """Enqueue a new crawl run."""
    init_db()
    limits = {}
    if cpu is not None:
        limits["cpu"] = cpu
    if memory is not None:
        limits["memory"] = memory

    proxy_cfg = {"enabled": True, "url": proxy_url} if proxy_url else None
    spider_args = json.loads(spider_args_json) if spider_args_json else {}

    with get_session() as session:
        repo = Repository(session)
        run = repo.create_run(
            project_id=project_id,
            deployment_id=deployment_id,
            spider_name=spider,
            resource_limits=limits,
            proxy_config=proxy_cfg,
            spider_args=spider_args,
            timeout_seconds=timeout,
        )
        console.print(
            f"[bold green]Crawl Run enqueued:[/bold green] ID={run.id}, Spider={run.spider_name}, Status={run.status.value}"
        )


@app.command("get-run")
def cmd_get_run(run_id: uuid.UUID = typer.Argument(..., help="Run UUID")):
    """Get status and details of a crawl run."""
    init_db()
    with get_session() as session:
        repo = Repository(session)
        run = repo.get_run(run_id)
        if not run:
            console.print(f"[red]Error: Run {run_id} not found[/red]")
            raise typer.Exit(1)

        table = Table(title=f"Run Details: {run.id}")
        table.add_column("Field", style="cyan")
        table.add_column("Value", style="magenta")

        table.add_row("Status", str(run.status.value))
        table.add_row("Spider", str(run.spider_name))
        table.add_row("Project ID", str(run.project_id))
        table.add_row("Deployment ID", str(run.deployment_id))
        table.add_row("Image", str(run.deployment.image if run.deployment else "N/A"))
        table.add_row("Container ID", str(run.container_id or "None"))
        table.add_row("Worker ID", str(run.worker_id or "None"))
        table.add_row("Exit Code", str(run.exit_code))
        table.add_row("Error", str(run.error or "None"))
        table.add_row("Started At", str(run.started_at or "N/A"))
        table.add_row("Finished At", str(run.finished_at or "N/A"))

        console.print(table)


@app.command("get-logs")
def cmd_get_logs(
    run_id: uuid.UUID = typer.Argument(..., help="Run UUID"),
    limit: int = typer.Option(100, "--limit", "-l", help="Max lines to retrieve"),
):
    """Retrieve logs for a crawl run."""
    init_db()
    storage = LocalStorageProvider()
    # Try reading from local file first
    file_log = storage.read_log(run_id)
    if file_log:
        console.print(file_log)
        return

    # Fallback to DB logs
    with get_session() as session:
        repo = Repository(session)
        logs = repo.get_run_logs(run_id, limit=limit)
        if not logs:
            console.print(f"[yellow]No logs found for run {run_id}[/yellow]")
            return
        for log in logs:
            console.print(f"[{log.stream}] {log.message}", end="")


@app.command("get-items")
def cmd_get_items(
    run_id: uuid.UUID = typer.Argument(..., help="Run UUID"),
    limit: int = typer.Option(50, "--limit", "-l", help="Limit"),
):
    """Retrieve scraped items for a crawl run."""
    init_db()
    with get_session() as session:
        repo = Repository(session)
        items = repo.get_run_items(run_id, limit=limit)
        total = repo.count_run_items(run_id)
        console.print(f"[bold green]Total items scraped:[/bold green] {total}")
        for idx, item in enumerate(items, start=1):
            console.print(f"[bold cyan]Item {idx}:[/bold cyan] {json.dumps(item.item, indent=2)}")


@app.command("get-stats")
def cmd_get_stats(run_id: uuid.UUID = typer.Argument(..., help="Run UUID")):
    """Retrieve Scrapy statistics for a crawl run."""
    init_db()
    with get_session() as session:
        repo = Repository(session)
        stats = repo.get_run_stats(run_id)
        if not stats:
            console.print(f"[yellow]No statistics found for run {run_id}[/yellow]")
            return
        console.print(json.dumps(stats.stats, indent=2))


@app.command("cancel-run")
def cmd_cancel_run(run_id: uuid.UUID = typer.Argument(..., help="Run UUID")):
    """Cancel an active crawl run."""
    init_db()
    docker_provider = DockerClientProvider()
    backend = DockerExecutionBackend(docker_provider.get_client())
    stopped = backend.cancel_run(run_id)
    with get_session() as session:
        repo = Repository(session)
        repo.update_run_status(run_id, RunStatus.CANCELLED)
    console.print(f"[bold green]Run {run_id} cancelled (container stopped={stopped})[/bold green]")


if __name__ == "__main__":
    app()
