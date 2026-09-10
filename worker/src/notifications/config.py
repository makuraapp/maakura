"""Platform notification configuration loading (worker side)."""

import json
from typing import Optional, Tuple

from src.database.repository import Repository


def _parse_json(raw: Optional[str]):
    if not raw:
        return None
    try:
        return json.loads(raw)
    except (ValueError, TypeError):
        return None


def load_platform_config(repo: Repository) -> Tuple[Optional[dict], Optional[dict]]:
    """
    Returns (smtp_config, telegram_config).
    Each config is the parsed JSON blob stored in system_settings, or None.
    """
    smtp_raw = repo.get_system_setting_raw("SMTP_CONFIG")
    telegram_raw = repo.get_system_setting_raw("TELEGRAM_CONFIG")

    return _parse_json(smtp_raw), _parse_json(telegram_raw)
