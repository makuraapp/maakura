from __future__ import annotations

from datetime import timezone
from typing import Any, Dict, Optional, Set
import uuid
import structlog
from sqlalchemy.orm import Session, sessionmaker

from src.database.connection import get_session_factory
from src.database.models import RunStatus, utc_now
from src.database.repository import Repository
from src.docker_runtime.container_manager import (
    ContainerManager,
    RUN_ID_LABEL,
)
from src.config import settings
from src.notifications.notify import notify_run_event

logger = structlog.get_logger(__name__)


class Reconciler:
    """Reconciles platform-managed Docker containers with PostgreSQL database state."""

    def __init__(
        self,
        container_manager: ContainerManager,
        session_factory: Optional[sessionmaker[Session]] = None,
    ):
        self.container_manager = container_manager
        self.session_factory = session_factory or get_session_factory()
        self.grace_period_seconds = settings.reconciler_grace_period_seconds

    def reconcile(self, active_worker_run_ids: Optional[Set[uuid.UUID]] = None) -> Dict[str, int]:
        """
        Executes a reconciliation cycle:
        1. Identifies orphaned Docker containers and removes them.
        2. Identifies lost runs in database whose containers died or vanished.
        """
        stats = {
            "orphaned_containers_removed": 0,
            "lost_runs_marked": 0,
        }

        # 1. Fetch all platform-managed containers
        try:
            managed_containers = self.container_manager.list_managed_containers()
        except Exception as e:
            logger.error("reconciliation_docker_failed", error=str(e))
            return stats

        container_by_run_id: Dict[uuid.UUID, Any] = {}
        for container in managed_containers:
            labels = container.labels or {}
            run_id_str = labels.get(RUN_ID_LABEL)
            if not run_id_str and container.name and container.name.startswith("crawler-run-"):
                run_id_str = container.name.replace("crawler-run-", "")
            if run_id_str:
                try:
                    rid = uuid.UUID(run_id_str)
                    container_by_run_id[rid] = container
                except ValueError:
                    pass

        # 2. Fetch active DB runs (STARTING or RUNNING)
        with self.session_factory() as session:
            repo = Repository(session)
            active_runs = repo.get_active_runs()
            active_run_ids: Set[uuid.UUID] = {r.id for r in active_runs}

            now = utc_now()
            reconciled_events = []
            # Check active runs whose containers are missing or dead
            for run in active_runs:
                # Skip Zyte cloud runs (managed by Zyte syncer)
                if getattr(run, "provider", "docker") == "zyte":
                    continue

                # Never reconcile or mark runs that are actively executing in our current worker thread pool
                if active_worker_run_ids and run.id in active_worker_run_ids:
                    continue

                container = container_by_run_id.get(run.id)
                if not container:
                    # Allow configurable grace period for newly launched / starting containers while pulling image / compiling
                    started_time = run.started_at or run.created_at or now
                    if started_time.tzinfo is None:
                        started_time = started_time.replace(tzinfo=timezone.utc)
                    curr_now = now if now.tzinfo is not None else now.replace(tzinfo=timezone.utc)
                    elapsed = (curr_now - started_time).total_seconds()
                    if elapsed < self.grace_period_seconds:
                        logger.debug(
                            "reconciler_grace_period_active",
                            run_id=str(run.id),
                            elapsed_seconds=int(elapsed),
                            grace_seconds=self.grace_period_seconds,
                        )
                        continue  # Container is still starting / initializing

                    # Mark as lost only if run has been active beyond grace period
                    logger.warning(
                        "reconciler_found_missing_container_for_active_run",
                        run_id=str(run.id),
                        status=run.status.value,
                        elapsed_seconds=int(elapsed),
                    )
                    run.transition_to(RunStatus.LOST)
                    run.error = "Execution container disappeared before the worker could collect its final result."
                    run.finished_at = utc_now()
                    stats["lost_runs_marked"] += 1
                    reconciled_events.append((run.id, "run_failed"))
                else:
                    # Check container state
                    try:
                        container.reload()
                        if container.status in {"dead", "exited"} and run.status in {RunStatus.STARTING, RunStatus.RUNNING}:
                            state = container.attrs.get("State", {})
                            exit_code = state.get("ExitCode", -1)
                            is_oom = state.get("OOMKilled", False)
                            
                            if is_oom:
                                run.transition_to(RunStatus.FAILED)
                                run.exit_code = 137
                                run.error = "Spider container was terminated because it exceeded its memory limit."
                                reconciled_events.append((run.id, "run_failed"))
                            elif exit_code == 0:
                                run.transition_to(RunStatus.SUCCEEDED)
                                run.exit_code = 0
                                run.error = None
                                reconciled_events.append((run.id, "run_finished"))
                            else:
                                run.transition_to(RunStatus.FAILED)
                                run.exit_code = exit_code
                                run.error = f"Container exited with code {exit_code}"
                                reconciled_events.append((run.id, "run_failed"))

                            run.finished_at = utc_now()
                            stats["lost_runs_marked"] += 1
                            logger.info(
                                "reconciler_recovered_exited_container_status",
                                run_id=str(run.id),
                                status=run.status.value,
                                exit_code=run.exit_code,
                            )
                    except Exception as e:
                        logger.error("error_inspecting_container", error=str(e))

            session.commit()

            for r_id, ev in reconciled_events:
                try:
                    notify_run_event(r_id, ev)
                except Exception as e:
                    logger.warning("reconciler_notify_failed", run_id=str(r_id), error=str(e))

        # 3. Clean up orphaned containers (containers with no active run in DB)
        for run_id, container in container_by_run_id.items():
            if run_id not in active_run_ids:
                logger.info(
                    "reconciler_removing_orphaned_container",
                    container_name=container.name,
                    run_id=str(run_id),
                )
                try:
                    self.container_manager.remove_container(container)
                    stats["orphaned_containers_removed"] += 1
                except Exception as e:
                    logger.error(
                        "reconciler_cleanup_failed",
                        container_name=container.name,
                        error=str(e),
                    )

        logger.info("reconciliation_complete", **stats)
        return stats
