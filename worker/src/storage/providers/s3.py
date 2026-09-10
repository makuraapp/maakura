from __future__ import annotations

import logging
import os
from typing import Any, Dict, List, Optional
import tempfile

from src.storage.providers.interface import CrawlStorage, StorageContext, StorageFinalizeResult
from src.storage.serializers import BaseSerializer, get_serializer

logger = logging.getLogger(__name__)


class S3CrawlStorage(CrawlStorage):
    """
    S3-compatible object storage provider.
    Supports AWS S3, MinIO, Cloudflare R2, LocalStack, and Ceph.
    Streams items to a local buffer and uploads to S3 upon completion.
    """

    def __init__(self):
        self.context: Optional[StorageContext] = None
        self.serializer: Optional[BaseSerializer] = None
        self.temp_file: Optional[tempfile.NamedTemporaryFile] = None
        self.item_count = 0
        self.bytes_written = 0

    def open(self, context: StorageContext) -> None:
        self.context = context
        self.item_count = 0
        self.bytes_written = 0

        cfg = context.config or {}
        format_name = cfg.get("format") or context.format_name or "JSONL"
        self.serializer = get_serializer(format_name)

        # Create temporary file for streaming batch assembly before S3 upload
        self.temp_file = tempfile.NamedTemporaryFile(delete=False, suffix=f".{self.serializer.file_extension}")

        header_bytes = self.serializer.start()
        if header_bytes:
            self.temp_file.write(header_bytes)
            self.bytes_written += len(header_bytes)
            self.temp_file.flush()

        logger.info(f"Opened S3 storage buffer for run {context.run_id}")

    def write_items(self, items: List[Dict[str, Any]]) -> None:
        if not items or not self.temp_file or not self.serializer:
            return

        batch_bytes = self.serializer.serialize_batch(items)
        if batch_bytes:
            self.temp_file.write(batch_bytes)
            self.bytes_written += len(batch_bytes)
            self.temp_file.flush()

        self.item_count += len(items)

    def finalize(self) -> StorageFinalizeResult:
        if not self.context or not self.serializer or not self.temp_file:
            raise RuntimeError("S3 storage finalize called before open")

        footer_bytes = self.serializer.finish()
        if footer_bytes:
            self.temp_file.write(footer_bytes)
            self.bytes_written += len(footer_bytes)
        self.temp_file.close()

        cfg = self.context.config or {}
        creds = self.context.credentials or {}

        bucket = cfg.get("bucket", "crawler-data")
        prefix = (cfg.get("prefix") or "").strip("/ ")
        endpoint = cfg.get("endpoint")
        region = cfg.get("region", "us-east-1")

        # Construct S3 Object Key
        key_parts = []
        if prefix:
            key_parts.append(prefix)
        key_parts.append(f"projects/{self.context.project_id}/runs/{self.context.run_id}/items.{self.serializer.file_extension}")
        s3_key = "/".join(key_parts)

        logical_location = f"s3://{bucket}/{s3_key}"

        # Upload to S3
        self._upload_to_s3(
            file_path=self.temp_file.name,
            bucket=bucket,
            key=s3_key,
            endpoint=endpoint,
            region=region,
            credentials=creds,
            mime_type=self.serializer.mime_type,
        )

        size_bytes = os.path.getsize(self.temp_file.name) if os.path.exists(self.temp_file.name) else self.bytes_written

        # Clean up temp file
        try:
            os.unlink(self.temp_file.name)
        except Exception:
            pass

        logger.info(f"Finalized S3 storage for run {self.context.run_id} at {logical_location} ({self.item_count} items, {size_bytes} bytes)")

        return StorageFinalizeResult(
            item_count=self.item_count,
            output_format=self.serializer.format_name,
            output_location=logical_location,
            output_size_bytes=size_bytes,
        )

    def _upload_to_s3(
        self,
        file_path: str,
        bucket: str,
        key: str,
        endpoint: Optional[str],
        region: str,
        credentials: Dict[str, Any],
        mime_type: str,
    ) -> None:
        try:
            import boto3
            from botocore.config import Config

            client_kwargs: Dict[str, Any] = {
                "region_name": region,
                "config": Config(signature_version="s3v4"),
            }

            if endpoint:
                client_kwargs["endpoint_url"] = endpoint

            access_key = credentials.get("accessKeyId") or credentials.get("access_key")
            secret_key = credentials.get("secretAccessKey") or credentials.get("secret_key")
            session_token = credentials.get("sessionToken") or credentials.get("session_token")

            if access_key and secret_key:
                client_kwargs["aws_access_key_id"] = access_key
                client_kwargs["aws_secret_access_key"] = secret_key
                if session_token:
                    client_kwargs["aws_session_token"] = session_token

            s3_client = boto3.client("s3", **client_kwargs)

            logger.info(f"Uploading {file_path} to s3://{bucket}/{key}...")
            with open(file_path, "rb") as f:
                s3_client.put_object(
                    Bucket=bucket,
                    Key=key,
                    Body=f,
                    ContentType=mime_type,
                )
            logger.info(f"Successfully uploaded to s3://{bucket}/{key}")
        except ImportError:
            logger.error("boto3 is not installed; skipping live S3 upload")
        except Exception as e:
            logger.error(f"S3 upload error to s3://{bucket}/{key}: {e}", exc_info=True)
            raise e

    def abort(self) -> None:
        if self.temp_file:
            try:
                self.temp_file.close()
                if os.path.exists(self.temp_file.name):
                    os.unlink(self.temp_file.name)
            except Exception:
                pass
        logger.warning(f"Aborted S3 storage for run {self.context.run_id if self.context else 'unknown'}")
