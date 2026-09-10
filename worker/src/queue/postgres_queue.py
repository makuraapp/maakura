from __future__ import annotations

import logging
import uuid
from typing import Optional
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from src.database.connection import get_session_factory
from src.database.models import CrawlRun, RunStatus, utc_now

logger = logging.getLogger(__name__)


class PostgresJobQueue:
    """PostgreSQL-backed Job Queue with atomic row-level locking."""

    def __init__(self, session_factory: Optional[sessionmaker[Session]] = None):
        self.session_factory = session_factory or get_session_factory()

    def claim_next_run(self, worker_id: str) -> Optional[CrawlRun]:
        """Atomically claim the next available queued run using FOR UPDATE SKIP LOCKED."""
        with self.session_factory() as session:
            try:
                engine = session.get_bind()
                dialect_name = engine.dialect.name

                stmt = (
                    select(CrawlRun)
                    .where(CrawlRun.status == RunStatus.QUEUED)
                    .order_by(CrawlRun.created_at.asc())
                    .limit(1)
                )

                if dialect_name == "postgresql":
                    stmt = stmt.with_for_update(skip_locked=True)

                run = session.scalars(stmt).first()
                if not run:
                    return None

                run.transition_to(RunStatus.STARTING)
                run.worker_id = worker_id
                session.commit()

                # Expunge or reload to return a detached representation
                session.refresh(run)
                # Ensure relationships are loaded if needed
                _ = run.project_id
                _ = run.deployment_id
                return run
            except Exception as e:
                session.rollback()
                logger.error(f"Error while claiming next run: {e}", exc_info=True)
                return None

    def release_unstarted_run(self, run_id: uuid.UUID, reason: Optional[str] = None) -> None:
        """Mark a claimed run that failed to start as FAILED."""
        with self.session_factory() as session:
            try:
                run = session.get(CrawlRun, run_id)
                if run and run.status == RunStatus.STARTING:
                    run.transition_to(RunStatus.FAILED)
                    run.error = reason or "Failed during startup"
                    run.finished_at = utc_now()
                    session.commit()
            except Exception as e:
                session.rollback()
                logger.error(f"Error releasing unstarted run {run_id}: {e}", exc_info=True)
