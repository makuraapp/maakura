"""
Platform Scrapy Telemetry Provider.

Captures comprehensive HTTP request and response metrics:
- Full Request URL
- Method (GET, POST, PUT, DELETE, etc.)
- Status Code & Status Text (200 OK, 308 Permanent Redirect, 404 Not Found, etc.)
- Duration / Latency (ms)
- Request Headers (User-Agent, Accept, etc.)
- Request Query Parameters (parsed key-values)
- Request Payload / Body (for POST/PUT requests, previewed up to 8KB)
- Cookies sent with the request
- Response Headers (Content-Type, Content-Length, Server, etc.)
- Response Size in bytes
- Response Body Preview (decoded text up to 4KB)
- Exception / Failure details if request errored

Can be loaded either as a Scrapy Downloader Middleware or a Scrapy Extension.
Writes structured JSONL entries to /platform/output/requests.jsonl in real time.
"""
from __future__ import annotations

import json
import os
import time
from datetime import datetime, timezone
from http import HTTPStatus
from typing import Any, Dict, Optional
from urllib.parse import parse_qs, urlparse


class PlatformTelemetryMiddleware:
    """Downloader Middleware & Extension for Scrapy to record granular request/response activity."""

    def __init__(self, stats: Optional[Any] = None):
        self.stats = stats
        self.output_path = os.environ.get(
            "PLATFORM_REQUESTS_PATH", "/platform/output/requests.jsonl"
        )
        mode_env = os.environ.get("PLATFORM_TELEMETRY_MODE", "inherit").strip().lower()
        self.mode = "full" if mode_env in ("", "inherit") else mode_env

        max_req_env = os.environ.get("PLATFORM_TELEMETRY_MAX_REQUESTS", "").strip()
        try:
            self.max_requests = int(max_req_env) if max_req_env else 5000
        except ValueError:
            self.max_requests = 5000

        redact_env = os.environ.get("PLATFORM_REDACT_HEADERS", "true").strip().lower()
        self.redact_headers = redact_env not in ("false", "0", "no")

        self._recorded_count = 0
        self._start_times: Dict[int, float] = {}
        self._recorded_keys: set = set()

    @classmethod
    def from_crawler(cls, crawler: Any) -> "PlatformTelemetryMiddleware":
        stats = getattr(crawler, "stats", None)
        instance = cls(stats)
        # Also connect to signals if loaded as an extension
        try:
            from scrapy import signals

            if hasattr(crawler, "signals"):
                if hasattr(signals, "request_reached_downloader"):
                    crawler.signals.connect(
                        instance._on_signal_request,
                        signal=signals.request_reached_downloader,
                    )
                if hasattr(signals, "response_downloaded"):
                    crawler.signals.connect(
                        instance._on_signal_response,
                        signal=signals.response_downloaded,
                    )
        except Exception:
            pass
        return instance

    def process_request(self, request: Any, spider: Any) -> None:
        """Called before sending request to the downloader."""
        if self.mode == "disabled":
            return None
        try:
            self._start_times[id(request)] = time.time()
        except Exception:
            pass
        return None

    def process_response(self, request: Any, response: Any, spider: Any) -> Any:
        """Called after response is returned from downloader."""
        if self.mode == "disabled":
            return response
        try:
            start_time = self._start_times.pop(id(request), None)
            duration_ms = (
                int((time.time() - start_time) * 1000) if start_time else None
            )
            self._record_activity(request, response=response, duration_ms=duration_ms)
        except Exception:
            pass
        return response

    def process_exception(self, request: Any, exception: Any, spider: Any) -> None:
        """Called if download failed with an exception."""
        if self.mode == "disabled":
            return None
        try:
            start_time = self._start_times.pop(id(request), None)
            duration_ms = (
                int((time.time() - start_time) * 1000) if start_time else None
            )
            self._record_activity(request, exception=exception, duration_ms=duration_ms)
        except Exception:
            pass
        return None

    def _on_signal_request(self, request: Any, spider: Any) -> None:
        try:
            if id(request) not in self._start_times:
                self._start_times[id(request)] = time.time()
        except Exception:
            pass

    def _on_signal_response(self, response: Any, request: Any, spider: Any) -> None:
        try:
            start_time = self._start_times.pop(id(request), None)
            duration_ms = (
                int((time.time() - start_time) * 1000) if start_time else None
            )
            self._record_activity(request, response=response, duration_ms=duration_ms)
        except Exception:
            pass

    def _record_activity(
        self,
        request: Any,
        response: Optional[Any] = None,
        exception: Optional[Any] = None,
        duration_ms: Optional[int] = None,
    ) -> None:
        try:
            if self.mode == "disabled":
                return
            if self.max_requests > 0 and self._recorded_count >= self.max_requests:
                return

            req_key = f"{id(request)}_{getattr(response, 'status', None)}"
            if req_key in self._recorded_keys:
                return
            self._recorded_keys.add(req_key)

            raw_url = str(getattr(request, "url", "") or "")
            if not raw_url:
                return

            method = str(getattr(request, "method", "GET") or "GET").upper()

            # Response metrics
            status = getattr(response, "status", None) if response is not None else None
            status_text: Optional[str] = None
            if status is not None:
                try:
                    status_text = HTTPStatus(status).phrase
                except Exception:
                    status_text = f"HTTP {status}"

            res_size = 0
            if response is not None and hasattr(response, "body") and response.body:
                res_size = len(response.body)

            # Determine whether full payload should be captured
            # "summary": metadata only (no headers, params, cookies, payloads, previews)
            # "errors_only": full payload on >=400 or exception, or initial 5 requests sample; summary for 2xx/3xx
            # "full": full payload on all requests
            is_error = (status is not None and status >= 400) or exception is not None
            is_sample = self._recorded_count < 5
            capture_full = (self.mode == "full") or (self.mode == "errors_only" and (is_error or is_sample))

            req_headers: Optional[Dict[str, str]] = None
            params: Optional[Dict[str, Any]] = None
            req_cookies: Optional[Dict[str, Any]] = None
            req_payload: Optional[str] = None
            res_headers: Optional[Dict[str, str]] = None
            res_preview: Optional[str] = None

            if capture_full:
                parsed = urlparse(raw_url)
                if parsed.query:
                    try:
                        params = {
                            k: v[0] if len(v) == 1 else v
                            for k, v in parse_qs(parsed.query).items()
                        }
                    except Exception:
                        pass

                # Extract request headers
                if hasattr(request, "headers") and request.headers:
                    extracted_req_h: Dict[str, str] = {}
                    try:
                        for k, v in request.headers.items():
                            key = (
                                k.decode("utf-8", "replace")
                                if isinstance(k, bytes)
                                else str(k)
                            )
                            if isinstance(v, (list, tuple)):
                                val = b", ".join(
                                    item if isinstance(item, bytes) else str(item).encode()
                                    for item in v
                                ).decode("utf-8", "replace")
                            elif isinstance(v, bytes):
                                val = v.decode("utf-8", "replace")
                            else:
                                val = str(v)

                            if self.redact_headers and any(
                                s in key.lower()
                                for s in (
                                    "authorization",
                                    "cookie",
                                    "token",
                                    "key",
                                    "secret",
                                    "password",
                                )
                            ):
                                val = "[REDACTED]"
                            extracted_req_h[key] = val
                    except Exception:
                        pass
                    if extracted_req_h:
                        req_headers = extracted_req_h

                # Extract cookies
                if hasattr(request, "cookies") and request.cookies:
                    extracted_cookies: Dict[str, Any] = {}
                    try:
                        if isinstance(request.cookies, dict):
                            extracted_cookies = dict(request.cookies)
                        elif isinstance(request.cookies, list):
                            for c in request.cookies:
                                if isinstance(c, dict) and "name" in c:
                                    extracted_cookies[str(c["name"])] = c.get("value", "")
                        if self.redact_headers and extracted_cookies:
                            extracted_cookies = {k: "[REDACTED]" for k in extracted_cookies}
                    except Exception:
                        pass
                    if extracted_cookies:
                        req_cookies = extracted_cookies

                # Extract request payload / body
                if hasattr(request, "body") and request.body:
                    try:
                        req_payload = request.body[:8192].decode("utf-8", errors="replace")
                    except Exception:
                        req_payload = f"<binary body: {len(request.body)} bytes>"

                if response is not None:
                    if hasattr(response, "headers") and response.headers:
                        extracted_res_h: Dict[str, str] = {}
                        try:
                            for k, v in response.headers.items():
                                key = (
                                    k.decode("utf-8", "replace")
                                    if isinstance(k, bytes)
                                    else str(k)
                                )
                                if isinstance(v, (list, tuple)):
                                    val = b", ".join(
                                        item
                                        if isinstance(item, bytes)
                                        else str(item).encode()
                                        for item in v
                                    ).decode("utf-8", "replace")
                                elif isinstance(v, bytes):
                                    val = v.decode("utf-8", "replace")
                                else:
                                    val = str(v)

                                if self.redact_headers and any(
                                    s in key.lower()
                                    for s in (
                                        "set-cookie",
                                        "authorization",
                                        "token",
                                        "key",
                                        "secret",
                                    )
                                ):
                                    val = "[REDACTED]"
                                extracted_res_h[key] = val
                        except Exception:
                            pass
                        if extracted_res_h:
                            res_headers = extracted_res_h

                    # 1. Prefer Scrapy's decompressed and decoded text if available (TextResponse / HtmlResponse)
                    if hasattr(response, "text") and response.text:
                        try:
                            res_preview = str(response.text)[:4096]
                        except Exception:
                            pass

                    # 2. Otherwise inspect body and decompress if Content-Encoding is present
                    if not res_preview and hasattr(response, "body") and response.body:
                        body_bytes = bytes(response.body)
                        ce = (
                            (res_headers.get("Content-Encoding") if res_headers else "")
                            or (res_headers.get("content-encoding") if res_headers else "")
                            or ""
                        ).lower()

                        if "br" in ce:
                            try:
                                import brotli
                                body_bytes = brotli.decompress(body_bytes)
                            except Exception:
                                pass
                        elif "gzip" in ce:
                            try:
                                import gzip
                                body_bytes = gzip.decompress(body_bytes)
                            except Exception:
                                pass
                        elif "deflate" in ce:
                            try:
                                import zlib
                                body_bytes = zlib.decompress(body_bytes)
                            except Exception:
                                pass
                        elif "zstd" in ce:
                            try:
                                import zstandard
                                body_bytes = zstandard.ZstdDecompressor().decompress(body_bytes)
                            except Exception:
                                pass

                        ct = (
                            (res_headers.get("Content-Type") if res_headers else "")
                            or (res_headers.get("content-type") if res_headers else "")
                            or ""
                        ).lower()
                        if not ct or any(
                            t in ct
                            for t in ["text", "json", "xml", "html", "javascript", "csv"]
                        ):
                            try:
                                res_preview = body_bytes[:4096].decode(
                                    "utf-8", errors="replace"
                                )
                            except Exception:
                                res_preview = f"<binary content: {res_size} bytes>"

            error_msg: Optional[str] = str(exception) if exception else None

            record = {
                "url": raw_url,
                "method": method,
                "status": status,
                "status_text": status_text,
                "duration_ms": duration_ms,
                "timestamp": datetime.now(timezone.utc).isoformat(),
                "request_headers": req_headers,
                "request_params": params,
                "request_payload": req_payload,
                "request_cookies": req_cookies,
                "response_headers": res_headers,
                "response_size": res_size,
                "response_preview": res_preview,
                "error": error_msg,
            }

            os.makedirs(os.path.dirname(self.output_path), exist_ok=True)
            with open(self.output_path, "a", encoding="utf-8") as f:
                f.write(json.dumps(record, ensure_ascii=False) + "\n")
            self._recorded_count += 1
        except Exception:
            pass


# Alias so both class names work interchangeably
PlatformTelemetryExtension = PlatformTelemetryMiddleware
