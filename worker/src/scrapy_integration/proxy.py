"""
Transparent Scrapy Downloader Middleware for UI-configured Proxy Profiles & Pools.

Mounted into the crawler container at `/platform/output/platform_proxy.py` and
registered at downloader middleware priority 350 (before RetryMiddleware 550
and HttpProxyMiddleware 750) so Scrapy's built-in HttpProxyMiddleware handles
Proxy-Authorization headers automatically.
"""
from __future__ import annotations

import fnmatch
import json
import logging
import os
import random
from pathlib import Path
from typing import Any, Dict, List, Optional, Set
from urllib.parse import urlparse

try:
    from scrapy.exceptions import NotConfigured
except ImportError:  # pragma: no cover - allows standalone unit tests without scrapy
    class NotConfigured(Exception):  # type: ignore[no-redef]
        pass


logger = logging.getLogger(__name__)


def load_proxy_config() -> Dict[str, Any]:
    """Loads proxy configuration from file or environment variable."""
    config_path = os.environ.get(
        "PLATFORM_PROXY_CONFIG_FILE",
        "/platform/output/platform_proxy_config.json",
    )
    if config_path and Path(config_path).is_file():
        try:
            with open(config_path, "r", encoding="utf-8") as fh:
                data = json.load(fh)
                if isinstance(data, dict):
                    return data
        except Exception as exc:
            logger.warning("PlatformProxyMiddleware: failed to read %s: %s", config_path, exc)

    raw_env = os.environ.get("PLATFORM_PROXY_CONFIG", "").strip()
    if raw_env:
        try:
            data = json.loads(raw_env)
            if isinstance(data, dict):
                return data
        except Exception as exc:
            logger.warning("PlatformProxyMiddleware: invalid PLATFORM_PROXY_CONFIG JSON: %s", exc)

    return {}


def normalize_proxy_list(cfg: Dict[str, Any]) -> List[str]:
    """Extracts a clean list of proxy URLs from proxy_config."""
    proxies: List[str] = []
    raw_list = cfg.get("proxies")
    if isinstance(raw_list, list):
        for entry in raw_list:
            if isinstance(entry, str) and entry.strip():
                proxies.append(entry.strip())
            elif isinstance(entry, dict) and entry.get("enabled", True) and entry.get("url"):
                u = str(entry["url"]).strip()
                if u:
                    proxies.append(u)

    if not proxies and cfg.get("url"):
        u = str(cfg["url"]).strip()
        if u:
            proxies.append(u)

    return proxies


def should_bypass_host(hostname: Optional[str], bypass_domains: List[str]) -> bool:
    """Returns True if hostname matches any bypass rule."""
    if not hostname or not bypass_domains:
        return False
    host = hostname.lower().strip(".")
    for raw_pattern in bypass_domains:
        pattern = str(raw_pattern).strip().lower()
        if not pattern:
            continue
        if pattern == "*":
            return True
        if "*" in pattern or "?" in pattern:
            if fnmatch.fnmatch(host, pattern):
                return True
        else:
            clean = pattern.lstrip(".")
            if host == clean or host.endswith(f".{clean}"):
                return True
    return False


