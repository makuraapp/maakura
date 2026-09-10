from typing import Optional, Protocol
import uuid
from src.database.models import CrawlRun


class JobQueue(Protocol):
    """Protocol defining the job queue interface for crawler runs."""

    def enqueue(self, run: CrawlRun) -> CrawlRun:
        """Enqueue a new crawl run."""
        ...

    def claim_next_run(self, worker_id: str) -> Optional[CrawlRun]:
        """Atomically claim the next queued crawl run."""
        ...

    def release_unstarted_run(self, run_id: uuid.UUID, reason: Optional[str] = None) -> None:
        """Release a claimed run back to QUEUED or mark as FAILED if unstartable."""
        ...
