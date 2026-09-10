from __future__ import annotations

import ast
import json
import logging
from pathlib import Path
import re
from typing import Any, Dict, List, Optional

logger = logging.getLogger(__name__)


class ScrapyCollector:
    """Collects scraped items and crawl statistics from run artifacts and logs."""

    @staticmethod
    def read_items_from_jsonl(items_file: Path) -> List[Dict[str, Any]]:
        """Reads yielded items from a JSON Lines file."""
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
                            items.append(data)
                    except json.JSONDecodeError:
                        # Fallback for Python dict string formatting
                        try:
                            data = ast.literal_eval(line)
                            if isinstance(data, dict):
                                items.append(data)
                        except Exception:
                            pass
        except Exception as e:
            logger.error(f"Failed to read items from {items_file}: {e}")
        return items

    @classmethod
    def extract_items_from_logs(cls, log_lines: List[str]) -> List[Dict[str, Any]]:
        """
        Fallback parser: Extracts scraped items logged by Scrapy to stdout/stderr.
        Scrapy logs items in the format:
        Scraped from <...>\n{'field': 'value', ...}
        """
        items: List[Dict[str, Any]] = []
        full_text = "\n".join(log_lines)

        # Match "Scraped from <URL>:\n{...}" or similar
        item_patterns = [
            r"Scraped from\s+<[^>]+>\s*\n\s*(\{[\s\S]*?\n\s*\})",
            r"DEBUG: Scraped from\s+<[^>]+>\s*(\{.*?\})",
        ]

        for pattern in item_patterns:
            for match in re.finditer(pattern, full_text):
                raw_dict = match.group(1).strip()
                try:
                    parsed = json.loads(raw_dict)
                    if isinstance(parsed, dict) and parsed not in items:
                        items.append(parsed)
                except Exception:
                    try:
                        # Safely parse python dict
                        cleaned = re.sub(r"datetime\.datetime\(([^)]+)\)", r'"\1"', raw_dict)
                        parsed = ast.literal_eval(cleaned)
                        if isinstance(parsed, dict) and parsed not in items:
                            items.append(parsed)
                    except Exception:
                        pass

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
