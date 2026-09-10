from pathlib import Path
from typing import Optional, Protocol
import uuid


class StorageProvider(Protocol):
    """Protocol for per-run artifact storage (logs, items, stats)."""

    def get_run_dir(self, run_id: uuid.UUID) -> Path:
        """Return the filesystem directory for the run."""
        ...

    def write_log(self, run_id: uuid.UUID, content: str, append: bool = True) -> None:
        """Write or append text to run's log file."""
        ...

    def read_log(self, run_id: uuid.UUID, max_bytes: Optional[int] = None) -> str:
        """Read text from run's log file."""
        ...

    def get_items_file(self, run_id: uuid.UUID) -> Path:
        """Return path to items.jsonl."""
        ...

    def get_stats_file(self, run_id: uuid.UUID) -> Path:
        """Return path to stats.json."""
        ...

    def cleanup_run_dir(self, run_id: uuid.UUID) -> None:
        """Optional cleanup of temporary run data."""
        ...