class PlatformProxyMiddleware:
    """
    Injects UI-configured proxies into Scrapy requests with support for:
    - Single proxy or multi-proxy pools
    - Rotation strategies: round_robin, random, sticky
    - Bypass domains (NO_PROXY)
    - Automatic proxy rotation & retry on configured HTTP status codes (e.g. 403, 429, 503)
    """

    def __init__(self, config: Dict[str, Any], max_retries: int = 2) -> None:
        if not config or not config.get("enabled", False):
            raise NotConfigured("Platform proxy is not enabled for this run.")

        self.proxies: List[str] = normalize_proxy_list(config)
        if not self.proxies:
            raise NotConfigured("Platform proxy config has no active proxy URLs.")

        strategy = str(config.get("rotationStrategy") or config.get("rotation_strategy") or "round_robin").lower()
        self.rotation_strategy: str = strategy if strategy in {"round_robin", "random", "sticky"} else "round_robin"

        raw_bypass = config.get("bypassDomains") or config.get("bypass_domains") or []
        self.bypass_domains: List[str] = [str(d).strip() for d in raw_bypass if str(d).strip()]

        raw_status = config.get("rotateOnStatus") or config.get("rotate_on_status")
        if raw_status is None:
            self.rotate_on_status: Set[int] = {403, 429, 503}
        else:
            self.rotate_on_status = {int(s) for s in raw_status if str(s).isdigit()}

        self.max_retries: int = max(0, int(max_retries))
        self._index: int = 0
        self._sticky_index: int = 0

        profile_name = config.get("profileName") or "custom"
        logger.info(
            "PlatformProxyMiddleware enabled (profile=%s, pool=%d, strategy=%s)",
            profile_name,
            len(self.proxies),
            self.rotation_strategy,
        )

    @classmethod
    def from_crawler(cls, crawler: Any) -> "PlatformProxyMiddleware":
        cfg = load_proxy_config()
        retry_times = crawler.settings.getint("RETRY_TIMES", 2) if getattr(crawler, "settings", None) else 2
        return cls(cfg, max_retries=retry_times)

    def _select_proxy(self, exclude: Optional[str] = None, force_rotate: bool = False) -> str:
        n = len(self.proxies)
        if n == 1:
            return self.proxies[0]

        if self.rotation_strategy == "random":
            candidates = [p for p in self.proxies if p != exclude] if exclude else self.proxies
            return random.choice(candidates or self.proxies)

        if self.rotation_strategy == "sticky":
            if force_rotate:
                self._sticky_index = (self._sticky_index + 1) % n
            return self.proxies[self._sticky_index]

        # Default: round_robin
        chosen = self.proxies[self._index % n]
        self._index = (self._index + 1) % n
        if exclude and chosen == exclude and n > 1:
            chosen = self.proxies[self._index % n]
            self._index = (self._index + 1) % n
        return chosen

    def _build_rotated_retry(self, request: Any, reason: str) -> Optional[Any]:
        if len(self.proxies) <= 1:
            return None

        retries = int(request.meta.get("_platform_proxy_retries", 0))
        if retries >= self.max_retries:
            return None

        prev_proxy = request.meta.get("_platform_proxy_url") or request.meta.get("proxy")
        new_req = request.copy()
        new_req.dont_filter = True
        new_req.meta["_platform_proxy_retries"] = retries + 1
        new_req.meta["_platform_proxy_rotate"] = True
        new_req.meta["_platform_proxy_exclude"] = prev_proxy
        new_req.meta.pop("proxy", None)
        if hasattr(new_req, "headers"):
            new_req.headers.pop(b"Proxy-Authorization", None)
            new_req.headers.pop("Proxy-Authorization", None)

        logger.debug(
            "PlatformProxyMiddleware rotating proxy for %s (retry %d/%d, reason=%s)",
            request.url,
            retries + 1,
            self.max_retries,
            reason,
        )
        return new_req

    def process_request(self, request: Any, spider: Any = None) -> None:
        # Respect explicit proxy set by user spider unless this is a platform rotation retry
        is_rotate = bool(request.meta.pop("_platform_proxy_rotate", False))
        exclude = request.meta.pop("_platform_proxy_exclude", None)

        if request.meta.get("proxy") and not is_rotate:
            return None

        hostname = urlparse(request.url).hostname
        if should_bypass_host(hostname, self.bypass_domains):
            return None

        proxy_url = self._select_proxy(exclude=exclude, force_rotate=is_rotate)
        request.meta["proxy"] = proxy_url
        request.meta["_platform_proxy_url"] = proxy_url
        return None

    def process_response(self, request: Any, response: Any, spider: Any = None) -> Any:
        if (
            self.rotate_on_status
            and getattr(response, "status", None) in self.rotate_on_status
            and request.meta.get("_platform_proxy_url")
        ):
            retry_req = self._build_rotated_retry(request, f"http_{response.status}")
            if retry_req is not None:
                return retry_req
        return response

    def process_exception(self, request: Any, exception: Exception, spider: Any = None) -> Any:
        if request.meta.get("_platform_proxy_url"):
            retry_req = self._build_rotated_retry(request, exception.__class__.__name__)
            if retry_req is not None:
                return retry_req
        return None
