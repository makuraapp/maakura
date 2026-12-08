from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any, Dict, List, Optional, Sequence
import uuid

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session, selectinload

from src.database.models import (
    Crawler,
    CrawlItem,
    CrawlLog,
    CrawlRequest,
    CrawlRun,
    CrawlSchedule,
    CrawlStat,
    Deployment,
    Project,
    ProjectNotification,
    SystemSetting,
    RunStatus,
    utc_now,
)


class Repository:
    """Unified data access layer for all crawl platform operations."""

    def __init__(self, session: Session):
        self.session = session

    # -------------------------------------------------------------
    # Project Operations
    # -------------------------------------------------------------
    def create_project(self, name: str, description: Optional[str] = None) -> Project:
        project = Project(name=name, description=description)
        self.session.add(project)
        self.session.flush()
        return project

    def get_project(self, project_id: uuid.UUID) -> Optional[Project]:
        return self.session.get(Project, project_id)

    def get_project_by_name(self, name: str) -> Optional[Project]:
        stmt = select(Project).where(Project.name == name)
        return self.session.scalars(stmt).first()

    # -------------------------------------------------------------
    # Deployment Operations
    # -------------------------------------------------------------

    def get_active_deployment_for_spider(
        self, project_id: uuid.UUID, spider_name: str
    ) -> Optional[Deployment]:
        """Find the latest READY deployment for the project or specific crawler."""
        # 1. Try finding deployment attached to crawler with matching spider_name
        stmt = (
            select(Deployment)
            .join(Crawler, Deployment.crawler_id == Crawler.id, isouter=True)
            .where(
                Deployment.project_id == project_id,
                Deployment.status == "READY",
                (Crawler.spider_name == spider_name) | (Deployment.crawler_id.is_(None)),
            )
            .order_by(Deployment.created_at.desc())
        )
        return self.session.scalars(stmt).first()

    # -------------------------------------------------------------
    # CrawlRun Operations
    # -------------------------------------------------------------
    def create_run(
        self,
        project_id: uuid.UUID,
        deployment_id: uuid.UUID,
        spider_name: str,
        resource_limits: Optional[Dict[str, Any]] = None,
        proxy_config: Optional[Dict[str, Any]] = None,
        proxy_profile_id: Optional[uuid.UUID] = None,
        compute_target_id: Optional[uuid.UUID] = None,
        provider: str = "docker",
        spider_args: Optional[Dict[str, Any]] = None,
        timeout_seconds: Optional[int] = None,
        schedule_id: Optional[uuid.UUID] = None,
        trigger_type: str = "MANUAL",
        storage_id: Optional[uuid.UUID] = None,
        output_format: Optional[str] = None,
        max_retries: int = 0,
    ) -> CrawlRun:
        run = CrawlRun(
            project_id=project_id,
            deployment_id=deployment_id,
            spider_name=spider_name,
            provider=provider,
            status=RunStatus.QUEUED,
            resource_limits=resource_limits or {},
            proxy_config=proxy_config,
            proxy_profile_id=proxy_profile_id,
            compute_target_id=compute_target_id,
            spider_args=spider_args or {},
            timeout_seconds=timeout_seconds,
            schedule_id=schedule_id,
            trigger_type=trigger_type,
            storage_id=storage_id,
            output_format=output_format,
            max_retries=max_retries,
        )
        self.session.add(run)
        self.session.flush()
        return run

    def get_crawler_default_compute_target_id(
        self, project_id: uuid.UUID, spider_name: str
    ) -> Optional[uuid.UUID]:
        """Returns the default_compute_target_id configured on a spider (crawler), if any."""
        stmt = select(Crawler.default_compute_target_id).where(
            Crawler.project_id == project_id,
            Crawler.spider_name == spider_name,
        )
        return self.session.scalars(stmt).first()

    def get_compute_target(self, target_id: Optional[uuid.UUID]):
        """Loads an enabled ComputeTarget by ID."""
        if not target_id:
            return None
        from src.database.models import ComputeTarget

        target = self.session.get(ComputeTarget, target_id)
        if not target or not target.enabled:
            return None
        return target

    def get_crawler_default_proxy_profile_id(
        self, project_id: uuid.UUID, spider_name: str
    ) -> Optional[uuid.UUID]:
        """Returns the default_proxy_profile_id configured on a spider (crawler), if any."""
        stmt = select(Crawler.default_proxy_profile_id).where(
            Crawler.project_id == project_id,
            Crawler.spider_name == spider_name,
        )
        return self.session.scalars(stmt).first()

    def resolve_proxy_config_for_profile(
        self, proxy_profile_id: Optional[uuid.UUID]
    ) -> Optional[Dict[str, Any]]:
        """Loads an enabled ProxyProfile by ID and builds the runtime proxy_config dict."""
        if not proxy_profile_id:
            return None
        from src.database.models import ProxyProfile

        profile = self.session.get(ProxyProfile, proxy_profile_id)
        if not profile or not profile.enabled:
            return None

        raw_proxies = profile.proxies or []
        urls: List[str] = []
        for entry in raw_proxies:
            if isinstance(entry, str) and entry.strip():
                urls.append(entry.strip())
            elif isinstance(entry, dict):
                if entry.get("enabled", True) and entry.get("url"):
                    u = str(entry["url"]).strip()
                    if u:
                        urls.append(u)

        if not urls:
            return None

        return {
            "enabled": True,
            "profileId": str(profile.id),
            "profileName": profile.name,
            "url": urls[0],
            "proxies": urls,
            "rotationStrategy": profile.rotation_strategy or "round_robin",
            "bypassDomains": list(profile.bypass_domains or []),
            "rotateOnStatus": list(profile.rotate_on_status or [403, 429, 503]),
        }

    def get_run(self, run_id: uuid.UUID) -> Optional[CrawlRun]:
        stmt = (
            select(CrawlRun)
            .where(CrawlRun.id == run_id)
            .options(
                selectinload(CrawlRun.project),
                selectinload(CrawlRun.deployment).selectinload(Deployment.crawler),
                selectinload(CrawlRun.storage),
                selectinload(CrawlRun.schedule),
                selectinload(CrawlRun.stats),
            )
        )
        return self.session.scalars(stmt).first()

    def get_active_runs(self) -> Sequence[CrawlRun]:
        """Fetch all runs currently in STARTING or RUNNING state."""
        stmt = (
            select(CrawlRun)
            .where(CrawlRun.status.in_([RunStatus.STARTING, RunStatus.RUNNING]))
            .options(selectinload(CrawlRun.deployment))
        )
        return self.session.scalars(stmt).all()

    def update_run_status(
        self,
        run_id: uuid.UUID,
        new_status: RunStatus,
        error: Optional[str] = None,
        exit_code: Optional[int] = None,
        container_id: Optional[str] = None,
        worker_id: Optional[str] = None,
    ) -> Optional[CrawlRun]:
        run = self.get_run(run_id)
        if not run:
            return None

        terminal_statuses = {
            RunStatus.SUCCEEDED,
            RunStatus.FAILED,
            RunStatus.CANCELLED,
            RunStatus.TIMEOUT,
            RunStatus.LOST,
        }
        if run.status in terminal_statuses:
            if error is not None:
                run.error = error
            if exit_code is not None:
                run.exit_code = exit_code
            return run

        run.transition_to(new_status)

        if error is not None:
            run.error = error
        if exit_code is not None:
            run.exit_code = exit_code
        if container_id is not None:
            run.container_id = container_id
        if worker_id is not None:
            run.worker_id = worker_id

        if new_status == RunStatus.RUNNING and not run.started_at:
            run.started_at = utc_now()
        elif new_status in {
            RunStatus.SUCCEEDED,
            RunStatus.FAILED,
            RunStatus.CANCELLED,
            RunStatus.TIMEOUT,
            RunStatus.LOST,
        }:
            run.finished_at = utc_now()

        self.session.flush()
        return run

    def finalize_run(
        self,
        run_id: uuid.UUID,
        final_status: RunStatus,
        exit_code: Optional[int] = None,
        error: Optional[str] = None,
    ) -> Optional[CrawlRun]:
        """Atomically finalize a run to a terminal status, preventing corruption."""
        run = self.get_run(run_id)
        if not run:
            return None

        terminal_statuses = {
            RunStatus.SUCCEEDED,
            RunStatus.FAILED,
            RunStatus.CANCELLED,
            RunStatus.TIMEOUT,
            RunStatus.LOST,
        }
        # If already in a terminal status, do not allow overwriting with another status
        if run.status in terminal_statuses:
            if error and not run.error:
                run.error = error
            if exit_code is not None and run.exit_code is None:
                run.exit_code = exit_code
            self.session.flush()
            return run

        run.transition_to(final_status)
        run.exit_code = exit_code
        run.error = error
        run.finished_at = utc_now()
        self.session.flush()
        return run

    def retry_run(self, run_id: uuid.UUID, error_reason: str) -> bool:
        """Attempts to re-enqueue a failed infrastructure run if retry limit not reached."""
        run = self.get_run(run_id)
        if not run:
            return False

        if run.retry_count < run.max_retries:
            run.retry_count += 1
            run.transition_to(RunStatus.QUEUED)
            run.worker_id = None
            run.container_id = None
            run.error = f"Retrying ({run.retry_count}/{run.max_retries}): {error_reason}"
            self.session.flush()
            return True

        return False

    def update_run_output(
        self,
        run_id: uuid.UUID,
        output_location: Optional[str],
        output_format: Optional[str],
        output_size_bytes: Optional[int],
        item_count: int,
    ) -> None:
        stmt = (
            update(CrawlRun)
            .where(CrawlRun.id == run_id)
            .values(
                output_location=output_location,
                output_format=output_format,
                output_size_bytes=output_size_bytes,
                item_count=item_count,
            )
        )
        self.session.execute(stmt)
        self.session.flush()

    def update_run_item_count(self, run_id: uuid.UUID, item_count: int) -> None:
        stmt = (
            update(CrawlRun)
            .where(CrawlRun.id == run_id)
            .values(item_count=item_count)
        )
        self.session.execute(stmt)
        self.session.flush()

    # -------------------------------------------------------------
    # CrawlSchedule Operations
    # -------------------------------------------------------------
    def create_schedule(
        self,
        project_id: uuid.UUID,
        spider_name: str,
        name: str,
        cron: str,
        next_run_at: datetime,
        timezone: str = "UTC",
        spider_args: Optional[Dict[str, Any]] = None,
        max_retries: int = 0,
        timeout_seconds: Optional[int] = None,
        misfire_policy: str = "RUN_ONCE",
        enabled: bool = True,
    ) -> CrawlSchedule:
        schedule = CrawlSchedule(
            project_id=project_id,
            spider_name=spider_name,
            name=name,
            cron=cron,
            timezone=timezone,
            spider_args=spider_args or {},
            max_retries=max_retries,
            timeout_seconds=timeout_seconds,
            misfire_policy=misfire_policy,
            enabled=enabled,
            next_run_at=next_run_at,
        )
        self.session.add(schedule)
        self.session.flush()
        return schedule

    def get_schedule(self, schedule_id: uuid.UUID) -> Optional[CrawlSchedule]:
        return self.session.get(CrawlSchedule, schedule_id)

    def get_schedules_by_project(self, project_id: uuid.UUID) -> Sequence[CrawlSchedule]:
        stmt = (
            select(CrawlSchedule)
            .where(CrawlSchedule.project_id == project_id)
            .order_by(CrawlSchedule.created_at.asc())
        )
        return self.session.scalars(stmt).all()

    # -------------------------------------------------------------
    # CrawlItem Operations
    # -------------------------------------------------------------
    def save_items_batch(self, run_id: uuid.UUID, items: List[Dict[str, Any]]) -> int:
        if not items:
            return 0
        records = [CrawlItem(run_id=run_id, item=item) for item in items]
        self.session.add_all(records)
        self.session.flush()
        return len(records)

    def get_run_items(
        self, run_id: uuid.UUID, limit: int = 100, offset: int = 0
    ) -> Sequence[CrawlItem]:
        stmt = (
            select(CrawlItem)
            .where(CrawlItem.run_id == run_id)
            .order_by(CrawlItem.id.asc())
            .limit(limit)
            .offset(offset)
        )
        return self.session.scalars(stmt).all()

    def count_run_items(self, run_id: uuid.UUID) -> int:
        stmt = select(func.count(CrawlItem.id)).where(CrawlItem.run_id == run_id)
        return self.session.scalar(stmt) or 0

    # -------------------------------------------------------------
    # CrawlRequest Operations
    # -------------------------------------------------------------
    def save_requests_batch(
        self, run_id: uuid.UUID, requests_data: List[Dict[str, Any]]
    ) -> int:
        if not requests_data:
            return 0
        records: List[CrawlRequest] = []
        for r in requests_data:
            if not isinstance(r, dict) or not r.get("url"):
                continue
            records.append(
                CrawlRequest(
                    run_id=run_id,
                    url=str(r["url"]),
                    method=str(r.get("method") or "GET").upper(),
                    status=r.get("status"),
                    status_text=r.get("status_text"),
                    duration_ms=r.get("duration_ms"),
                    request_headers=r.get("request_headers"),
                    request_params=r.get("request_params"),
                    request_payload=r.get("request_payload"),
                    request_cookies=r.get("request_cookies"),
                    response_headers=r.get("response_headers"),
                    response_size=r.get("response_size"),
                    response_preview=r.get("response_preview"),
                    error=r.get("error"),
                )
            )
        if records:
            self.session.add_all(records)
            self.session.flush()
        return len(records)

    def get_run_requests(
        self, run_id: uuid.UUID, limit: int = 100, offset: int = 0
    ) -> Sequence[CrawlRequest]:
        stmt = (
            select(CrawlRequest)
            .where(CrawlRequest.run_id == run_id)
            .order_by(CrawlRequest.id.asc())
            .limit(limit)
            .offset(offset)
        )
        return self.session.scalars(stmt).all()

    def count_run_requests(self, run_id: uuid.UUID) -> int:
        stmt = select(func.count(CrawlRequest.id)).where(CrawlRequest.run_id == run_id)
        return self.session.scalar(stmt) or 0

    # -------------------------------------------------------------
    # CrawlStat Operations
    # -------------------------------------------------------------
    def save_or_update_stats(self, run_id: uuid.UUID, stats: Dict[str, Any]) -> CrawlStat:
        stmt = select(CrawlStat).where(CrawlStat.run_id == run_id)
        crawl_stat = self.session.scalars(stmt).first()
        if crawl_stat:
            crawl_stat.stats = stats
            crawl_stat.updated_at = utc_now()
        else:
            crawl_stat = CrawlStat(run_id=run_id, stats=stats)
            self.session.add(crawl_stat)
        self.session.flush()
        return crawl_stat

    def get_run_stats(self, run_id: uuid.UUID) -> Optional[CrawlStat]:
        stmt = select(CrawlStat).where(CrawlStat.run_id == run_id)
        return self.session.scalars(stmt).first()

    # -------------------------------------------------------------
    # CrawlLog Operations
    # -------------------------------------------------------------
    def save_logs_batch(
        self, run_id: uuid.UUID, logs: List[tuple[str, str, datetime]]
    ) -> int:
        """logs: list of (stream, message, timestamp) tuples."""
        if not logs:
            return 0
        records = [
            CrawlLog(run_id=run_id, stream=stream, message=msg, timestamp=ts)
            for stream, msg, ts in logs
        ]
        self.session.add_all(records)
        self.session.flush()
        return len(records)

    def get_run_logs(
        self, run_id: uuid.UUID, limit: int = 1000, offset: int = 0
    ) -> Sequence[CrawlLog]:
        stmt = (
            select(CrawlLog)
            .where(CrawlLog.run_id == run_id)
            .order_by(CrawlLog.id.asc())
            .limit(limit)
            .offset(offset)
        )
        return self.session.scalars(stmt).all()

    # -------------------------------------------------------------
    # Deployment Operations
    # -------------------------------------------------------------
    def create_deployment(
        self,
        project_id: uuid.UUID,
        image: str,
        image_digest: Optional[str] = None,
        crawler_id: Optional[uuid.UUID] = None,
        git_commit: Optional[str] = None,
        git_branch: Optional[str] = None,
        status: str = "READY",
        build_logs: Optional[str] = None,
        metadata: Optional[Dict[str, Any]] = None,
    ) -> Deployment:
        deployment = Deployment(
            project_id=project_id,
            crawler_id=crawler_id,
            image=image,
            image_digest=image_digest,
            git_commit=git_commit,
            git_branch=git_branch,
            status=status,
            build_logs=build_logs,
            metadata_=metadata or {},
        )
        self.session.add(deployment)
        self.session.flush()
        return deployment

    def get_deployment(self, deployment_id: uuid.UUID) -> Optional[Deployment]:
        stmt = (
            select(Deployment)
            .where(Deployment.id == deployment_id)
            .options(
                selectinload(Deployment.project).selectinload(Project.github_repository),
                selectinload(Deployment.crawler),
            )
        )
        return self.session.scalars(stmt).first()

    def claim_next_queued_deployment(self) -> Optional[Deployment]:
        """
        Atomically claims the oldest QUEUED deployment using FOR UPDATE SKIP LOCKED.
        Transitions status from QUEUED to CLONING.
        """
        stmt = (
            select(Deployment)
            .where(Deployment.status == "QUEUED")
            .order_by(Deployment.created_at.asc())
            .limit(1)
            .with_for_update(skip_locked=True)
        )
        deployment = self.session.scalars(stmt).first()
        if not deployment:
            return None

        deployment.status = "CLONING"
        deployment.build_started_at = utc_now()
        deployment.updated_at = utc_now()
        self.session.flush()
        return deployment

    def update_deployment(
        self,
        deployment_id: uuid.UUID,
        status: Optional[str] = None,
        image: Optional[str] = None,
        image_digest: Optional[str] = None,
        build_logs: Optional[str] = None,
        error: Optional[str] = None,
        build_finished: bool = False,
        metadata: Optional[Dict[str, Any]] = None,
    ) -> Optional[Deployment]:
        deployment = self.get_deployment(deployment_id)
        if not deployment:
            return None

        if status is not None:
            deployment.status = status
        if image is not None:
            deployment.image = image
        if image_digest is not None:
            deployment.image_digest = image_digest
        if build_logs is not None:
            deployment.build_logs = build_logs
        if error is not None:
            deployment.error = error
        if metadata is not None:
            current_meta = dict(deployment.metadata_ or {})
            current_meta.update(metadata)
            deployment.metadata_ = current_meta
        if build_finished:
            deployment.build_finished_at = utc_now()
        deployment.updated_at = utc_now()
        self.session.flush()
        return deployment

    def cancel_superseded_queued_deployments(
        self,
        project_id: uuid.UUID,
        newer_deployment_id: uuid.UUID,
        crawler_id: Optional[uuid.UUID] = None,
    ) -> int:
        """
        Cancels any still-QUEUED older deployments for the same spider
        (or for the same project if crawler_id is not set).
        """
        conditions = [
            Deployment.project_id == project_id,
            Deployment.status == "QUEUED",
            Deployment.id != newer_deployment_id,
        ]
        if crawler_id is not None:
            conditions.append(Deployment.crawler_id == crawler_id)

        stmt = (
            select(Deployment)
            .where(*conditions)
            .with_for_update(skip_locked=True)
        )
        queued_older = self.session.scalars(stmt).all()
        count = 0
        for dep in queued_older:
            dep.status = "CANCELLED"
            dep.error = "Superseded by newer commit deployment"
            dep.build_finished_at = utc_now()
            dep.updated_at = utc_now()
            count += 1
        self.session.flush()
        return count

    def get_latest_ready_deployment(
        self, project_id: uuid.UUID, spider_name: Optional[str] = None
    ) -> Optional[Deployment]:
        """
        Returns the latest deployment with status = READY for the project.
        """
        stmt = (
            select(Deployment)
            .where(
                Deployment.project_id == project_id,
                Deployment.status == "READY",
            )
            .options(selectinload(Deployment.crawler))
            .order_by(Deployment.created_at.desc())
        )
        if spider_name:
            # First try matching crawler.spider_name
            all_ready = self.session.scalars(stmt).all()
            for d in all_ready:
                if d.crawler and d.crawler.spider_name == spider_name:
                    return d
                if not d.crawler:  # Project-wide deployment
                    return d
            return all_ready[0] if all_ready else None

        return self.session.scalars(stmt).first()

    def mark_stale_deployments_failed(
        self, stale_seconds: int = 120, now: Optional[datetime] = None
    ) -> int:
        """
        Marks deployments stuck in non-terminal build states (QUEUED, CLONING,
        BUILDING, STORING) as FAILED if they have not progressed within
        `stale_seconds`. This prevents builds from appearing "stuck forever"
        when a worker crashes or Docker becomes unavailable.
        """
        now = now or utc_now()
        cutoff = now - timedelta(seconds=stale_seconds)
        stmt = select(Deployment).where(
            Deployment.status.in_(["QUEUED", "CLONING", "BUILDING", "STORING", "VALIDATING"]),
            Deployment.updated_at < cutoff,
        )
        stale = self.session.scalars(stmt).all()
        count = 0
        for dep in stale:
            dep.status = "FAILED"
            dep.error = (
                dep.error
                or f"Build stalled for more than {stale_seconds // 60 or 1} minutes and was marked failed by the worker."
            )
            dep.build_logs = (dep.build_logs or "") + (
                f"\n[{utc_now().isoformat()}] [ERROR] Build stalled and was automatically marked FAILED.\n"
            )
            dep.build_finished_at = utc_now()
            dep.updated_at = utc_now()
            count += 1
        self.session.flush()
        return count

    def recover_orphaned_deployments_to_queued(self) -> int:
        """
        On worker startup, reset any deployments stuck in intermediate states
        (CLONING, BUILDING, STORING) back to QUEUED so the worker automatically retries them.
        """
        stmt = select(Deployment).where(
            Deployment.status.in_(["CLONING", "BUILDING", "STORING", "VALIDATING"])
        )
        orphaned = self.session.scalars(stmt).all()
        count = 0
        for dep in orphaned:
            dep.status = "QUEUED"
            dep.build_logs = (dep.build_logs or "") + (
                f"\n[{utc_now().isoformat()}] Worker restarted. Resetting deployment to QUEUED for automatic rebuild.\n"
            )
            dep.updated_at = utc_now()
            count += 1
        self.session.flush()
        return count

    # -------------------------------------------------------------
    # Notification Operations
    # -------------------------------------------------------------
    def get_project_notification_settings(
        self, project_id: uuid.UUID
    ) -> Optional[ProjectNotification]:
        return self.session.get(ProjectNotification, project_id)

    def get_system_setting_raw(self, key: str) -> Optional[str]:
        stmt = select(SystemSetting.value).where(SystemSetting.key == key)
        return self.session.scalars(stmt).first()

