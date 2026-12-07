"""
Google Cloud Run Jobs Execution Backend.

Executes Scrapy spider containers on Google Cloud Run Jobs via the Cloud Run v2
REST API, authenticating with a Service Account JSON key (RS256 JWT -> OAuth2)
using pyjwt + cryptography (no extra Google SDK dependency required).
"""
from __future__ import annotations

import json
import logging
import threading
import time
from typing import Any, Callable, Dict, List, Optional, Set
import urllib.error
import urllib.parse
import urllib.request
import uuid

import jwt

from src.config import settings
from src.crypto_utils import decrypt_credentials
from src.database.models import ComputeTarget, CrawlRun, Deployment
from src.execution.interface import ExecutionResult
from src.execution.remote_bootstrap import build_remote_execution_spec

logger = logging.getLogger(__name__)

CLOUD_RUN_SCOPE = "https://www.googleapis.com/auth/cloud-platform"
OAUTH_TOKEN_URL = "https://oauth2.googleapis.com/token"
CLOUD_RUN_API_BASE = "https://run.googleapis.com/v2"


def mint_gcp_access_token(service_account: Dict[str, Any]) -> str:
    """Exchanges a GCP Service Account key dict for an OAuth2 Bearer access token."""
    client_email = service_account.get("client_email")
    private_key = service_account.get("private_key")
    token_uri = service_account.get("token_uri") or OAUTH_TOKEN_URL

    if not client_email or not private_key:
        raise ValueError("GCP Service Account JSON is missing client_email or private_key.")

    now = int(time.time())
    assertion = jwt.encode(
        {
            "iss": client_email,
            "scope": CLOUD_RUN_SCOPE,
            "aud": token_uri,
            "iat": now,
            "exp": now + 3600,
        },
        private_key,
        algorithm="RS256",
    )

    body = urllib.parse.urlencode(
        {
            "grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer",
            "assertion": assertion,
        }
    ).encode("utf-8")

    req = urllib.request.Request(
        token_uri,
        data=body,
        headers={"Content-Type": "application/x-www-form-urlencoded"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=20) as resp:
        data = json.loads(resp.read().decode("utf-8"))
        token = data.get("access_token")
        if not token:
            raise RuntimeError(f"OAuth2 response missing access_token: {data}")
        return str(token)


class GcpCloudRunExecutionBackend:
    """Executes crawl runs as Google Cloud Run Job executions."""

    def __init__(self, target: ComputeTarget) -> None:
        self.target = target
        self.config: Dict[str, Any] = target.config or {}
        self.creds: Dict[str, Any] = decrypt_credentials(target.credentials) or {}
        self._lock = threading.Lock()
        self._active_executions: Dict[uuid.UUID, str] = {}
        self._cancelled_runs: Set[uuid.UUID] = set()

    def _request_json(
        self,
        method: str,
        url: str,
        token: str,
        payload: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        data = json.dumps(payload).encode("utf-8") if payload is not None else None
        headers = {
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
        }
        req = urllib.request.Request(url, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                raw = resp.read().decode("utf-8")
                return json.loads(raw) if raw else {}
        except urllib.error.HTTPError as err:
            detail = err.read().decode("utf-8", errors="replace")
            raise RuntimeError(f"GCP Cloud Run API {err.code}: {detail}") from err

    def cancel_run(self, run_id: uuid.UUID) -> bool:
        with self._lock:
            self._cancelled_runs.add(run_id)
            exec_name = self._active_executions.get(run_id)

        if not exec_name:
            return False

        try:
            token = mint_gcp_access_token(self.creds)
            self._request_json("POST", f"{CLOUD_RUN_API_BASE}/{exec_name}:cancel", token, {})
            return True
        except Exception as exc:
            logger.error("Failed to cancel Cloud Run execution %s for run %s: %s", exec_name, run_id, exc)
            return False

    def cleanup_run(self, run_id: uuid.UUID) -> None:
        with self._lock:
            self._active_executions.pop(run_id, None)
            self._cancelled_runs.discard(run_id)

    def execute_run(
        self,
        run: CrawlRun,
        deployment: Deployment,
        log_callback: Optional[Callable[[str, str], None]] = None,
        item_callback: Optional[Callable[[List[Dict[str, Any]]], None]] = None,
        request_callback: Optional[Callable[[List[Dict[str, Any]]], None]] = None,
    ) -> ExecutionResult:
        run_id = run.id
        project_id = self.config.get("projectId")
        region = self.config.get("region")
        job_name = self.config.get("jobName")
        container_name = self.config.get("containerName")
        ingest_base_url = self.config.get("ingestBaseUrl")

        if not project_id or not region or not job_name:
            return ExecutionResult(
                exit_code=-1,
                is_startup_failure=True,
                error="GCP Cloud Run target is missing required projectId, region, or jobName.",
            )

        try:
            token = mint_gcp_access_token(self.creds)
        except Exception as exc:
            return ExecutionResult(
                exit_code=-1,
                is_startup_failure=True,
                error=f"GCP authentication failed: {exc}",
            )

        command, env = build_remote_execution_spec(
            run=run,
            deployment=deployment,
            ingest_base_url=ingest_base_url,
        )

        container_override: Dict[str, Any] = {
            "args": command[1:],  # Cloud Run Jobs overrides args when entrypoint is python3 or full command
            "env": [{"name": k, "value": str(v)} for k, v in env.items()],
        }
        if container_name:
            container_override["name"] = container_name

        timeout_seconds = (
            run.timeout_seconds
            if run.timeout_seconds is not None
            else settings.default_run_timeout_seconds
        )
        run_payload: Dict[str, Any] = {
            "overrides": {
                "containerOverrides": [container_override],
                "taskCount": 1,
                **(
                    {"timeout": f"{int(timeout_seconds)}s"}
                    if timeout_seconds and timeout_seconds > 0
                    else {}
                ),
            }
        }

        job_url = f"{CLOUD_RUN_API_BASE}/projects/{project_id}/locations/{region}/jobs/{job_name}:run"

        try:
            if log_callback:
                log_callback(
                    "stdout",
                    f"[gcp-cloud-run] Triggering Cloud Run Job '{job_name}' in {project_id}/{region}",
                )
            op = self._request_json("POST", job_url, token, run_payload)
            exec_name = (op.get("metadata") or {}).get("name") or op.get("name")
            if not exec_name:
                return ExecutionResult(
                    exit_code=-1,
                    is_startup_failure=True,
                    error=f"Cloud Run Job response missing execution name: {op}",
                )

            run.container_id = exec_name
            with self._lock:
                self._active_executions[run_id] = exec_name

            if log_callback:
                log_callback("stdout", f"[gcp-cloud-run] Started execution {exec_name}")
        except Exception as exc:
            logger.error("Cloud Run Job trigger failed for run %s: %s", run_id, exc)
            return ExecutionResult(
                exit_code=-1,
                is_startup_failure=True,
                error=f"Cloud Run Job trigger failed: {exc}",
            )

        # Poll execution until completionTime is set
        start_time = time.monotonic()
        poll_url = f"{CLOUD_RUN_API_BASE}/{exec_name}"

        while True:
            with self._lock:
                if run_id in self._cancelled_runs:
                    return ExecutionResult(exit_code=-1, is_cancelled=True, error="Cancelled by user")

            if timeout_seconds and timeout_seconds > 0 and (time.monotonic() - start_time) > timeout_seconds:
                self.cancel_run(run_id)
                return ExecutionResult(
                    exit_code=-1,
                    is_timeout=True,
                    error=f"Cloud Run execution timed out after {timeout_seconds}s",
                )

            try:
                status_obj = self._request_json("GET", poll_url, token)
                # Handle both Execution resource and Operation wrapper
                exec_res = status_obj.get("response") if "done" in status_obj and status_obj.get("response") else status_obj

                if exec_res.get("completionTime") or status_obj.get("done") is True:
                    succeeded = int(exec_res.get("succeededCount") or 0)
                    failed = int(exec_res.get("failedCount") or 0)
                    cancelled = int(exec_res.get("cancelledCount") or 0)

                    if cancelled > 0:
                        return ExecutionResult(exit_code=-1, is_cancelled=True, error="Cloud Run execution cancelled")
                    if succeeded > 0 and failed == 0:
                        if log_callback:
                            log_callback("stdout", "[gcp-cloud-run] Execution completed successfully")
                        return ExecutionResult(exit_code=0)

                    err_msg = (status_obj.get("error") or {}).get("message") or f"Cloud Run execution failed (failedCount={failed})"
                    if log_callback:
                        log_callback("stderr", f"[gcp-cloud-run] {err_msg}")
                    return ExecutionResult(exit_code=1, error=err_msg)
            except Exception as poll_err:
                logger.warning("Cloud Run poll transient error for run %s: %s", run_id, poll_err)

            time.sleep(3.0)
