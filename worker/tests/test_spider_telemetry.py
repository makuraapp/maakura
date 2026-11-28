import json
import os
from pathlib import Path
from unittest.mock import MagicMock
import pytest

from src.scrapy_integration.telemetry import PlatformTelemetryMiddleware


class DummyRequest:
    def __init__(self, url="https://example.com/api/data?page=1", method="GET", headers=None, body=None, cookies=None):
        self.url = url
        self.method = method
        self.headers = headers or {}
        self.body = body
        self.cookies = cookies or {}


class DummyResponse:
    def __init__(self, url="https://example.com/api/data?page=1", status=200, headers=None, body=b"Hello World", text="Hello World"):
        self.url = url
        self.status = status
        self.headers = headers or {}
        self.body = body
        self.text = text


def test_telemetry_disabled_mode(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    out_file = tmp_path / "requests.jsonl"
    monkeypatch.setenv("PLATFORM_REQUESTS_PATH", str(out_file))
    monkeypatch.setenv("PLATFORM_TELEMETRY_MODE", "disabled")

    middleware = PlatformTelemetryMiddleware()
    req = DummyRequest()
    res = DummyResponse()

    middleware.process_request(req, None)
    middleware.process_response(req, res, None)

    assert not out_file.exists()


def test_telemetry_summary_mode(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    out_file = tmp_path / "requests.jsonl"
    monkeypatch.setenv("PLATFORM_REQUESTS_PATH", str(out_file))
    monkeypatch.setenv("PLATFORM_TELEMETRY_MODE", "summary")

    middleware = PlatformTelemetryMiddleware()
    req = DummyRequest(headers={"User-Agent": b"TestSpider/1.0", "Authorization": b"Bearer secret123"})
    res = DummyResponse(headers={"Content-Type": b"text/plain"})

    middleware.process_request(req, None)
    middleware.process_response(req, res, None)

    assert out_file.exists()
    lines = [json.loads(line) for line in out_file.read_text("utf-8").splitlines() if line]
    assert len(lines) == 1
    rec = lines[0]
    assert rec["url"] == "https://example.com/api/data?page=1"
    assert rec["method"] == "GET"
    assert rec["status"] == 200
    # In summary mode, headers, params, cookies, payloads, previews are None
    assert rec["request_headers"] is None
    assert rec["request_params"] is None
    assert rec["request_cookies"] is None
    assert rec["request_payload"] is None
    assert rec["response_headers"] is None
    assert rec["response_preview"] is None


def test_telemetry_redact_headers(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    out_file = tmp_path / "requests.jsonl"
    monkeypatch.setenv("PLATFORM_REQUESTS_PATH", str(out_file))
    monkeypatch.setenv("PLATFORM_TELEMETRY_MODE", "full")
    monkeypatch.setenv("PLATFORM_REDACT_HEADERS", "true")

    middleware = PlatformTelemetryMiddleware()
    req = DummyRequest(
        headers={
            "User-Agent": b"Mozilla/5.0",
            "Authorization": b"Bearer sensitive_token",
            "X-Api-Key": b"secret-api-key",
            "Cookie": b"session=abc123xyz",
        },
        cookies={"session": "abc123xyz", "tracker": "trk_456"},
    )
    res = DummyResponse(
        headers={
            "Content-Type": b"text/html",
            "Set-Cookie": b"auth=logged_in; Secure; HttpOnly",
        }
    )

    middleware.process_request(req, None)
    middleware.process_response(req, res, None)

    lines = [json.loads(line) for line in out_file.read_text("utf-8").splitlines() if line]
    assert len(lines) == 1
    rec = lines[0]
    req_h = rec["request_headers"]
    assert req_h["User-Agent"] == "Mozilla/5.0"
    assert req_h["Authorization"] == "[REDACTED]"
    assert req_h["X-Api-Key"] == "[REDACTED]"
    assert req_h["Cookie"] == "[REDACTED]"

    assert rec["request_cookies"]["session"] == "[REDACTED]"
    assert rec["request_cookies"]["tracker"] == "[REDACTED]"

    res_h = rec["response_headers"]
    assert res_h["Content-Type"] == "text/html"
    assert res_h["Set-Cookie"] == "[REDACTED]"


def test_telemetry_max_requests_cap(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    out_file = tmp_path / "requests.jsonl"
    monkeypatch.setenv("PLATFORM_REQUESTS_PATH", str(out_file))
    monkeypatch.setenv("PLATFORM_TELEMETRY_MODE", "full")
    monkeypatch.setenv("PLATFORM_TELEMETRY_MAX_REQUESTS", "3")

    middleware = PlatformTelemetryMiddleware()

    for i in range(10):
        req = DummyRequest(url=f"https://example.com/page/{i}")
        res = DummyResponse(url=f"https://example.com/page/{i}")
        middleware.process_request(req, None)
        middleware.process_response(req, res, None)

    lines = [json.loads(line) for line in out_file.read_text("utf-8").splitlines() if line]
    assert len(lines) == 3


def test_telemetry_errors_only_mode(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    out_file = tmp_path / "requests.jsonl"
    monkeypatch.setenv("PLATFORM_REQUESTS_PATH", str(out_file))
    monkeypatch.setenv("PLATFORM_TELEMETRY_MODE", "errors_only")

    middleware = PlatformTelemetryMiddleware()

    # Pre-fill sample quota so we are past the initial 5 requests
    middleware._recorded_count = 5

    # 1. Successful 200 OK request -> should be summary only
    req200 = DummyRequest(url="https://example.com/page/success", headers={"User-Agent": b"Spider"})
    res200 = DummyResponse(url="https://example.com/page/success", status=200, headers={"Content-Type": b"text/html"})
    middleware.process_request(req200, None)
    middleware.process_response(req200, res200, None)

    # 2. Failed 404 Not Found request -> should capture full details
    req404 = DummyRequest(url="https://example.com/page/notfound", headers={"User-Agent": b"Spider", "Custom": b"Val"})
    res404 = DummyResponse(url="https://example.com/page/notfound", status=404, headers={"Content-Type": b"text/html"}, text="404 Page Not Found")
    middleware.process_request(req404, None)
    middleware.process_response(req404, res404, None)

    lines = [json.loads(line) for line in out_file.read_text("utf-8").splitlines() if line]
    assert len(lines) == 2

    # Verify 200 OK is summary
    assert lines[0]["status"] == 200
    assert lines[0]["request_headers"] is None
    assert lines[0]["response_preview"] is None

    # Verify 404 is full
    assert lines[1]["status"] == 404
    assert lines[1]["request_headers"] is not None
    assert lines[1]["request_headers"]["Custom"] == "Val"
    assert lines[1]["response_preview"] == "404 Page Not Found"


def _record(middleware, tmp_path, res):
    out_file = tmp_path / "requests.jsonl"
    req = DummyRequest(url=res.url)
    middleware.process_request(req, None)
    middleware.process_response(req, res, None)
    lines = [
        json.loads(line)
        for line in out_file.read_text("utf-8").splitlines()
        if line
    ]
    return lines[-1]["response_preview"]


def test_telemetry_preview_decompresses_brotli_textresponse(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    """A TextResponse recorded before HttpCompressionMiddleware runs still carries
    Content-Encoding: br and a raw brotli body. response.text then returns truthy
    mojibake, so the preview must decompress instead of trusting .text."""
    brotli = pytest.importorskip("brotli")
    from scrapy.http import TextResponse

    raw = b"<!doctype html>\n<html lang=en>\n<title>404 Not Found</title>\n"
    out_file = tmp_path / "requests.jsonl"
    monkeypatch.setenv("PLATFORM_REQUESTS_PATH", str(out_file))
    monkeypatch.setenv("PLATFORM_TELEMETRY_MODE", "full")

    res = TextResponse(
        url="https://quotes.toscrape.com/robots.txt",
        status=404,
        headers={
            "Content-Type": "text/html",
            "Content-Encoding": "br",
        },
        body=brotli.compress(raw),
    )
    # Guard: Scrapy decodes the raw bytes into mojibake, not the real text.
    assert res.text and "doctype" not in res.text

    preview = _record(PlatformTelemetryMiddleware(), tmp_path, res)
    assert preview == raw.decode("utf-8")


def test_telemetry_preview_decompresses_gzip(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    import gzip

    raw = b'{"ok": true, "page": 1}'
    out_file = tmp_path / "requests.jsonl"
    monkeypatch.setenv("PLATFORM_REQUESTS_PATH", str(out_file))
    monkeypatch.setenv("PLATFORM_TELEMETRY_MODE", "full")

    class GzipResponse(DummyResponse):
        pass

    res = GzipResponse(
        url="https://example.com/api/data",
        headers={"Content-Type": "application/json", "Content-Encoding": "gzip"},
        body=gzip.compress(raw),
    )

    preview = _record(PlatformTelemetryMiddleware(), tmp_path, res)
    assert preview == raw.decode("utf-8")


def test_telemetry_preview_undecodable_compression(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    """If decompression fails the preview must not be mojibake."""
    out_file = tmp_path / "requests.jsonl"
    monkeypatch.setenv("PLATFORM_REQUESTS_PATH", str(out_file))
    monkeypatch.setenv("PLATFORM_TELEMETRY_MODE", "full")

    res = DummyResponse(
        url="https://example.com/api/data",
        headers={"Content-Type": "text/plain", "Content-Encoding": "br"},
        body=b"not-actually-brotli",
        text="mojibake that must not be used",
    )

    preview = _record(PlatformTelemetryMiddleware(), tmp_path, res)
    assert preview.startswith("<compressed content:")
    assert "mojibake" not in preview
