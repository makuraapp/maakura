import os
from typing import Dict, List, Optional
import structlog
from sqlalchemy.orm import Session, sessionmaker

from src.database.connection import get_session_factory
from src.database.models import CrawlRun, Project, RunStatus, SystemSetting, utc_now
from src.database.repository import Repository
from src.zyte.client import ZyteClient

logger = structlog.get_logger(__name__)


class ZyteSyncer:
    """Background synchronizer for active Zyte Scrapy Cloud runs."""

    def __init__(self, session_factory: Optional[sessionmaker[Session]] = None):
        self.session_factory = session_factory or get_session_factory()

    def _get_zyte_client(self, session: Session) -> Optional[ZyteClient]:
        """Fetch Zyte credentials from system_settings or environment variable and construct client."""
        api_key_setting = session.query(SystemSetting).filter_by(key="ZYTE_API_KEY").first()
        api_key = (api_key_setting.value if api_key_setting else None) or os.environ.get("ZYTE_API_KEY") or os.environ.get("ZYTE_SCRAPY_CLOUD_API_KEY")

        jwt_setting = session.query(SystemSetting).filter_by(key="ZYTE_SESSION_JWT").first()
        session_jwt = (jwt_setting.value if jwt_setting else None) or os.environ.get("ZYTE_SESSION_JWT")

        refresh_setting = session.query(SystemSetting).filter_by(key="ZYTE_REFRESH_JWT").first()
        refresh_jwt = (refresh_setting.value if refresh_setting else None) or os.environ.get("ZYTE_REFRESH_JWT")

        if not api_key and not session_jwt and not refresh_jwt:
            return None

        try:
            return ZyteClient(api_key=api_key, session_jwt=session_jwt, refresh_jwt=refresh_jwt)
        except Exception:
            return None

    def sync_active_runs(self) -> Dict[str, int]:
        """Polls active Zyte runs, reconciles status, item counts, and Scrapy stats."""
        stats = {
            "zyte_runs_checked": 0,
            "zyte_runs_finished": 0,
            "zyte_runs_failed": 0,
        }

        with self.session_factory() as session:
            repo = Repository(session)
            zyte_client = self._get_zyte_client(session)
            if not zyte_client:
                return stats

            # Query active runs where provider == 'zyte'
            active_runs: List[CrawlRun] = (
                session.query(CrawlRun)
                .join(Project, CrawlRun.project_id == Project.id)
                .filter(
                    CrawlRun.provider == "zyte",
                    CrawlRun.status.in_([RunStatus.QUEUED, RunStatus.STARTING, RunStatus.RUNNING]),
                )
                .all()
            )

            if not active_runs:
                return stats

            # Group active runs by project ID
            runs_by_zyte_project: Dict[str, List[CrawlRun]] = {}
            for run in active_runs:
                zyte_pid = run.project.zyte_project_id
                if zyte_pid:
                    runs_by_zyte_project.setdefault(zyte_pid, []).append(run)

            for zyte_pid, runs in runs_by_zyte_project.items():
                try:
                    jobs = zyte_client.list_jobs(project_id=zyte_pid, count=100)
                    jobs_by_id = {j.get("id"): j for j in jobs}

                    for run in runs:
                        stats["zyte_runs_checked"] += 1
                        job_id = run.external_job_id or run.container_id
                        if not job_id or job_id not in jobs_by_id:
                            continue

                        job = jobs_by_id[job_id]
                        job_state = job.get("state")  # 'pending', 'running', 'finished', 'deleted'
                        items_scraped = job.get("items", 0) or job.get("items_scraped", 0)
                        errors = job.get("errors", 0)

                        if items_scraped > run.item_count:
                            run.item_count = items_scraped

                        if job_state == "running" and run.status != RunStatus.RUNNING:
                            run.transition_to(RunStatus.RUNNING)
                            if not run.started_at:
                                run.started_at = utc_now()

                        elif job_state == "finished":
                            # Check close reason / error count
                            final_status = RunStatus.FAILED if errors > 0 and items_scraped == 0 else RunStatus.SUCCEEDED
                            run.transition_to(final_status)
                            run.finished_at = utc_now()
                            run.exit_code = 0 if final_status == RunStatus.SUCCEEDED else 1
                            run.item_count = items_scraped

                            if final_status == RunStatus.SUCCEEDED:
                                stats["zyte_runs_finished"] += 1
                            else:
                                stats["zyte_runs_failed"] += 1

                            # Fetch finalized stats from Zyte Storage
                            try:
                                z_stats = zyte_client.get_stats(job_id)
                                if z_stats:
                                    repo.save_stats(run.id, z_stats)
                            except Exception as stats_err:
                                logger.warning("failed_fetching_zyte_stats", run_id=str(run.id), error=str(stats_err))

                            # Mirror items into PostgreSQL for fast local queries
                            try:
                                scraped_items = zyte_client.get_items(job_id, offset=0, limit=5000)
                                if scraped_items:
                                    repo.save_items_batch(run.id, scraped_items)
                            except Exception as items_err:
                                logger.warning("failed_mirroring_zyte_items", run_id=str(run.id), error=str(items_err))

                        elif job_state == "deleted":
                            run.transition_to(RunStatus.CANCELLED)
                            run.finished_at = utc_now()

                    session.commit()
                except Exception as proj_err:
                    logger.error("error_syncing_zyte_project", project_id=zyte_pid, error=str(proj_err))
                    session.rollback()

        return stats
