from dataclasses import dataclass
from typing import Any, Callable, Dict, List, Optional, Protocol
import uuid
from src.database.models import CrawlRun, Deployment


@dataclass
class ExecutionResult:
    exit_code: int
    error: Optional[str] = None
    is_timeout: bool = False
    is_cancelled: bool = False
    is_lost: bool = False
    is_startup_failure: bool = False
    items_count: int = 0
    stats: Optional[Dict[str, Any]] = None


class ExecutionBackend(Protocol):
    """Protocol for container execution backends."""

    def execute_run(
        self,
        run: CrawlRun,
        deployment: Deployment,
        log_callback: Optional[Callable[[str, str], None]] = None,
        item_callback: Optional[Callable[[List[Dict[str, Any]]], None]] = None,
        request_callback: Optional[Callable[[List[Dict[str, Any]]], None]] = None,
    ) -> ExecutionResult:
        """Executes the crawl run in an isolated environment and returns the result."""
        ...

    def cancel_run(self, run_id: uuid.UUID) -> bool:
        """Stops the executing run container."""
        ...

    def cleanup_run(self, run_id: uuid.UUID) -> None:
        """Cleans up the execution container for the run."""
        ...
