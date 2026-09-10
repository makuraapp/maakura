import os
from pathlib import Path
import tempfile
import uuid
import pytest

from src.storage.serializers import (
    JSONLSerializer,
    JSONSerializer,
    CSVSerializer,
    get_serializer,
)
from src.storage.providers.interface import StorageContext
from src.storage.providers.filesystem import FilesystemCrawlStorage
from src.storage.providers.postgres import PostgresCrawlStorage
from src.storage.providers.s3 import S3CrawlStorage
from src.storage.providers.factory import StorageFactory
from src.database.models import CrawlRun, Project, Storage, RunStatus


def test_serializers():
    items = [
        {"title": "Item 1", "price": 10.5, "available": True},
        {"title": "Item 2", "price": 20.0, "tags": ["sale", "featured"]},
    ]

    # 1. JSONL Serializer
    jsonl = JSONLSerializer()
    data = jsonl.start() + jsonl.serialize_batch(items) + jsonl.finish()
    lines = data.decode("utf-8").strip().split("\n")
    assert len(lines) == 2
    assert "Item 1" in lines[0]
    assert "Item 2" in lines[1]

    # 2. JSON Serializer
    json_s = JSONSerializer()
    data = json_s.start() + json_s.serialize_batch(items) + json_s.finish()
    text = data.decode("utf-8")
    assert text.startswith("[")
    assert text.strip().endswith("]")
    assert "Item 1" in text

    # 3. CSV Serializer
    csv_s = CSVSerializer()
    data = csv_s.start() + csv_s.serialize_batch(items) + csv_s.finish()
    csv_text = data.decode("utf-8")
    assert "title" in csv_text
    assert "Item 1" in csv_text
    assert "10.5" in csv_text


def test_filesystem_storage_safe_path(tmp_path):
    storage = FilesystemCrawlStorage(base_dir=tmp_path)

    run_id = uuid.uuid4()
    project_id = uuid.uuid4()

    context = StorageContext(
        run_id=run_id,
        project_id=project_id,
        spider_name="quotes",
        storage_type="filesystem",
        config={"format": "JSONL"},
    )

    storage.open(context)
    storage.write_items([{"quote": "Hello world", "author": "Einstein"}])
    result = storage.finalize()

    assert result.item_count == 1
    assert result.output_format == "JSONL"
    assert result.output_location is not None
    assert result.output_size_bytes is not None
    assert result.output_size_bytes > 0


def test_filesystem_storage_path_traversal_prevention(tmp_path):
    storage = FilesystemCrawlStorage(base_dir=tmp_path)

    # Attempt path traversal
    with pytest.raises(PermissionError):
        storage._resolve_safe_path("../../etc/passwd")


def test_storage_factory_fallback(db_session_factory):
    run_id = uuid.uuid4()
    project_id = uuid.uuid4()
    dep_id = uuid.uuid4()

    run = CrawlRun(
        id=run_id,
        project_id=project_id,
        deployment_id=dep_id,
        spider_name="test_spider",
        status=RunStatus.QUEUED,
        resource_limits={},
        spider_args={},
    )

    storage_instance = StorageFactory.create_and_open(run, db_session_factory)
    assert isinstance(storage_instance, PostgresCrawlStorage)
