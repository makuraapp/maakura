from __future__ import annotations

import logging
from typing import Any, Callable, Dict, Optional
import uuid
from sqlalchemy.orm import Session

from src.crypto_utils import decrypt_credentials
from src.database.models import CrawlRun, Storage
from src.storage.providers.filesystem import FilesystemCrawlStorage
from src.storage.providers.interface import CrawlStorage, StorageContext
from src.storage.providers.postgres import PostgresCrawlStorage
from src.storage.providers.s3 import S3CrawlStorage

logger = logging.getLogger(__name__)


class StorageFactory:
    """Factory for creating and initializing CrawlStorage providers."""

    @staticmethod
    def create_and_open(
        run: CrawlRun,
        session_factory: Callable[[], Session],
    ) -> CrawlStorage:
        """
        Creates, configures, and opens the appropriate CrawlStorage provider
        for a given crawl run.
        """
        storage_record: Optional[Storage] = run.storage
        storage_type = "postgres"
        config: Dict[str, Any] = {}
        credentials: Optional[Dict[str, Any]] = None
        storage_name: Optional[str] = None
        storage_id: Optional[uuid.UUID] = None
        format_name = run.output_format or "JSONL"

        if storage_record and storage_record.enabled:
            storage_type = storage_record.type.lower()
            storage_name = storage_record.name
            storage_id = storage_record.id
            config = storage_record.config or {}
            format_name = config.get("format") or run.output_format or "JSONL"

            # Decrypt credentials if present
            raw_creds = storage_record.credentials
            if isinstance(raw_creds, dict):
                credentials = raw_creds
            elif isinstance(raw_creds, str):
                credentials = decrypt_credentials(raw_creds)

        context = StorageContext(
            run_id=run.id,
            project_id=run.project_id,
            spider_name=run.spider_name,
            storage_id=storage_id,
            storage_name=storage_name,
            storage_type=storage_type,
            config=config,
            credentials=credentials,
            format_name=format_name,
        )

        storage_instance: CrawlStorage

        if storage_type == "filesystem":
            storage_instance = FilesystemCrawlStorage()
        elif storage_type == "s3":
            storage_instance = S3CrawlStorage()
        else:
            storage_instance = PostgresCrawlStorage(session_factory)

        storage_instance.open(context)
        return storage_instance
