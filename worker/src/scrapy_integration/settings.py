from __future__ import annotations

import json
from typing import Any, Dict, List, Optional


def build_scrapy_command(
    spider_name: str,
    output_items_path: str = "/platform/output/items.jsonl",
    spider_args: Optional[Dict[str, Any]] = None,
    extra_settings: Optional[Dict[str, Any]] = None,
    proxy_enabled: bool = False,
) -> List[str]:
    """
    Builds the 'scrapy crawl <spider_name>' command with injected platform feeds and settings.
    Uses universal Scrapy output flags (-O <path>:jsonlines and -s FEEDS=...) to guarantee
    item output across all Scrapy versions.
    """
    log_level = (extra_settings or {}).get("LOG_LEVEL", "DEBUG")
    cmd = [
        "scrapy",
        "crawl",
        spider_name,
        "-O",
        f"{output_items_path}:jsonlines",
        "-s",
        "LOG_STDOUT=True",
        "-s",
        f"LOG_LEVEL={log_level}",
    ]

    # Injected feeds configuration for item capture
    feed_config = {
        output_items_path: {
            "format": "jsonlines",
            "encoding": "utf8",
            "store_empty": False,
            "overwrite": True,
        }
    }
    cmd.extend(["-s", f"FEEDS={json.dumps(feed_config)}"])

    # Additional custom settings + Injected platform request/response telemetry
    settings_to_apply = dict(extra_settings or {})

    # Low-overhead defaults that preserve all scraping & telemetry features
    settings_to_apply.setdefault("TELNETCONSOLE_ENABLED", False)
    settings_to_apply.setdefault("REACTOR_THREADPOOL_MAXSIZE", 4)

    # Inject platform telemetry middleware for full request & response details
    # Priority 585 ensures it runs after HttpCompressionMiddleware (590) on response decompression
    # NOTE: register ONLY as a downloader middleware. The extension is the same
    # class, and registering it as well creates a second instance that connects
    # the same signals with its own dedup set -- every request was written twice.
    dmw = dict(settings_to_apply.get("DOWNLOADER_MIDDLEWARES") or {})
    dmw["platform_telemetry.PlatformTelemetryMiddleware"] = 585
    if proxy_enabled:
        # Priority 350 runs before RetryMiddleware (550) and HttpProxyMiddleware (750)
        dmw["platform_proxy.PlatformProxyMiddleware"] = 350
    settings_to_apply["DOWNLOADER_MIDDLEWARES"] = dmw

    for k, v in settings_to_apply.items():
        if k == "LOG_LEVEL":
            continue
        if isinstance(v, (dict, list)):
            cmd.extend(["-s", f"{k}={json.dumps(v)}"])
        else:
            cmd.extend(["-s", f"{k}={v}"])

    # Spider arguments (-a key=value)
    if spider_args:
        for k, v in spider_args.items():
            # Skip internal platform metadata flags
            if str(k).startswith("_"):
                continue
            cmd.extend(["-a", f"{k}={v}"])

    return cmd


def build_environment_variables(
    proxy_config: Optional[Dict[str, Any]] = None,
    extra_env: Optional[Dict[str, str]] = None,
    settings_module: Optional[str] = None,
    project_name: Optional[str] = None,
    extra_pythonpaths: Optional[List[str]] = None,
) -> Dict[str, str]:
    """Constructs environment variables to be passed into the container."""
    env = dict(extra_env or {})

    # Ensure Python unbuffered mode and suppress runtime .pyc writes / glibc arena bloat
    env["PYTHONUNBUFFERED"] = "1"
    env.setdefault("PYTHONDONTWRITEBYTECODE", "1")
    env.setdefault("MALLOC_ARENA_MAX", "2")
    env.setdefault("PLAYWRIGHT_BROWSERS_PATH", "/ms-playwright")

    # Assemble PYTHONPATH including standard Scrapy project roots and spider modules
    paths = ["/app", "/app/crawlers", "/app/sources", "/app/spiders"]
    if settings_module:
        parts = settings_module.split(".")
        if len(parts) >= 2:
            pkg_path = "/app/" + "/".join(parts[:-1])
            if pkg_path not in paths:
                paths.append(pkg_path)
            spiders_sub = f"{pkg_path}/spiders"
            if spiders_sub not in paths:
                paths.append(spiders_sub)
        if len(parts) > 2:
            sub_root = "/app/" + "/".join(parts[:-2])
            if sub_root not in paths:
                paths.append(sub_root)
    if project_name:
        proj_dir = f"/app/{project_name}"
        if proj_dir not in paths:
            paths.append(proj_dir)
        proj_spiders = f"{proj_dir}/spiders"
        if proj_spiders not in paths:
            paths.append(proj_spiders)
    if extra_pythonpaths:
        for p in extra_pythonpaths:
            if p and p not in paths:
                paths.append(p)

    existing_pythonpath = env.get("PYTHONPATH", "")
    if existing_pythonpath:
        for p in existing_pythonpath.split(":"):
            if p and p not in paths:
                paths.append(p)

    env["PYTHONPATH"] = ":".join(paths)

    if settings_module:
        env["SCRAPY_SETTINGS_MODULE"] = settings_module

    if project_name:
        env["SCRAPY_PROJECT"] = project_name

    if proxy_config and proxy_config.get("enabled", False):
        proxies_list = proxy_config.get("proxies") or []
        first_url = proxy_config.get("url")
        if not first_url and isinstance(proxies_list, list) and proxies_list:
            first = proxies_list[0]
            first_url = first.get("url") if isinstance(first, dict) else first

        # Set standard HTTP_PROXY/HTTPS_PROXY env vars for single-proxy compatibility
        # (also helps non-Scrapy HTTP clients like requests/urllib inside spiders)
        if first_url:
            env["HTTP_PROXY"] = str(first_url)
            env["HTTPS_PROXY"] = str(first_url)
            env["http_proxy"] = str(first_url)
            env["https_proxy"] = str(first_url)

        bypass = proxy_config.get("bypassDomains") or proxy_config.get("bypass_domains") or []
        if isinstance(bypass, list) and bypass:
            no_proxy_val = ",".join(str(d).strip() for d in bypass if str(d).strip())
            if no_proxy_val:
                env["NO_PROXY"] = no_proxy_val
                env["no_proxy"] = no_proxy_val

        env.setdefault("PLATFORM_PROXY_CONFIG_FILE", "/platform/output/platform_proxy_config.json")

    return env
