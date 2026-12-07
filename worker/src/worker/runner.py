from __future__ import annotations

import datetime
import json
import threading
import time
from typing import Any, Callable, Dict, List, Optional
import uuid

import structlog

from src.database.models import RunStatus, utc_now
from src.database.repository import Repository
from src.notifications.constants import RUN_STATUS_EVENT
from src.execution.interface import ExecutionBackend, ExecutionResult
from src.notifications.notify import notify_run_event
from src.scrapy_integration.collector import ScrapyCollector
from src.storage.local import LocalStorageProvider
from src.storage.providers.factory import StorageFactory
from src.storage.providers.postgres import PostgresCrawlStorage

logger = structlog.get_logger(__name__)

# Batch size for streaming items into storage provider
STORAGE_BATCH_SIZE = 500


class RunExecutionTask:
    """Encapsulates the lifecycle of executing a single CrawlRun from QUEUED to terminal state."""

    def __init__(
        self,
        run_id: uuid.UUID,
        session_factory: Callable,
        backend: ExecutionBackend,
        storage_provider: LocalStorageProvider,
    ):
        self.run_id = run_id
        self.session_factory = session_factory
        self.backend = backend
        self.storage = storage_provider

    def _flush_logs(
        self, run_id: uuid.UUID, log_buffer: list[tuple[str, str, datetime.datetime]]
    ):
        if not log_buffer:
            return
        try:
            with self.session_factory() as session:
                repo = Repository(session)
                repo.save_logs_batch(run_id, log_buffer)
                session.commit()
            log_buffer.clear()
        except Exception as e:
            logger.error("flush_logs_failed", run_id=str(run_id), error=str(e))

    def execute(self) -> RunStatus:
        run_id = self.run_id
        log = logger.bind(run_id=str(run_id))

        # 1. Fetch run info
        with self.session_factory() as session:
            repo = Repository(session)
            run_obj = repo.get_run(run_id)
            if not run_obj:
                log.error("run_not_found")
                return RunStatus.FAILED
            log = log.bind(
                project_id=str(run_obj.project_id),
                deployment_id=str(run_obj.deployment_id),
                spider_name=run_obj.spider_name,
                image=run_obj.deployment.image if run_obj.deployment else "unknown",
            )
            log.info("run_claimed")

        # Buffer for database logs with real-time periodic and threshold flushing
        log_buffer: list[tuple[str, str, datetime.datetime]] = []
        log_lock = threading.Lock()
        last_flush_time = [time.time()]

        def flush_pending_logs():
            with log_lock:
                if not log_buffer:
                    return
                to_flush = list(log_buffer)
                log_buffer.clear()
                last_flush_time[0] = time.time()
            self._flush_logs(run_id, to_flush)

        def handle_log_stream(stream: str, line: str):
            ts = utc_now()
            lines_to_add = []
            for subline in line.splitlines():
                subline = subline.strip("\r")
                if subline:
                    lines_to_add.append((stream, subline, ts))
            if not lines_to_add:
                return

            with log_lock:
                log_buffer.extend(lines_to_add)
                now = time.time()
                if len(log_buffer) >= 3 or (now - last_flush_time[0]) >= 0.2:
                    to_flush = list(log_buffer)
                    log_buffer.clear()
                    last_flush_time[0] = now
                else:
                    to_flush = None

            if to_flush:
                self._flush_logs(run_id, to_flush)

        # Background thread to ensure any single log line is flushed within 500ms
        stop_flusher = threading.Event()
        def periodic_flusher():
            while not stop_flusher.wait(0.5):
                flush_pending_logs()

        flusher_thread = threading.Thread(target=periodic_flusher, daemon=True)
        flusher_thread.start()

        streamed_item_count = 0

        def handle_item_stream(new_items: List[Dict[str, Any]]):
            nonlocal streamed_item_count
            if not new_items:
                return
            try:
                with self.session_factory() as session:
                    repo = Repository(session)
                    for i in range(0, len(new_items), STORAGE_BATCH_SIZE):
                        batch = new_items[i : i + STORAGE_BATCH_SIZE]
                        repo.save_items_batch(run_id, batch)
                    streamed_item_count += len(new_items)
                    repo.update_run_item_count(run_id, streamed_item_count)
                    session.commit()
                    log.info("items_streamed_live", count=len(new_items), total=streamed_item_count)
            except Exception as stream_err:
                log.warning("stream_item_save_warning", error=str(stream_err))

        streamed_request_count = 0

        def handle_request_stream(new_requests: List[Dict[str, Any]]):
            nonlocal streamed_request_count
            if not new_requests:
                return
            try:
                with self.session_factory() as session:
                    repo = Repository(session)
                    for i in range(0, len(new_requests), STORAGE_BATCH_SIZE):
                        batch = new_requests[i : i + STORAGE_BATCH_SIZE]
                        repo.save_requests_batch(run_id, batch)
                    streamed_request_count += len(new_requests)
                    session.commit()
                    log.info("requests_streamed_live", count=len(new_requests), total=streamed_request_count)
            except Exception as stream_err:
                log.warning("stream_request_save_warning", error=str(stream_err))

        # 2. Transition to RUNNING as execution begins
        with self.session_factory() as session:
            repo = Repository(session)
            repo.update_run_status(run_id, RunStatus.RUNNING)
            session.commit()
            log.info("run_started", status=RunStatus.RUNNING.value)
            notify_run_event(run_id, "run_started")

        # 3. Execute in backend (local Docker or remote AWS ECS / GCP Cloud Run)
        active_backend: ExecutionBackend = self.backend
        result: Optional[ExecutionResult] = None
        try:
            with self.session_factory() as session:
                repo = Repository(session)
                run_obj = repo.get_run(run_id)
                dep_obj = run_obj.deployment

                compute_target_id = getattr(run_obj, "compute_target_id", None)
                if compute_target_id:
                    target = repo.get_compute_target(compute_target_id)
                    if not target:
                        result = ExecutionResult(
                            exit_code=-1,
                            is_startup_failure=True,
                            error="Assigned compute target was not found or is disabled.",
                        )
                    elif target.type == "aws_ecs":
                        from src.execution.aws_ecs_backend import AwsEcsExecutionBackend
                        active_backend = AwsEcsExecutionBackend(target)
                    elif target.type == "gcp_cloud_run":
                        from src.execution.gcp_cloud_run_backend import GcpCloudRunExecutionBackend
                        active_backend = GcpCloudRunExecutionBackend(target)

                if result is None:
                    result = active_backend.execute_run(
                        run=run_obj,
                        deployment=dep_obj,
                        log_callback=handle_log_stream,
                        item_callback=handle_item_stream,
                        request_callback=handle_request_stream,
                    )
                    if run_obj.container_id:
                        session.commit()
                log.info(
                    "container_exited",
                    exit_code=result.exit_code,
                    is_timeout=result.is_timeout,
                    is_cancelled=result.is_cancelled,
                    is_lost=result.is_lost,
                )
        except Exception as e:
            log.error("execution_exception", error=str(e), exc_info=True)
            result = ExecutionResult(exit_code=-1, error=f"Execution failure: {e}")
        finally:
            # Stop periodic log flusher and flush remaining logs
            stop_flusher.set()
            flusher_thread.join(timeout=1.0)
            flush_pending_logs()

        # 4. Ingest Scraped Items into Configured Storage Provider and Database
        items_file = self.storage.get_items_file(run_id)
        items = ScrapyCollector.read_items_from_jsonl(items_file)

        # Fallback 1: Check other .jsonl or .json files in the run directory
        if not items:
            run_dir = self.storage.get_run_dir(run_id)
            for p in run_dir.glob("*.jsonl"):
                if p != items_file:
                    items = ScrapyCollector.read_items_from_jsonl(p)
                    if items:
                        break
            if not items:
                for p in run_dir.glob("*.json"):
                    if p.name != "stats.json":
                        try:
                            with open(p, "r", encoding="utf-8") as jf:
                                data = json.load(jf)
                                if isinstance(data, list):
                                    items = [x for x in data if isinstance(x, dict)]
                                elif isinstance(data, dict):
                                    items = [data]
                                if items:
                                    break
                        except Exception:
                            pass

        # Fallback 2: Parse items from full run logs
        if not items:
            raw_log = self.storage.read_log(run_id)
            if raw_log:
                items = ScrapyCollector.extract_items_from_logs(raw_log.splitlines())

        if items:
            log.info("items_collected", count=len(items))

        storage_error: Optional[str] = None
        try:
            with self.session_factory() as session:
                repo = Repository(session)
                run_obj = repo.get_run(run_id)
                storage_instance = StorageFactory.create_and_open(run_obj, self.session_factory)

                # If external storage (filesystem or s3), write all items to external storage
                if items and not isinstance(storage_instance, PostgresCrawlStorage):
                    for i in range(0, len(items), STORAGE_BATCH_SIZE):
                        batch = items[i : i + STORAGE_BATCH_SIZE]
                        storage_instance.write_items(batch)

                # For PostgreSQL crawl_items table: only insert un-streamed trailing items if any
                trailing_items = items[streamed_item_count:] if len(items) > streamed_item_count else []
                if trailing_items:
                    for i in range(0, len(trailing_items), STORAGE_BATCH_SIZE):
                        batch = trailing_items[i : i + STORAGE_BATCH_SIZE]
                        repo.save_items_batch(run_id, batch)

                # Finalize storage output
                final_output = storage_instance.finalize()

                # Update CrawlRun with output metadata and final item_count
                total_items = max(
                    len(items),
                    streamed_item_count + len(trailing_items),
                    final_output.item_count,
                    int(getattr(run_obj, "item_count", 0) or 0),
                )
                repo.update_run_output(
                    run_id=run_id,
                    item_count=total_items,
                    output_format=final_output.output_format,
                    output_location=final_output.output_location,
                    output_size_bytes=final_output.output_size_bytes,
                )
                session.commit()
                log.info(
                    "storage_finalized",
                    item_count=total_items,
                    output_format=final_output.output_format,
                    output_location=final_output.output_location,
                    output_size_bytes=final_output.output_size_bytes,
                )

                # Persist any trailing un-streamed requests from requests.jsonl
                try:
                    requests_file = self.storage.get_run_dir(run_id) / "requests.jsonl"
                    if requests_file.exists():
                        all_recorded_requests: List[Dict[str, Any]] = []
                        with open(requests_file, "r", encoding="utf-8", errors="replace") as rf:
                            for rline in rf:
                                rline = rline.strip()
                                if not rline:
                                    continue
                                try:
                                    rdata = json.loads(rline)
                                    if isinstance(rdata, dict) and rdata.get("url"):
                                        all_recorded_requests.append(rdata)
                                except Exception:
                                    pass
                        trailing_requests = (
                            all_recorded_requests[streamed_request_count:]
                            if len(all_recorded_requests) > streamed_request_count
                            else []
                        )
                        if trailing_requests:
                            for i in range(0, len(trailing_requests), STORAGE_BATCH_SIZE):
                                batch = trailing_requests[i : i + STORAGE_BATCH_SIZE]
                                repo.save_requests_batch(run_id, batch)
                            session.commit()
                            log.info("trailing_requests_saved", count=len(trailing_requests))
                except Exception as req_err:
                    log.warning("failed_saving_trailing_requests", error=str(req_err))
        except Exception as e:
            log.error("storage_persistence_failed", error=str(e), exc_info=True)
            # If external storage failed, fallback to persisting items directly to DB crawl_items
            if items:
                try:
                    with self.session_factory() as session:
                        repo = Repository(session)
                        for i in range(0, len(items), STORAGE_BATCH_SIZE):
                            batch = items[i : i + STORAGE_BATCH_SIZE]
                            repo.save_items_batch(run_id, batch)
                        repo.update_run_output(
                            run_id=run_id,
                            item_count=len(items),
                            output_format="JSONL",
                            output_location="postgres://crawl_items",
                            output_size_bytes=None,
                        )
                        session.commit()
                        log.info("db_fallback_items_persisted", count=len(items))
                except Exception as db_err:
                    log.error("db_fallback_persist_failed", error=str(db_err), exc_info=True)
                    storage_error = f"Storage persistence failure: {e}"
            else:
                storage_error = f"Storage persistence failure: {e}"

        # 5. Ingest Stats into DB
        stats = result.stats if result else {}
        if stats:
            with self.session_factory() as session:
                repo = Repository(session)
                repo.save_or_update_stats(run_id, stats)
                session.commit()
                log.info("stats_collected")

        # 6. Determine final run status
        final_status = RunStatus.FAILED
        combined_error = result.error
        if storage_error:
            combined_error = f"{combined_error or ''}\n{storage_error}".strip()

        if result.is_lost:
            final_status = RunStatus.LOST
        elif result.is_cancelled:
            final_status = RunStatus.CANCELLED
        elif result.is_timeout:
            final_status = RunStatus.TIMEOUT
        elif result.is_startup_failure:
            final_status = RunStatus.STARTUP_FAILED
        elif result.exit_code == 0 and not storage_error:
            final_status = RunStatus.SUCCEEDED
        else:
            final_status = RunStatus.FAILED

        # 7. Check if non-deterministic infrastructure failure is retryable
        is_retried = False
        if final_status == RunStatus.FAILED and combined_error:
            err_lower = combined_error.lower()
            if "pull failed" in err_lower or "daemon unavailable" in err_lower or "cannot connect to the docker daemon" in err_lower:
                with self.session_factory() as session:
                    repo = Repository(session)
                    if repo.retry_run(run_id, error_reason=combined_error):
                        session.commit()
                        is_retried = True
                        log.info("run_retried_due_to_infra_failure", error=combined_error)

        # 8. If not retried, atomically finalize run in DB
        if not is_retried:
            with self.session_factory() as session:
                repo = Repository(session)
                repo.finalize_run(
                    run_id=run_id,
                    final_status=final_status,
                    exit_code=result.exit_code,
                    error=combined_error,
                )
                session.commit()
                log.info(
                    "run_finalized",
                    status=final_status.value,
                    exit_code=result.exit_code,
                    items_count=len(items),
                )
                event = RUN_STATUS_EVENT.get(final_status.value, "run_failed")
                notify_run_event(run_id, event)

        # 9. Run QA asynchronously for successful/failed runs (not cancelled/lost)
        if final_status in (RunStatus.SUCCEEDED, RunStatus.FAILED) and not is_retried:
            try:
                from src.worker.qa_runner import QaRunner
                qa_runner = QaRunner(self.session_factory)
                qa_status = qa_runner.run_qa(str(run_id))
                if qa_status:
                    log.info("qa_completed", run_id=str(run_id), qa_status=qa_status)
            except Exception as e:
                log.warning("qa_runner_failed", run_id=str(run_id), error=str(e))

        # 10. Clean up execution container (preserving image)
        log.info("container_cleanup_started")
        try:
            active_backend.cleanup_run(run_id)
            log.info("container_cleanup_completed")
        except Exception as e:
            log.warning("container_cleanup_failed", error=str(e))

        if is_retried:
            return RunStatus.QUEUED
        return final_status

class RunRunner:
    """High-level runner managing run execution."""

    def __init__(
        self,
        execution_backend: ExecutionBackend,
        storage_provider: LocalStorageProvider,
        session_factory: Callable,
    ):
        self.backend = execution_backend
        self.storage = storage_provider
        self.session_factory = session_factory

    def execute_run(self, run_id: uuid.UUID) -> RunStatus:
        task = RunExecutionTask(
            run_id=run_id,
            session_factory=self.session_factory,
            backend=self.backend,
            storage_provider=self.storage,
        )
        return task.execute()

    def run(self, run_id: uuid.UUID) -> RunStatus:
        return self.execute_run(run_id)


