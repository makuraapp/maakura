from __future__ import annotations

import shutil
from pathlib import Path
from typing import Optional
import uuid

from src.config import settings


class LocalStorageProvider:
    """Manages local filesystem artifacts for crawl runs under data_dir/runs/<run_id>/."""

    def __init__(self, base_dir: Optional[Path] = None):
        self.base_dir = (base_dir or settings.runs_dir).resolve()
        self.base_dir.mkdir(parents=True, exist_ok=True)

    def get_run_dir(self, run_id: uuid.UUID) -> Path:
        run_dir = self.base_dir / str(run_id)
        run_dir.mkdir(parents=True, exist_ok=True)
        return run_dir

    def get_logs_file(self, run_id: uuid.UUID) -> Path:
        return self.get_run_dir(run_id) / "logs.txt"

    def get_items_file(self, run_id: uuid.UUID) -> Path:
        return self.get_run_dir(run_id) / "items.jsonl"

    def get_stats_file(self, run_id: uuid.UUID) -> Path:
        return self.get_run_dir(run_id) / "stats.json"

    def write_log(self, run_id: uuid.UUID, content: str, append: bool = True) -> None:
        log_file = self.get_logs_file(run_id)
        mode = "a" if append else "w"
        with open(log_file, mode, encoding="utf-8") as f:
            f.write(content)

    def read_log(self, run_id: uuid.UUID, max_bytes: Optional[int] = None) -> str:
        log_file = self.get_logs_file(run_id)
        if not log_file.exists():
            return ""
        with open(log_file, "r", encoding="utf-8", errors="replace") as f:
            if max_bytes is not None:
                return f.read(max_bytes)
            return f.read()

    def cleanup_run_dir(self, run_id: uuid.UUID) -> None:
        run_dir = self.base_dir / str(run_id)
        if run_dir.exists():
            shutil.rmtree(run_dir, ignore_errors=True)
