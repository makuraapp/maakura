from __future__ import annotations

import logging
import os
from pathlib import Path
from typing import Any, Dict, List, Optional
import io

from src.config import settings
from src.storage.providers.interface import CrawlStorage, StorageContext, StorageFinalizeResult
from src.storage.serializers import BaseSerializer, get_serializer

logger = logging.getLogger(__name__)


class FilesystemCrawlStorage(CrawlStorage):
    """
    Local filesystem crawl storage provider.
    Outputs to deterministic path: {CRAWL_DATA_DIR}/projects/{projectId}/runs/{runId}/items.{ext}
    Prevents path-traversal attacks.
    """

    def __init__(self, base_dir: Optional[Path] = None):
        configured_dir = (
            os.environ.get("CRAWL_DATA_DIR")
            or getattr(settings, "crawl_data_dir", None)
            or getattr(settings, "artifact_storage_path", None)
        )
        if base_dir:
            self.base_dir = base_dir.resolve()
        elif configured_dir:
            self.base_dir = Path(configured_dir).resolve()
        else:
            self.base_dir = (Path(getattr(settings, "data_dir", "./data")) / "crawls").resolve()

        self.base_dir.mkdir(parents=True, exist_ok=True)
        self.context: Optional[StorageContext] = None
        self.serializer: Optional[BaseSerializer] = None
        self.file_handle: Optional[io.BufferedWriter] = None
        self.target_file: Optional[Path] = None
        self.item_count = 0
        self.bytes_written = 0

    def _resolve_safe_path(self, rel_path: str) -> Path:
        """Prevent path traversal and ensure resolved target is within base_dir."""
        target = (self.base_dir / rel_path).resolve()
        try:
            # Python 3.9+ relative check
            target.relative_to(self.base_dir)
        except ValueError:
            raise PermissionError(f"Path traversal detected: {rel_path} escapes storage root {self.base_dir}")
        return target

    def open(self, context: StorageContext) -> None:
        self.context = context
        self.item_count = 0
        self.bytes_written = 0

        cfg = context.config or {}
        format_name = cfg.get("format") or context.format_name or "JSONL"
        self.serializer = get_serializer(format_name)

        # Deterministic project path
        rel_dir = f"projects/{context.project_id}/runs/{context.run_id}"
        run_folder = self._resolve_safe_path(rel_dir)
        run_folder.mkdir(parents=True, exist_ok=True)

        filename = f"items.{self.serializer.file_extension}"
        self.target_file = run_folder / filename

        self.file_handle = open(self.target_file, "wb")

        # Write header/opening bytes
        header_bytes = self.serializer.start()
        if header_bytes:
            self.file_handle.write(header_bytes)
            self.bytes_written += len(header_bytes)
            self.file_handle.flush()

        logger.info(f"Opened Filesystem storage for run {context.run_id} at {self.target_file}")

    def write_items(self, items: List[Dict[str, Any]]) -> None:
        if not items or not self.file_handle or not self.serializer:
            return

        batch_bytes = self.serializer.serialize_batch(items)
        if batch_bytes:
            self.file_handle.write(batch_bytes)
            self.bytes_written += len(batch_bytes)
            self.file_handle.flush()

        self.item_count += len(items)

    def finalize(self) -> StorageFinalizeResult:
        if not self.context or not self.serializer:
            raise RuntimeError("Filesystem storage finalize called before open")

        if self.file_handle:
            footer_bytes = self.serializer.finish()
            if footer_bytes:
                self.file_handle.write(footer_bytes)
                self.bytes_written += len(footer_bytes)
            self.file_handle.close()
            self.file_handle = None

        size_bytes = self.target_file.stat().st_size if self.target_file and self.target_file.exists() else self.bytes_written
        logical_location = f"file://{self.target_file.as_posix()}" if self.target_file else None

        logger.info(f"Finalized Filesystem storage for run {self.context.run_id}: {self.item_count} items ({size_bytes} bytes)")

        return StorageFinalizeResult(
            item_count=self.item_count,
            output_format=self.serializer.format_name,
            output_location=logical_location,
            output_size_bytes=size_bytes,
        )

    def abort(self) -> None:
        if self.file_handle:
            try:
                self.file_handle.close()
            except Exception:
                pass
            self.file_handle = None

        # Clean up partial file on abort
        if self.target_file and self.target_file.exists():
            try:
                self.target_file.unlink()
            except Exception:
                pass
        logger.warning(f"Aborted Filesystem storage for run {self.context.run_id if self.context else 'unknown'}")
