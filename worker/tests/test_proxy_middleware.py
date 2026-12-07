from __future__ import annotations

import json
from dataclasses import dataclass, field
from typing import Any, Dict

import pytest

from src.scrapy_integration.proxy import (
    NotConfigured,
    PlatformProxyMiddleware,
    should_bypass_host,
)
from src.scrapy_integration.settings import (
    build_environment_variables,
    build_scrapy_command,
)


@dataclass
class FakeRequest:
    url: str
    meta: Dict[str, Any] = field(default_factory=dict)
    headers: Dict[Any, Any] = field(default_factory=dict)
    dont_filter: bool = False

    def copy(self) -> "FakeRequest":
        return FakeRequest(
            url=self.url,
            meta=dict(self.meta),
            headers=dict(self.headers),
            dont_filter=self.dont_filter,
        )


@dataclass
class FakeResponse:
    status: int


def test_disabled_proxy_raises_not_configured():
    with pytest.raises(NotConfigured):
        PlatformProxyMiddleware({"enabled": False, "proxies": ["http://p1:8080"]})

    with pytest.raises(NotConfigured):
        PlatformProxyMiddleware({"enabled": True, "proxies": []})


def test_round_robin_rotation():
    mw = PlatformProxyMiddleware(
        {
            "enabled": True,
            "proxies": ["http://p1:8080", "http://p2:8080", "http://p3:8080"],
            "rotationStrategy": "round_robin",
        }
    )

    assigned = []
    for _ in range(4):
        req = FakeRequest("https://example.com/page")
        mw.process_request(req)
        assigned.append(req.meta["proxy"])

    assert assigned == [
        "http://p1:8080",
        "http://p2:8080",
        "http://p3:8080",
        "http://p1:8080",
    ]


def test_sticky_rotates_only_on_status_code():
    mw = PlatformProxyMiddleware(
        {
            "enabled": True,
            "proxies": ["http://p1:8080", "http://p2:8080"],
            "rotationStrategy": "sticky",
            "rotateOnStatus": [403, 429],
        },
        max_retries=2,
    )

    r1 = FakeRequest("https://example.com/a")
    mw.process_request(r1)
    assert r1.meta["proxy"] == "http://p1:8080"

    r2 = FakeRequest("https://example.com/b")
    mw.process_request(r2)
    assert r2.meta["proxy"] == "http://p1:8080"

    # Trigger 429 -> should return a retry request that switches to p2
    retried = mw.process_response(r2, FakeResponse(status=429))
    assert isinstance(retried, FakeRequest)
    assert retried.dont_filter is True
    assert "proxy" not in retried.meta

    mw.process_request(retried)
    assert retried.meta["proxy"] == "http://p2:8080"

    # Subsequent normal response passes through untouched
    ok_resp = FakeResponse(status=200)
    assert mw.process_response(retried, ok_resp) is ok_resp


def test_bypass_domains():
    assert should_bypass_host("localhost", ["localhost", "*.internal.local"]) is True
    assert should_bypass_host("api.internal.local", ["*.internal.local"]) is True
    assert should_bypass_host("sub.example.com", ["example.com"]) is True
    assert should_bypass_host("other.org", ["example.com", "localhost"]) is False

    mw = PlatformProxyMiddleware(
        {
            "enabled": True,
            "proxies": ["http://p1:8080"],
            "bypassDomains": ["localhost", "*.internal"],
        }
    )

    req_local = FakeRequest("http://localhost:8000/health")
    mw.process_request(req_local)
    assert "proxy" not in req_local.meta

    req_ext = FakeRequest("https://quotes.toscrape.com/")
    mw.process_request(req_ext)
    assert req_ext.meta["proxy"] == "http://p1:8080"


def test_build_scrapy_command_and_env_with_proxy_pool():
    cmd = build_scrapy_command("quotes", proxy_enabled=True)
    dmw_arg = next(a for a in cmd if a.startswith("DOWNLOADER_MIDDLEWARES="))
    dmw = json.loads(dmw_arg.split("=", 1)[1])
    assert dmw["platform_proxy.PlatformProxyMiddleware"] == 350
    assert dmw["platform_telemetry.PlatformTelemetryMiddleware"] == 585

    env = build_environment_variables(
        proxy_config={
            "enabled": True,
            "proxies": ["http://u:p@p1:8080", "http://u:p@p2:8080"],
            "bypassDomains": ["localhost", "127.0.0.1"],
        }
    )
    assert env["HTTP_PROXY"] == "http://u:p@p1:8080"
    assert env["HTTPS_PROXY"] == "http://u:p@p1:8080"
    assert env["NO_PROXY"] == "localhost,127.0.0.1"
    assert env["PLATFORM_PROXY_CONFIG_FILE"] == "/platform/output/platform_proxy_config.json"
