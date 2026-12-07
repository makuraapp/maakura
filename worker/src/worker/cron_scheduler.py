from __future__ import annotations

from datetime import datetime, timezone
from typing import Callable, Optional
import uuid
from zoneinfo import ZoneInfo

from croniter import croniter
from sqlalchemy import select
from sqlalchemy.orm import Session
import structlog

from src.database.models import CrawlSchedule, utc_now
from src.database.repository import Repository

logger = structlog.get_logger(__name__)


def calculate_next_run_time(
    cron_expr: str,
    tz_name: str = "UTC",
    base_time: Optional[datetime] = None,
) -> datetime:
    """
    Calculates the next execution datetime in UTC for a given cron expression and timezone.
    Always produces a timezone-aware UTC datetime.
    """
    try:
        tz = ZoneInfo(tz_name)
    except Exception:
        tz = ZoneInfo("UTC")

    now_utc = base_time or utc_now()
    # Convert base time to schedule's local timezone
    local_time = now_utc.astimezone(tz)

    iter_obj = croniter(cron_expr, local_time)
    next_local = iter_obj.get_next(datetime)
    # Convert next run back to UTC
    return next_local.astimezone(timezone.utc)


def calculate_next_future_run(
    cron_expr: str,
    tz_name: str = "UTC",
    from_time: Optional[datetime] = None,
) -> datetime:
    """
    Computes the strictly future next run (> now) in case worker was offline.
    """
    now_utc = utc_now()
    check_time = from_time or now_utc
    next_run = calculate_next_run_time(cron_expr, tz_name, check_time)

    # If the computed next run is still in the past, advance it forward until > now_utc
    iterations = 0
    while next_run <= now_utc and iterations < 1000:
        next_run = calculate_next_run_time(cron_expr, tz_name, next_run)
        iterations += 1

    return next_run


class CronScheduler:
    """
    Background scheduler that atomically discovers due crawl schedules using
    PostgreSQL SELECT ... FOR UPDATE SKIP LOCKED, dispatches CrawlRun records,
    and updates next execution timestamps with timezone-aware cron calculations.
    """

    def __init__(
        self,
        session_factory: Callable[[], Session],
        worker_id: Optional[str] = None,
    ):
        self.session_factory = session_factory
        self.worker_id = worker_id or f"worker-{uuid.uuid4().hex[:8]}"

    def process_due_schedules(self, limit: int = 10) -> int:
        """
        Polls for due schedules, claims them atomically, and generates CrawlRun records.
        Returns the number of scheduled runs created.
        """
        now = utc_now()
        created_count = 0

        with self.session_factory() as session:
            try:
                # 1. Atomically select due schedules skipping locked rows
                # Works on PostgreSQL with FOR UPDATE SKIP LOCKED, fallback on SQLite for test compatibility
                bind = session.get_bind()
                dialect_name = bind.dialect.name if bind else "postgresql"

                stmt = (
                    select(CrawlSchedule)
                    .where(
                        CrawlSchedule.enabled.is_(True),
                        CrawlSchedule.next_run_at <= now,
                    )
                    .order_by(CrawlSchedule.next_run_at.asc())
                    .limit(limit)
                )

                if dialect_name == "postgresql":
                    stmt = stmt.with_for_update(skip_locked=True)

                due_schedules = list(session.scalars(stmt).all())
                if not due_schedules:
                    return 0

                logger.info(
                    "schedule_check",
                    worker_id=self.worker_id,
                    due_count=len(due_schedules),
                )

                repo = Repository(session)

                for schedule in due_schedules:
                    log = logger.bind(
                        schedule_id=str(schedule.id),
                        project_id=str(schedule.project_id),
                        spider_name=schedule.spider_name,
                        cron=schedule.cron,
                        timezone=schedule.timezone,
                    )

                    log.info("schedule_claimed", worker_id=self.worker_id)

                    # 2. Find latest active deployment for spider
                    deployment = repo.get_active_deployment_for_spider(
                        schedule.project_id, schedule.spider_name
                    )

                    if not deployment:
                        log.warning(
                            "schedule_skipped_no_deployment",
                            reason=f"No READY deployment found for spider '{schedule.spider_name}'",
                        )
                        # Advance next_run_at so we don't spin endlessly on broken schedules
                        next_future = calculate_next_future_run(
                            schedule.cron, schedule.timezone, now
                        )
                        schedule.next_run_at = next_future
                        schedule.updated_at = now
                        continue

                    # 3. Create normal CrawlRun with trigger_type='SCHEDULE'
                    project = repo.get_project(schedule.project_id)
                    storage_id = project.default_storage_id if project else None
                    effective_proxy_profile_id = getattr(
                        schedule, "proxy_profile_id", None
                    ) or repo.get_crawler_default_proxy_profile_id(
                        schedule.project_id, schedule.spider_name
                    )
                    proxy_config = repo.resolve_proxy_config_for_profile(
                        effective_proxy_profile_id
                    )

                    effective_compute_target_id = getattr(
                        schedule, "compute_target_id", None
                    ) or repo.get_crawler_default_compute_target_id(
                        schedule.project_id, schedule.spider_name
                    )
                    compute_target = repo.get_compute_target(effective_compute_target_id)
                    run_provider = compute_target.type if compute_target else "docker"

                    run = repo.create_run(
                        project_id=schedule.project_id,
                        deployment_id=deployment.id,
                        spider_name=schedule.spider_name,
                        spider_args=schedule.spider_args or {},
                        proxy_config=proxy_config,
                        proxy_profile_id=effective_proxy_profile_id,
                        compute_target_id=compute_target.id if compute_target else None,
                        provider=run_provider,
                        max_retries=schedule.max_retries,
                        timeout_seconds=schedule.timeout_seconds,
                        schedule_id=schedule.id,
                        trigger_type="SCHEDULE",
                        storage_id=storage_id,
                    )

                    # 4. Advance next_run_at handling missed executions (RUN_ONCE)
                    next_run_at = calculate_next_future_run(
                        schedule.cron, schedule.timezone, now
                    )

                    schedule.last_run_at = now
                    schedule.next_run_at = next_run_at
                    schedule.updated_at = now

                    log.info(
                        "scheduled_run_created",
                        run_id=str(run.id),
                        next_run_at=next_run_at.isoformat(),
                    )
                    created_count += 1

                # 5. Commit all claimed schedule updates and created runs
                session.commit()

            except Exception as e:
                session.rollback()
                logger.error("schedule_processing_error", error=str(e), exc_info=True)

        return created_count
