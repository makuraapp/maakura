from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import Any, Dict, List, Optional
import uuid


@dataclass
class StorageContext:
    run_id: uuid.UUID
    project_id: uuid.UUID
    spider_name: str
    storage_id: Optional[uuid.UUID] = None
    storage_name: Optional[str] = None
    storage_type: str = "postgres"  # "postgres" | "filesystem" | "s3"
    config: Optional[Dict[str, Any]] = None
    credentials: Optional[Dict[str, Any]] = None
    format_name: str = "JSONL"  # "JSONL" | "JSON" | "CSV"


@dataclass
class StorageFinalizeResult:
    item_count: int
    output_format: str
    output_location: Optional[str] = None
    output_size_bytes: Optional[int] = None
    metadata: Optional[Dict[str, Any]] = None


class CrawlStorage(ABC):
    """Abstract interface for all crawl output storage providers."""

    @abstractmethod
    def open(self, context: StorageContext) -> None:
        """Initialize storage target and serializer for a new run."""
        ...

    @abstractmethod
    def write_items(self, items: List[Dict[str, Any]]) -> None:
        """Write a batch of items to the storage destination."""
        ...

    @abstractmethod
    def finalize(self) -> StorageFinalizeResult:
        """Finalize and close output stream, returning metadata and locations."""
        ...

    @abstractmethod
    def abort(self) -> None:
        """Abort and cleanup unfinalized/corrupted artifacts on run failure."""
        ...
