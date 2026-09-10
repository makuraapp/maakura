from __future__ import annotations

import logging
from typing import Any, Callable, Dict, List, Optional
from sqlalchemy.orm import Session

from src.database.models import CrawlItem
from src.storage.providers.interface import CrawlStorage, StorageContext, StorageFinalizeResult

logger = logging.getLogger(__name__)


class PostgresCrawlStorage(CrawlStorage):
    """PostgreSQL-backed storage provider writing to crawl_items table."""

    def __init__(self, session_factory: Callable[[], Session]):
        self.session_factory = session_factory
        self.context: Optional[StorageContext] = None
        self.item_count = 0

    def open(self, context: StorageContext) -> None:
        self.context = context
        self.item_count = 0
        logger.info(f"Opened Postgres storage for run {context.run_id}")

    def write_items(self, items: List[Dict[str, Any]]) -> None:
        if not items or not self.context:
            return

        with self.session_factory() as session:
            db_items = [
                CrawlItem(run_id=self.context.run_id, item=item)
                for item in items
            ]
            session.add_all(db_items)
            session.commit()

        self.item_count += len(items)
        logger.debug(f"Persisted batch of {len(items)} items to Postgres for run {self.context.run_id}")

    def finalize(self) -> StorageFinalizeResult:
        if not self.context:
            raise RuntimeError("Postgres storage finalize called before open")

        return StorageFinalizeResult(
            item_count=self.item_count,
            output_format=self.context.format_name or "JSON",
            output_location="postgres://crawl_items",
            output_size_bytes=None,
        )

    def abort(self) -> None:
        logger.warning(f"Postgres storage aborted for run {self.context.run_id if self.context else 'unknown'}")
