"""
Shared bootstrap helpers for remote cloud container backends (AWS ECS Fargate,
Google Cloud Run Jobs).

Builds self-contained container commands and environment variables so any
Scrapy Docker image can run remotely with:
- UI-configured Proxy Profiles & Pools (PlatformProxyMiddleware injected at runtime)
- Real-time item & log streaming back to Maakura's /api/runs/<id>/ingest API
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
import uuid

from src.database.models import CrawlRun, Deployment
from src.scrapy_integration.settings import build_environment_variables


def _get_ingest_secret() -> str:
    return (
        os.environ.get("ENCRYPTION_KEY")
        or os.environ.get("NEXTAUTH_SECRET")
        or os.environ.get("SECRET_KEY")
        or "maakura-default-secure-secret-key-32b"
    )


def generate_ingest_token(run_id: uuid.UUID | str) -> str:
    """Generates HMAC-SHA256 ingest token matching web/app/api/runs/[id]/ingest/route.ts."""
    secret = _get_ingest_secret().encode("utf-8")
    msg = f"run-ingest:{str(run_id)}".encode("utf-8")
    return hmac.new(secret, msg, hashlib.sha256).hexdigest()


def _load_proxy_middleware_b64() -> str:
    proxy_src = Path(__file__).resolve().parent.parent / "scrapy_integration" / "proxy.py"
    if not proxy_src.is_file():
        return ""
    return base64.b64encode(proxy_src.read_bytes()).decode("ascii")


_REMOTE_BOOTSTRAP_SCRIPT = r"""
import base64, json, os, subprocess, sys, threading, time, urllib.request
from pathlib import Path

runtime_dir = Path("/tmp/platform_runtime")
runtime_dir.mkdir(parents=True, exist_ok=True)

proxy_b64 = os.environ.get("PLATFORM_PROXY_MODULE_B64", "")
if proxy_b64:
    (runtime_dir / "platform_proxy.py").write_bytes(base64.b64decode(proxy_b64))

proxy_cfg = os.environ.get("PLATFORM_PROXY_CONFIG", "")
if proxy_cfg:
    (runtime_dir / "platform_proxy_config.json").write_text(proxy_cfg, encoding="utf-8")
    os.environ["PLATFORM_PROXY_CONFIG_FILE"] = str(runtime_dir / "platform_proxy_config.json")

os.environ["PYTHONPATH"] = f"{runtime_dir}:{os.environ.get('PYTHONPATH', '')}".rstrip(":")

ingest_url = os.environ.get("PLATFORM_INGEST_URL", "").strip()
ingest_token = os.environ.get("PLATFORM_INGEST_TOKEN", "").strip()
items_path = runtime_dir / "items.jsonl"

def post_ingest(payload):
    if not ingest_url or not ingest_token:
        return
    try:
        req = urllib.request.Request(
            ingest_url,
            data=json.dumps(payload).encode("utf-8"),
            headers={
                "Content-Type": "application/json",
                "X-Platform-Ingest-Token": ingest_token,
            },
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=15) as _:
            pass
    except Exception as exc:
        sys.stderr.write(f"[maakura-remote] ingest error: {exc}\n")

stop_event = threading.Event()
def tail_items():
    offset = 0
    while not stop_event.is_set():
        batch = []
        if items_path.is_file():
            with open(items_path, "r", encoding="utf-8") as fh:
                fh.seek(offset)
                for line in fh:
                    line = line.strip()
                    if line:
                        try:
                            batch.append(json.loads(line))
                        except Exception:
                            pass
                offset = fh.tell()
        if batch:
            for i in range(0, len(batch), 100):
                post_ingest({"items": batch[i:i+100]})
        time.sleep(2.0)
    if items_path.is_file():
        batch = []
        with open(items_path, "r", encoding="utf-8") as fh:
            fh.seek(offset)
            for line in fh:
                line = line.strip()
                if line:
                    try:
                        batch.append(json.loads(line))
                    except Exception:
                        pass
        if batch:
            for i in range(0, len(batch), 100):
                post_ingest({"items": batch[i:i+100]})

t = threading.Thread(target=tail_items, daemon=True)
t.start()

cmd = json.loads(os.environ["PLATFORM_SCRAPY_CMD_JSON"])
proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1)
log_buf = []
last_flush = time.time()
for line in proc.stdout:
    sys.stdout.write(line)
    sys.stdout.flush()
    log_buf.append({"stream": "stdout", "message": line.rstrip("\r\n")})
    if len(log_buf) >= 25 or (time.time() - last_flush) >= 2.0:
        post_ingest({"logs": log_buf})
        log_buf = []
        last_flush = time.time()

rc = proc.wait()
if log_buf:
    post_ingest({"logs": log_buf})
stop_event.set()
t.join(timeout=15)
sys.exit(rc)
""".strip()


def build_remote_execution_spec(
    run: CrawlRun,
    deployment: Deployment,
    ingest_base_url: Optional[str] = None,
) -> Tuple[List[str], Dict[str, str]]:
    """
    Constructs (command, env) for running a Scrapy crawl inside a remote
    cloud container (AWS ECS Fargate / Google Cloud Run Jobs).
    """
    dep_meta: Dict[str, Any] = {}
    if hasattr(deployment, "metadata_") and isinstance(deployment.metadata_, dict):
        dep_meta = deployment.metadata_
    elif isinstance(getattr(deployment, "metadata", None), dict):
        dep_meta = deployment.metadata

    settings_module = dep_meta.get("settings_module") or dep_meta.get("settingsModule")
    project_name = dep_meta.get("project_name") or dep_meta.get("projectName")

    proxy_enabled = bool(
        isinstance(run.proxy_config, dict) and run.proxy_config.get("enabled", False)
    )

    items_path = "/tmp/platform_runtime/items.jsonl"
    scrapy_cmd = [
        "scrapy",
        "crawl",
        run.spider_name,
        "-O",
        f"{items_path}:jsonlines",
        "-s",
        "LOG_STDOUT=True",
        "-s",
        "LOG_LEVEL=INFO",
    ]
    if proxy_enabled:
        scrapy_cmd.extend(
            ["-s", f'DOWNLOADER_MIDDLEWARES={json.dumps({"platform_proxy.PlatformProxyMiddleware": 350})}']
        )

    if isinstance(run.spider_args, dict):
        for k, v in run.spider_args.items():
            if str(k).startswith("_"):
                continue
            scrapy_cmd.extend(["-a", f"{k}={v}"])

    env = build_environment_variables(
        proxy_config=run.proxy_config,
        settings_module=settings_module,
        project_name=project_name,
        extra_pythonpaths=["/tmp/platform_runtime", "/app/spiders"],
    )

    env["PLATFORM_SCRAPY_CMD_JSON"] = json.dumps(scrapy_cmd)

    if proxy_enabled:
        env["PLATFORM_PROXY_CONFIG"] = json.dumps(run.proxy_config)
        proxy_b64 = _load_proxy_middleware_b64()
        if proxy_b64:
            env["PLATFORM_PROXY_MODULE_B64"] = proxy_b64

    base_url = (ingest_base_url or os.environ.get("AUTH_URL") or "").strip().rstrip("/")
    if base_url:
        env["PLATFORM_INGEST_URL"] = f"{base_url}/api/runs/{run.id}/ingest"
        env["PLATFORM_INGEST_TOKEN"] = generate_ingest_token(run.id)

    command = ["python3", "-c", _REMOTE_BOOTSTRAP_SCRIPT]
    return command, env
