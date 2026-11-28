from __future__ import annotations

import ast
import json
import logging
from pathlib import Path
import re
import decimal
import datetime
import uuid
from typing import Any, Dict, List, Optional

try:
    from itemadapter import ItemAdapter, is_item
except ImportError:
    ItemAdapter = None  # type: ignore
    is_item = lambda obj: False  # type: ignore

logger = logging.getLogger(__name__)


def normalize_item_payload(item: Any) -> Dict[str, Any]:
    """
    Normalizes any Scrapy supported item type (dict, scrapy.Item, @dataclass, @attr.s,
    Pydantic models) into a clean, JSON-serializable Python dictionary.
    """
    def _clean(val: Any) -> Any:
        if val is None or isinstance(val, (str, int, float, bool)):
            return val
        if is_item and is_item(val):
            return {str(k): _clean(v) for k, v in ItemAdapter(val).asdict().items()}
        if isinstance(val, dict):
            return {str(k): _clean(v) for k, v in val.items()}
        if isinstance(val, (list, tuple, set)):
            return [_clean(x) for x in val]
        if isinstance(val, (datetime.datetime, datetime.date)):
            return val.isoformat()
        if isinstance(val, decimal.Decimal):
            return float(val)
        if isinstance(val, uuid.UUID):
            return str(val)
        if isinstance(val, bytes):
            return val.decode("utf-8", errors="replace")
        if hasattr(val, "model_dump") and callable(val.model_dump):
            # Pydantic v2
            return _clean(val.model_dump())
        if hasattr(val, "dict") and callable(val.dict):
            # Pydantic v1
            return _clean(val.dict())
        if hasattr(val, "__dict__"):
            return {str(k): _clean(v) for k, v in val.__dict__.items() if not str(k).startswith("_")}
        return str(val)

    if is_item and is_item(item):
        raw_dict = ItemAdapter(item).asdict()
    elif isinstance(item, dict):
        raw_dict = item
    elif hasattr(item, "model_dump") and callable(item.model_dump):
        raw_dict = item.model_dump()
    elif hasattr(item, "dict") and callable(item.dict):
        raw_dict = item.dict()
    elif hasattr(item, "__dict__"):
        raw_dict = {str(k): v for k, v in item.__dict__.items() if not str(k).startswith("_")}
    else:
        raw_dict = {"value": item}

    return {str(k): _clean(v) for k, v in raw_dict.items()}


def _parse_call_representation(text: str) -> Optional[Dict[str, Any]]:
    """
    Parses class call representations from Scrapy logs like:
    QuoteItem(author='Einstein', tags=['science', 'physics'])
    Product(name='Laptop', price=999.99)
    """
    try:
        cleaned = re.sub(r"datetime\.datetime\(([^)]+)\)", r'"\1"', text)
        tree = ast.parse(cleaned.strip(), mode="eval")
        if isinstance(tree.body, ast.Call):
            result = {}
            for kw in tree.body.keywords:
                if kw.arg:
                    try:
                        result[kw.arg] = ast.literal_eval(kw.value)
                    except Exception:
                        try:
                            result[kw.arg] = ast.unparse(kw.value)
                        except Exception:
                            result[kw.arg] = str(kw.value)
            return result
    except Exception:
        pass
    return None


