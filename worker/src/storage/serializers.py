from __future__ import annotations

from abc import ABC, abstractmethod
import csv
import io
import json
from typing import Any, Dict, List, Optional, Set


class BaseSerializer(ABC):
    """Abstract serializer for converting items into raw output bytes."""

    @property
    @abstractmethod
    def format_name(self) -> str:
        ...

    @property
    @abstractmethod
    def file_extension(self) -> str:
        ...

    @property
    @abstractmethod
    def mime_type(self) -> str:
        ...

    @abstractmethod
    def start(self) -> bytes:
        """Returns header or prefix bytes (e.g. '[' for JSON array or CSV header)."""
        return b""

    @abstractmethod
    def serialize_batch(self, items: List[Dict[str, Any]]) -> bytes:
        """Serializes a batch of dictionaries into bytes."""
        ...

    @abstractmethod
    def finish(self) -> bytes:
        """Returns footer or suffix bytes (e.g. ']' for JSON array)."""
        return b""


class JSONLSerializer(BaseSerializer):
    """Line-delimited JSON (JSON Lines). Ideal for large streaming crawls."""

    @property
    def format_name(self) -> str:
        return "JSONL"

    @property
    def file_extension(self) -> str:
        return "jsonl"

    @property
    def mime_type(self) -> str:
        return "application/x-ndjson"

    def start(self) -> bytes:
        return b""

    def serialize_batch(self, items: List[Dict[str, Any]]) -> bytes:
        if not items:
            return b""
        lines = [json.dumps(item, ensure_ascii=False) + "\n" for item in items]
        return "".join(lines).encode("utf-8")

    def finish(self) -> bytes:
        return b""


class JSONSerializer(BaseSerializer):
    """Standard JSON array format [ {...}, {...} ]."""

    def __init__(self):
        self._is_first_batch = True

    @property
    def format_name(self) -> str:
        return "JSON"

    @property
    def file_extension(self) -> str:
        return "json"

    @property
    def mime_type(self) -> str:
        return "application/json"

    def start(self) -> bytes:
        self._is_first_batch = True
        return b"[\n"

    def serialize_batch(self, items: List[Dict[str, Any]]) -> bytes:
        if not items:
            return b""

        parts = []
        for item in items:
            prefix = "  " if self._is_first_batch else ",\n  "
            parts.append(prefix + json.dumps(item, ensure_ascii=False))
            self._is_first_batch = False

        return "".join(parts).encode("utf-8")

    def finish(self) -> bytes:
        return b"\n]\n"


class CSVSerializer(BaseSerializer):
    """Tabular CSV serializer with dynamic header handling."""

    def __init__(self, headers: Optional[List[str]] = None):
        self.headers = headers or []
        self._header_written = False
        self._known_fields: Set[str] = set(self.headers)

    @property
    def format_name(self) -> str:
        return "CSV"

    @property
    def file_extension(self) -> str:
        return "csv"

    @property
    def mime_type(self) -> str:
        return "text/csv"

    def start(self) -> bytes:
        return b""

    def serialize_batch(self, items: List[Dict[str, Any]]) -> bytes:
        if not items:
            return b""

        # Collect any new field names
        for item in items:
            for k in item.keys():
                if k not in self._known_fields:
                    self._known_fields.add(k)
                    self.headers.append(k)

        out = io.StringIO()
        writer = csv.DictWriter(
            out,
            fieldnames=self.headers,
            extrasaction="ignore",
            quoting=csv.QUOTE_MINIMAL,
        )

        if not self._header_written and self.headers:
            writer.writeheader()
            self._header_written = True

        for item in items:
            # Flatten non-primitive types to JSON string
            flat_item = {}
            for k, v in item.items():
                if isinstance(v, (dict, list)):
                    flat_item[k] = json.dumps(v, ensure_ascii=False)
                else:
                    flat_item[k] = v
            writer.writerow(flat_item)

        return out.getvalue().encode("utf-8")

    def finish(self) -> bytes:
        return b""


def get_serializer(format_name: Optional[str] = None) -> BaseSerializer:
    """Factory for format serializers (default: JSONL)."""
    fmt = (format_name or "JSONL").strip().upper()
    if fmt == "JSON":
        return JSONSerializer()
    elif fmt == "CSV":
        return CSVSerializer()
    else:
        return JSONLSerializer()
