"""
AWS ECS Fargate Execution Backend.

Runs isolated Scrapy spider containers on AWS ECS Fargate / Fargate Spot using
boto3, streams CloudWatch Logs (when configured), and handles timeouts and
cancellation via ecs.stop_task.
"""
from __future__ import annotations

import logging
import threading
import time
from typing import Any, Callable, Dict, List, Optional, Set
import uuid

import boto3

from src.config import settings
from src.crypto_utils import decrypt_credentials
from src.database.models import ComputeTarget, CrawlRun, Deployment
from src.execution.interface import ExecutionResult
from src.execution.remote_bootstrap import build_remote_execution_spec

logger = logging.getLogger(__name__)


class AwsEcsExecutionBackend:
    """Executes crawl runs as AWS ECS Fargate tasks."""

    def __init__(self, target: ComputeTarget) -> None:
        self.target = target
        self.config: Dict[str, Any] = target.config or {}
        self.creds: Dict[str, Any] = decrypt_credentials(target.credentials) or {}
        self._lock = threading.Lock()
        self._active_tasks: Dict[uuid.UUID, str] = {}
        self._cancelled_runs: Set[uuid.UUID] = set()

    def _boto_kwargs(self) -> Dict[str, Any]:
        kwargs: Dict[str, Any] = {"region_name": self.config.get("region", "us-east-1")}
        if self.creds.get("accessKeyId") and self.creds.get("secretAccessKey"):
            kwargs["aws_access_key_id"] = self.creds["accessKeyId"]
            kwargs["aws_secret_access_key"] = self.creds["secretAccessKey"]
            if self.creds.get("sessionToken"):
                kwargs["aws_session_token"] = self.creds["sessionToken"]
        return kwargs

    def _ecs_client(self):
        return boto3.client("ecs", **self._boto_kwargs())

    def _logs_client(self):
        return boto3.client("logs", **self._boto_kwargs())

    def cancel_run(self, run_id: uuid.UUID) -> bool:
        with self._lock:
            self._cancelled_runs.add(run_id)
            task_arn = self._active_tasks.get(run_id)

        if not task_arn:
            return False

        try:
            self._ecs_client().stop_task(
                cluster=self.config["cluster"],
                task=task_arn,
                reason="Cancelled by Maakura platform",
            )
            return True
        except Exception as exc:
            logger.error("Failed to stop ECS task %s for run %s: %s", task_arn, run_id, exc)
            return False

    def cleanup_run(self, run_id: uuid.UUID) -> None:
        with self._lock:
            self._active_tasks.pop(run_id, None)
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
        cluster = self.config.get("cluster")
        task_definition = self.config.get("taskDefinition")
        container_name = self.config.get("containerName", "crawler")
        subnets = self.config.get("subnets") or []
        security_groups = self.config.get("securityGroups") or []
        assign_public_ip = "ENABLED" if self.config.get("assignPublicIp", True) else "DISABLED"
        launch_type = self.config.get("launchType", "FARGATE")
        ingest_base_url = self.config.get("ingestBaseUrl")

        if not cluster or not task_definition or not subnets:
            return ExecutionResult(
                exit_code=-1,
                is_startup_failure=True,
                error="AWS ECS target is missing required cluster, taskDefinition, or subnets.",
            )

        command, env = build_remote_execution_spec(
            run=run,
            deployment=deployment,
            ingest_base_url=ingest_base_url,
        )

        ecs = self._ecs_client()

        container_override: Dict[str, Any] = {
            "name": container_name,
            "command": command,
            "environment": [{"name": k, "value": str(v)} for k, v in env.items()],
        }

        awsvpc: Dict[str, Any] = {
            "subnets": list(subnets),
            "assignPublicIp": assign_public_ip,
        }
        if security_groups:
            awsvpc["securityGroups"] = list(security_groups)

        run_task_kwargs: Dict[str, Any] = {
            "cluster": cluster,
            "taskDefinition": task_definition,
            "count": 1,
            "networkConfiguration": {"awsvpcConfiguration": awsvpc},
            "overrides": {"containerOverrides": [container_override]},
        }
        if launch_type == "FARGATE_SPOT":
            run_task_kwargs["capacityProviderStrategy"] = [
                {"capacityProvider": "FARGATE_SPOT", "weight": 1}
            ]
        else:
            run_task_kwargs["launchType"] = "FARGATE"

        try:
            if log_callback:
                log_callback(
                    "stdout",
                    f"[aws-ecs] Launching Fargate task in cluster '{cluster}' (region={self.config.get('region')})",
                )
            resp = ecs.run_task(**run_task_kwargs)
            failures = resp.get("failures") or []
            tasks = resp.get("tasks") or []
            if failures or not tasks:
                reason = failures[0].get("reason", "Unknown ECS failure") if failures else "No tasks returned"
                return ExecutionResult(
                    exit_code=-1,
                    is_startup_failure=True,
                    error=f"ECS run_task failed: {reason}",
                )

            task_arn = tasks[0]["taskArn"]
            run.container_id = task_arn
            with self._lock:
                self._active_tasks[run_id] = task_arn

            if log_callback:
                log_callback("stdout", f"[aws-ecs] Started task {task_arn}")
        except Exception as exc:
            logger.error("ECS run_task failed for run %s: %s", run_id, exc)
            return ExecutionResult(
                exit_code=-1,
                is_startup_failure=True,
                error=f"ECS run_task error: {exc}",
            )

        # Poll task status until STOPPED (or timeout/cancelled)
        timeout_seconds = (
            run.timeout_seconds
            if run.timeout_seconds is not None
            else settings.default_run_timeout_seconds
        )
        start_time = time.monotonic()
        exit_code = -1
        stopped_reason = None
        is_timeout = False

        while True:
            with self._lock:
                if run_id in self._cancelled_runs:
                    return ExecutionResult(exit_code=-1, is_cancelled=True, error="Cancelled by user")

            if timeout_seconds and timeout_seconds > 0 and (time.monotonic() - start_time) > timeout_seconds:
                is_timeout = True
                self.cancel_run(run_id)
                return ExecutionResult(
                    exit_code=-1,
                    is_timeout=True,
                    error=f"ECS task timed out after {timeout_seconds}s",
                )

            try:
                desc = ecs.describe_tasks(cluster=cluster, tasks=[task_arn])
                tasks = desc.get("tasks") or []
                if not tasks:
                    return ExecutionResult(
                        exit_code=-1,
                        is_lost=True,
                        error=f"ECS task {task_arn} disappeared from cluster",
                    )

                task = tasks[0]
                last_status = task.get("lastStatus")
                if last_status == "STOPPED":
                    stopped_reason = task.get("stoppedReason")
                    for c in task.get("containers") or []:
                        if c.get("name") == container_name and "exitCode" in c:
                            exit_code = int(c["exitCode"])
                            break
                    if exit_code == -1 and task.get("containers"):
                        first_code = task["containers"][0].get("exitCode")
                        if first_code is not None:
                            exit_code = int(first_code)
                    break
            except Exception as poll_err:
                logger.warning("ECS describe_tasks transient error for run %s: %s", run_id, poll_err)

            time.sleep(3.0)

        if log_callback:
            log_callback(
                "stdout",
                f"[aws-ecs] Task stopped (exit_code={exit_code}, reason={stopped_reason or 'completed'})",
            )

        return ExecutionResult(
            exit_code=exit_code,
            is_timeout=is_timeout,
            error=None if exit_code == 0 else (stopped_reason or f"ECS container exited with code {exit_code}"),
        )