class ScrapyCollector:
    """Collects scraped items and crawl statistics from run artifacts and logs."""

    @staticmethod
    def normalize_item(item: Any) -> Dict[str, Any]:
        """Normalizes any item type into a standard JSON-compatible dict."""
        return normalize_item_payload(item)

    @staticmethod
    def read_items_from_jsonl(items_file: Path) -> List[Dict[str, Any]]:
        """Reads yielded items from a JSON Lines file, normalizing all item types."""
        items: List[Dict[str, Any]] = []
        if not items_file.exists():
            return items

        try:
            with open(items_file, "r", encoding="utf-8", errors="replace") as f:
                for line_num, line in enumerate(f, start=1):
                    line = line.strip()
                    if not line:
                        continue
                    try:
                        data = json.loads(line)
                        if isinstance(data, dict):
                            items.append(normalize_item_payload(data))
                    except json.JSONDecodeError:
                        # Fallback for Python dict or class call string formatting
                        try:
                            data = ast.literal_eval(line)
                            if isinstance(data, dict):
                                items.append(normalize_item_payload(data))
                        except Exception:
                            call_dict = _parse_call_representation(line)
                            if call_dict:
                                items.append(normalize_item_payload(call_dict))
        except Exception as e:
            logger.error(f"Failed to read items from {items_file}: {e}")
        return items

    @classmethod
    def extract_items_from_logs(cls, log_lines: List[str]) -> List[Dict[str, Any]]:
        """
        Fallback parser: Extracts scraped items logged by Scrapy to stdout/stderr.
        Supports:
        - Dictionaries: Scraped from <...>\n{'field': 'value', ...}
        - Class item objects: Scraped from <...>\nQuoteItem(author='...', ...)
        - Dataclass / Attr.s / Pydantic log representations
        """
        items: List[Dict[str, Any]] = []
        full_text = "\n".join(log_lines)

        # 1. Standard dict patterns: Scraped from <URL>:\n{...}
        dict_patterns = [
            r"Scraped from\s+<[^>]+>\s*(?:[\r\n\s]*)(\{[\s\S]*?\})(?=\s*(?:DEBUG|INFO|WARNING|ERROR|CRITICAL|$|\n\s*20\d\d-))",
            r"DEBUG:\s+Scraped from\s+<[^>]+>\s*(?:[\r\n\s]*)(\{[\s\S]*?\})",
            r"Scraped item\s*:\s*(\{[\s\S]*?\})",
        ]

        for pattern in dict_patterns:
            for match in re.finditer(pattern, full_text):
                raw_dict = match.group(1).strip()
                try:
                    parsed = json.loads(raw_dict)
                    if isinstance(parsed, dict):
                        norm = normalize_item_payload(parsed)
                        if norm not in items:
                            items.append(norm)
                except Exception:
                    try:
                        cleaned = re.sub(r"datetime\.datetime\(([^)]+)\)", r'"\1"', raw_dict)
                        parsed = ast.literal_eval(cleaned)
                        if isinstance(parsed, dict):
                            norm = normalize_item_payload(parsed)
                            if norm not in items:
                                items.append(norm)
                    except Exception:
                        pass

        # 2. Class call patterns: Scraped from <URL>:\nClassName(...)
        class_patterns = [
            r"Scraped from\s+<[^>]+>\s*\n\s*([A-Za-z_][A-Za-z0-9_]*\s*\([\s\S]*?\))(?=\s*(?:DEBUG|INFO|WARNING|ERROR|CRITICAL|$|\n\s*20\d\d-))",
            r"DEBUG: Scraped from\s+<[^>]+>\s*([A-Za-z_][A-Za-z0-9_]*\s*\(.*?\))",
        ]

        for pattern in class_patterns:
            for match in re.finditer(pattern, full_text):
                raw_call = match.group(1).strip()
                parsed = _parse_call_representation(raw_call)
                if parsed and isinstance(parsed, dict):
                    norm = normalize_item_payload(parsed)
                    if norm not in items:
                        items.append(norm)

        return items

    @staticmethod
    def read_stats_from_file(stats_file: Path) -> Optional[Dict[str, Any]]:
        """Reads statistics from a JSON file if present."""
        if not stats_file.exists():
            return None
        try:
            with open(stats_file, "r", encoding="utf-8") as f:
                data = json.load(f)
                return data if isinstance(data, dict) else None
        except Exception as e:
            logger.warning(f"Failed to read stats file {stats_file}: {e}")
            return None

    @classmethod
    def extract_stats_from_logs(cls, log_text: str) -> Dict[str, Any]:
        """
        Extracts Scrapy stats dumped at the end of crawl logs.
        Scrapy formats stats as:
        Dumping Scrapy stats:
        { ... }
        """
        stats: Dict[str, Any] = {}
        if not log_text:
            return stats

        # Find "Dumping Scrapy stats:" block
        pattern = r"Dumping Scrapy stats:\s*(\{.*?\n\})"
        match = re.search(pattern, log_text, re.DOTALL)
        if not match:
            pattern_loose = r"Dumping Scrapy stats:\s*(\{.*\})"
            match = re.search(pattern_loose, log_text, re.DOTALL)

        if match:
            raw_dict_str = match.group(1)
            try:
                cleaned = re.sub(
                    r"datetime\.datetime\(([^)]+)\)",
                    r'"\1"',
                    raw_dict_str,
                )
                parsed = ast.literal_eval(cleaned)
                if isinstance(parsed, dict):
                    for k, v in parsed.items():
                        if isinstance(v, (str, int, float, bool, list, dict)) or v is None:
                            stats[str(k)] = v
                        else:
                            stats[str(k)] = str(v)
            except Exception as e:
                logger.warning(f"Could not parse extracted Scrapy stats block: {e}")

        return stats
