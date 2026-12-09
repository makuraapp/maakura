from __future__ import annotations

from concurrent.futures import Future, ThreadPoolExecutor
import signal
import time
from typing import Dict, Optional
import uuid

import structlog

from src.config import settings
from src.queue.postgres_queue import PostgresJobQueue
from src.worker.cron_scheduler import CronScheduler
from src.worker.deployment_builder import DeploymentBuilder
from src.worker.reconciler import Reconciler
from src.worker.runner import RunRunner
from src.worker.zyte_syncer import ZyteSyncer

logger = structlog.get_logger(__name__)


class WorkerScheduler:
    """
    Manages concurrency pool, periodic cron schedule dispatching,
    automated crawler Docker deployment building, polls PostgreSQL job queue
    for new crawl runs, dispatches executions to RunRunner, and handles graceful worker shutdown.
    """

    def __init__(
        self,
        runner: RunRunner,
        queue: PostgresJobQueue,
        reconciler: Reconciler,
        cron_scheduler: Optional[CronScheduler] = None,
        deployment_builder: Optional[DeploymentBuilder] = None,
        zyte_syncer: Optional[ZyteSyncer] = None,
        worker_id: Optional[str] = None,
        max_concurrency: Optional[int] = None,
        poll_interval: Optional[float] = None,
        reconcile_interval: Optional[float] = None,
        cron_interval: Optional[float] = None,
    ):
        self.runner = runner
        self.queue = queue
        self.reconciler = reconciler
        self.cron_scheduler = cron_scheduler
        self.deployment_builder = deployment_builder
        self.zyte_syncer = zyte_syncer or ZyteSyncer()
        self.worker_id = worker_id or settings.worker_id
        self.max_concurrency = max_concurrency or settings.max_concurrent_runs
        self.poll_interval = poll_interval or settings.poll_interval_seconds
        self.reconcile_interval = reconcile_interval or settings.reconcile_interval_seconds
        self.cron_interval = cron_interval or 2.0
        self.deployment_reconcile_interval = 60.0
        self.zyte_sync_interval = 5.0

        self._executor = ThreadPoolExecutor(
            max_workers=max(self.max_concurrency, 64), thread_name_prefix="crawl-worker"
        )
        self._effective_max_concurrency = self.max_concurrency
        self._concurrency_refresh_interval = 10.0
        self._last_concurrency_refresh_time = 0.0
        self._active_runs: Dict[uuid.UUID, Future] = {}
        self._running = False
        self._last_reconcile_time = 0.0
        self._last_cron_time = 0.0
        self._last_deployment_reconcile_time = 0.0
        self._last_zyte_sync_time = 0.0

    def start(self) -> None:
        """Starts the worker scheduling loop."""
        self._running = True
        log = logger.bind(
            worker_id=self.worker_id,
            max_concurrency=self.max_concurrency,
        )
        log.info("worker_started")

        # Initial reconciliation on worker startup
        try:
            log.info("running_startup_reconciliation")
            self.reconciler.reconcile()
            if self.deployment_builder:
                self.deployment_builder.recover_orphaned_deployments()
            self._last_reconcile_time = time.monotonic()
        except Exception as e:
            log.error("startup_reconciliation_failed", error=str(e))

        # Register signal handlers for graceful stop
        def handle_shutdown(signum, frame):
            log.info("shutdown_signal_received", signal=signum)
            self.stop()

        try:
            signal.signal(signal.SIGINT, handle_shutdown)
            signal.signal(signal.SIGTERM, handle_shutdown)
        except (ValueError, AttributeError):
            # Not in main thread or non-standard environment
            pass

        while self._running:
            try:
                now = time.monotonic()

                # 1. Clean up completed runs
                self._check_completed_runs()

                # 2. Check and dispatch due cron schedules
                if self.cron_scheduler and (now - self._last_cron_time >= self.cron_interval):
                    self.cron_scheduler.process_due_schedules()
                    self._last_cron_time = now

                # 3. Periodic reconciliation
                if now - self._last_reconcile_time >= self.reconcile_interval:
                    self.reconciler.reconcile(active_worker_run_ids=set(self._active_runs.keys()))
                    self._last_reconcile_time = now

                # 3b. Periodic Zyte Scrapy Cloud runs status synchronization
                if now - self._last_zyte_sync_time >= self.zyte_sync_interval:
                    try:
                        self.zyte_syncer.sync_active_runs()
                    except Exception as ze:
                        log.error("zyte_sync_error", error=str(ze))
                    self._last_zyte_sync_time = now

                # 4. Check and build any queued deployments
                if self.deployment_builder:
                    # Mark stale/stuck deployments as FAILED so they don't appear stuck forever
                    if now - self._last_deployment_reconcile_time >= self.deployment_reconcile_interval:
                        try:
                            self.deployment_builder.reconcile_stale_deployments()
                        except Exception as e:
                            log.error("stale_deployment_reconcile_failed", error=str(e))
                        self._last_deployment_reconcile_time = now

                    built = self.deployment_builder.process_queued_deployments()
                    if built > 0:
                        continue  # Check for more deployments or runs immediately

                # 5. Refresh dynamic global concurrency setting and claim queued run if capacity available
                if now - self._last_concurrency_refresh_time >= self._concurrency_refresh_interval:
                    self._refresh_max_concurrency()
                    self._last_concurrency_refresh_time = now

                available_slots = self._effective_max_concurrency - len(self._active_runs)
                if available_slots > 0:
                    claimed_run = self.queue.claim_next_run(self.worker_id)
                    if claimed_run:
                        log.info(
                            "claimed_run",
                            run_id=str(claimed_run.id),
                            spider=claimed_run.spider_name,
                            active_count=len(self._active_runs) + 1,
                        )
                        run_id = claimed_run.id
                        future = self._executor.submit(self.runner.run, run_id)
                        self._active_runs[run_id] = future
                        continue  # Immediately check if more capacity / runs available

                time.sleep(self.poll_interval)
            except Exception as e:
                log.error("scheduler_loop_error", error=str(e), exc_info=True)
                time.sleep(self.poll_interval)

        # Shutdown executor
        log.info("shutting_down_executor", active_runs_count=len(self._active_runs))
        self._executor.shutdown(wait=True)
        log.info("worker_stopped")

    def _refresh_max_concurrency(self) -> None:
        """Reads MAX_CONCURRENT_RUNS from system_settings so global concurrency can be adjusted live."""
        try:
            from sqlalchemy import text
            from src.database.session import get_db_session

            with get_db_session() as db:
                row = db.execute(
                    text("SELECT value FROM system_settings WHERE key = 'MAX_CONCURRENT_RUNS' LIMIT 1")
                ).fetchone()
                if row and row[0]:
                    parsed = int(str(row[0]).strip())
                    if parsed >= 1:
                        if parsed != self._effective_max_concurrency:
                            logger.info(
                                "updated_max_concurrency",
                                previous=self._effective_max_concurrency,
                                current=parsed,
                            )
                        self._effective_max_concurrency = parsed
                        return
        except Exception:
            pass
        self._effective_max_concurrency = self.max_concurrency

    def _check_completed_runs(self) -> None:
        """Removes finished futures from active map."""
        completed_ids = []
        for run_id, future in self._active_runs.items():
            if future.done():
                completed_ids.append(run_id)
                try:
                    status = future.result()
                    logger.info(
                        "run_future_finished",
                        run_id=str(run_id),
                        final_status=status.value if hasattr(status, "value") else str(status),
                    )
                except Exception as e:
                    logger.error("run_future_failed", run_id=str(run_id), error=str(e))

        for rid in completed_ids:
            self._active_runs.pop(rid, None)

    def stop(self) -> None:
        """Signals scheduler to stop."""
        self._running = False
