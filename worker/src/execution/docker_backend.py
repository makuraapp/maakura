from __future__ import annotations

from collections import deque
import hashlib
import io
import json
import logging
import os
from pathlib import Path
import shutil
import tarfile
import threading
import time
from typing import Any, Callable, Dict, List, Optional, Set
import uuid

import docker
from docker.errors import NotFound

from src.config import settings
from src.database.models import CrawlRun, Deployment
from src.docker_runtime.container_manager import ContainerManager
from src.docker_runtime.image_manager import ImageManager
from src.execution.interface import ExecutionResult
from src.scrapy_integration.collector import ScrapyCollector
from src.scrapy_integration.settings import (
    build_environment_variables,
    build_scrapy_command,
)
from src.storage.local import LocalStorageProvider

logger = logging.getLogger(__name__)


class DockerExecutionBackend:
    """Docker-based crawler execution backend."""

    def __init__(
        self,
        docker_client: docker.DockerClient,
        storage_provider: Optional[LocalStorageProvider] = None,
        image_manager: Optional[ImageManager] = None,
        container_manager: Optional[ContainerManager] = None,
    ):
        self.client = docker_client
        self.storage = storage_provider or LocalStorageProvider()
        self.image_manager = image_manager or ImageManager(docker_client)
        self.container_manager = container_manager or ContainerManager(docker_client)
        self._cancelled_runs: Set[uuid.UUID] = set()
        self._lock = threading.Lock()

    def cancel_run(self, run_id: uuid.UUID) -> bool:
        """Mark run as cancelled and stop container if currently running."""
        with self._lock:
            self._cancelled_runs.add(run_id)

        container_name = self.container_manager.get_container_name(run_id)
        try:
            container = self.client.containers.get(container_name)
            logger.info(f"Stopping container {container_name} due to cancellation request")
            self.container_manager.stop_container(
                container, timeout=settings.default_stop_timeout_seconds
            )
            return True
        except NotFound:
            return False
        except Exception as e:
            logger.error(f"Error cancelling container for run {run_id}: {e}")
            return False

    def is_run_cancelled(self, run_id: uuid.UUID) -> bool:
        with self._lock:
            return run_id in self._cancelled_runs

    def execute_run(
        self,
        run: CrawlRun,
        deployment: Deployment,
        log_callback: Optional[Callable[[str, str], None]] = None,
        item_callback: Optional[Callable[[List[Dict[str, Any]]], None]] = None,
        request_callback: Optional[Callable[[List[Dict[str, Any]]], None]] = None,
    ) -> ExecutionResult:
        """
        Executes a single crawl run in a managed Docker container:
        1. Ensures image is available.
        2. Mounts local run storage to container.
        3. Executes Scrapy with injected settings.
        4. Streams logs in real-time.
        5. Handles timeouts and cancellations.
        6. Extracts items and stats upon completion.
        """
        run_id = run.id
        run_dir = self.storage.get_run_dir(run_id)

        # 1. Pull / ensure image
        try:
            self.image_manager.ensure_image(
                image_ref=deployment.image,
                image_digest=deployment.image_digest,
            )
        except Exception as e:
            logger.error(f"Failed to pull image {deployment.image} for run {run_id}: {e}")
            return ExecutionResult(exit_code=-1, error=f"Image pull failed: {e}")

        # 2. Build command and environment
        dep_meta: Dict[str, Any] = {}
        if hasattr(deployment, "metadata_") and isinstance(deployment.metadata_, dict):
            dep_meta = deployment.metadata_
        elif isinstance(getattr(deployment, "metadata", None), dict):
            dep_meta = deployment.metadata

        settings_module = dep_meta.get("settings_module") or dep_meta.get("settingsModule")
        project_name = dep_meta.get("project_name") or dep_meta.get("projectName")

        # Fallback: Infer settings_module from crawler.path if not explicitly provided
        if not settings_module and getattr(deployment, "crawler", None) and deployment.crawler.path:
            cpath = deployment.crawler.path.replace("\\", "/")
            parts = [p for p in cpath.split("/") if p and not p.endswith(".py")]
            if parts:
                pkg = parts[0]
                settings_module = f"{pkg}.settings"

        # Runtime modules (platform_telemetry.py and optional platform_proxy.py) are
        # injected directly into /tmp/platform_runtime via _inject_runtime_files below,
        # avoiding duplicate writes into the host run_dir on every crawl.
        telemetry_src = Path(__file__).resolve().parent.parent / "scrapy_integration" / "telemetry.py"
        proxy_src = Path(__file__).resolve().parent.parent / "scrapy_integration" / "proxy.py"
        proxy_enabled = bool(
            isinstance(run.proxy_config, dict) and run.proxy_config.get("enabled", False)
        )

        # Collect extra PYTHONPATH entries based on settings_module, project_name, crawler path
        # Include /tmp/platform_runtime so injected runtime modules work even in Docker-in-Docker
        # where host bind mounts cannot see files inside the worker container's named volume.
        extra_paths: List[str] = ["/tmp/platform_runtime", "/app/spiders", "/platform/output"]
        if settings_module:
            parts = settings_module.split(".")
            # e.g. "quotes_crawler.settings" -> add "/app/quotes_crawler", "/app/quotes_crawler/spiders"
            if len(parts) >= 2:
                pkg_dir = "/app/" + "/".join(parts[:-1])
                extra_paths.append(pkg_dir)
                extra_paths.append(f"{pkg_dir}/spiders")
            elif len(parts) == 1 and parts[0] != "settings":
                extra_paths.append(f"/app/{parts[0]}")
                extra_paths.append(f"/app/{parts[0]}/spiders")
        if project_name:
            extra_paths.append(f"/app/{project_name}")
            extra_paths.append(f"/app/{project_name}/spiders")
        if getattr(deployment, "crawler", None) and deployment.crawler.path:
            cpath = deployment.crawler.path.replace("\\", "/")
            c_dir = os.path.dirname(cpath)
            if c_dir:
                extra_paths.append(f"/app/{c_dir}")
                parent_c_dir = os.path.dirname(c_dir)
                if parent_c_dir:
                    extra_paths.append(f"/app/{parent_c_dir}")

        working_dir = dep_meta.get("working_dir") or "/app"

        # Extract telemetry configuration (mode, maxRequests, redactHeaders)
        tel_cfg: Dict[str, Any] = {}
        if isinstance(run.spider_args, dict) and "_platform_telemetry" in run.spider_args:
            tel_cfg = run.spider_args.get("_platform_telemetry") or {}
        elif getattr(deployment, "crawler", None) and hasattr(deployment.crawler, "telemetry_config"):
            tel_cfg = getattr(deployment.crawler, "telemetry_config") or {}
        else:
            try:
                from sqlalchemy import text
                from src.database.connection import get_session
                with get_session() as db_session:
                    row = db_session.execute(
                        text("SELECT telemetry_config FROM crawlers WHERE project_id = :p_id AND spider_name = :s_name LIMIT 1"),
                        {"p_id": run.project_id, "s_name": run.spider_name}
                    ).first()
                    if row and row[0]:
                        tel_cfg = row[0] if isinstance(row[0], dict) else json.loads(row[0])
            except Exception as e:
                logger.debug(f"Could not load spider telemetry config from DB: {e}")

        tel_mode = str(tel_cfg.get("mode") or "inherit")
        max_req = tel_cfg.get("maxRequests")
        max_req_str = str(max_req) if max_req is not None else ""
        redact_headers = "true" if tel_cfg.get("redactHeaders", True) else "false"

        extra_env = {
            "PLATFORM_TELEMETRY_MODE": tel_mode,
            "PLATFORM_TELEMETRY_MAX_REQUESTS": max_req_str,
            "PLATFORM_REDACT_HEADERS": redact_headers,
        }
        if proxy_enabled:
            extra_env["PLATFORM_PROXY_CONFIG_FILE"] = "/tmp/platform_runtime/platform_proxy_config.json"

        command = build_scrapy_command(
            spider_name=run.spider_name,
            output_items_path="/platform/output/items.jsonl",
            spider_args=run.spider_args,
            proxy_enabled=proxy_enabled,
        )
        environment = build_environment_variables(
            proxy_config=run.proxy_config,
            extra_env=extra_env,
            settings_module=settings_module,
            project_name=project_name,
            extra_pythonpaths=extra_paths,
        )

        # 3. Create container
        try:
            container = self.container_manager.create_container(
                image_ref=deployment.image,
                command=command,
                run_id=run_id,
                project_id=run.project_id,
                deployment_id=run.deployment_id,
                host_output_dir=run_dir,
                resource_limits=run.resource_limits,
                environment=environment,
                working_dir=working_dir,
            )
            run.container_id = container.id
        except Exception as e:
            logger.error(f"Failed to create container for run {run_id}: {e}")
            return ExecutionResult(exit_code=-1, error=f"Container creation failed: {e}")

        # 3b. Inject platform_telemetry (+ platform_proxy when enabled) directly into
        # the container's /tmp/platform_runtime via Docker API so it works in
        # Docker-in-Docker setups where host bind mounts cannot resolve worker volumes.
        self._inject_runtime_files(
            container=container,
            telemetry_src=telemetry_src,
            proxy_src=proxy_src if proxy_enabled else None,
            proxy_config=run.proxy_config if proxy_enabled else None,
        )

        # 4. Start container
        try:
            self.container_manager.start_container(container)
        except Exception as e:
            logger.error(f"Failed to start container for run {run_id}: {e}")
            self.cleanup_run(run_id)
            return ExecutionResult(exit_code=-1, error=f"Container start failed: {e}")

        # 5. Monitor and stream logs
        timeout_seconds = (
            run.timeout_seconds
            if run.timeout_seconds is not None
            else settings.default_run_timeout_seconds
        )
        # timeout_seconds <= 0 (or None) means no time limit - run indefinitely
        no_timeout = timeout_seconds is None or timeout_seconds <= 0
        start_time = time.monotonic()
        is_timeout = False
        is_cancelled = False
        all_logs: list[str] = []

        # Tailing output items for real-time item streaming
        items_file = self.storage.get_items_file(run_id)
        try:
            items_file.parent.mkdir(parents=True, exist_ok=True)
            items_file.touch(exist_ok=True)
        except Exception:
            pass
        items_file_offset = 0
        seen_item_hashes: set[bytes] = set()
        items_from_file_seen = False

        def _item_digest(norm: dict[str, Any]) -> bytes:
            raw = json.dumps(norm, sort_keys=True, default=str).encode("utf-8")
            return hashlib.blake2b(raw, digest_size=16).digest()

        def poll_new_items():
            nonlocal items_file_offset, items_from_file_seen
            if not item_callback or not items_file.exists():
                return
            try:
                new_items: list[dict[str, Any]] = []
                with open(items_file, "r", encoding="utf-8", errors="replace") as f:
                    f.seek(items_file_offset)
                    for line in f:
                        line = line.strip()
                        if not line:
                            continue
                        try:
                            data = json.loads(line)
                            if isinstance(data, dict):
                                norm = ScrapyCollector.normalize_item(data)
                                h = _item_digest(norm)
                                if h not in seen_item_hashes:
                                    seen_item_hashes.add(h)
                                    new_items.append(norm)
                        except Exception:
                            pass
                    items_file_offset = f.tell()
                if new_items:
                    items_from_file_seen = True
                    item_callback(new_items)
            except Exception as e:
                logger.debug(f"Live item poll error for run {run_id}: {e}")

        # Tailing requests for real-time request/response telemetry streaming
        requests_file = run_dir / "requests.jsonl"
        try:
            requests_file.parent.mkdir(parents=True, exist_ok=True)
            requests_file.touch(exist_ok=True)
        except Exception:
            pass
        requests_file_offset = 0

        def poll_new_requests():
            nonlocal requests_file_offset
            if not request_callback or not requests_file.exists():
                return
            try:
                new_requests: list[dict[str, Any]] = []
                with open(requests_file, "r", encoding="utf-8", errors="replace") as f:
                    f.seek(requests_file_offset)
                    for line in f:
                        line = line.strip()
                        if not line:
                            continue
                        try:
                            data = json.loads(line)
                            if isinstance(data, dict) and data.get("url"):
                                new_requests.append(data)
                        except Exception:
                            pass
                    requests_file_offset = f.tell()
                if new_requests:
                    request_callback(new_requests)
            except Exception as e:
                logger.debug(f"Live request poll error for run {run_id}: {e}")

        recent_log_window: deque[str] = deque(maxlen=250)

        def log_streamer():
            disk_log_buf: list[str] = []
            try:
                for stream_name, line in self.container_manager.stream_logs(container):
                    all_logs.append(line)
                    disk_log_buf.append(line)
                    if len(disk_log_buf) >= 32:
                        self.storage.write_log(run_id, "\n".join(disk_log_buf) + "\n", append=True)
                        disk_log_buf.clear()
                    if log_callback:
                        try:
                            log_callback(stream_name, line)
                        except Exception:
                            pass
                    # Fallback live item streaming from log stream only when items.jsonl
                    # has not yet produced items (avoids O(N*250) regex rescans per line)
                    if item_callback and not items_from_file_seen:
                        recent_log_window.append(line)
                        if "}" in line or "Scraped from" in line or "Scraped item" in line:
                            try:
                                extracted = ScrapyCollector.extract_items_from_logs(list(recent_log_window))
                                new_log_items: list[dict[str, Any]] = []
                                for it in extracted:
                                    h = _item_digest(it)
                                    if h not in seen_item_hashes:
                                        seen_item_hashes.add(h)
                                        new_log_items.append(it)
                                if new_log_items:
                                    item_callback(new_log_items)
                            except Exception:
                                pass
            except Exception as stream_err:
                logger.debug(f"Log stream ended for run {run_id}: {stream_err}")
            finally:
                if disk_log_buf:
                    try:
                        self.storage.write_log(run_id, "\n".join(disk_log_buf) + "\n", append=True)
                    except Exception:
                        pass

        stream_thread = threading.Thread(target=log_streamer, daemon=True)
        stream_thread.start()

        # Monitor loop (short initial poll for snappy exit detection, backing off to 0.25s)
        poll_sleep = 0.05
        while True:
            elapsed = time.monotonic() - start_time
            if self.is_run_cancelled(run_id):
                is_cancelled = True
                logger.info(f"Cancellation detected for run {run_id}")
                self.container_manager.stop_container(
                    container, timeout=settings.default_stop_timeout_seconds
                )
                break

            if not no_timeout and elapsed > timeout_seconds:
                is_timeout = True
                logger.warning(f"Timeout ({timeout_seconds}s) exceeded for run {run_id}")
                self.container_manager.stop_container(
                    container, timeout=settings.default_stop_timeout_seconds
                )
                break

            # Poll for newly written items & requests every monitor tick
            poll_new_items()
            poll_new_requests()

            # Check container status
            try:
                container.reload()
                if container.status in {"exited", "dead"}:
                    break
            except NotFound:
                # Container removed externally
                break
            except Exception:
                pass

            time.sleep(poll_sleep)
            poll_sleep = min(poll_sleep * 1.5, 0.25)

        # Wait for log streamer thread to finish flushing
        stream_thread.join(timeout=3.0)

        # Final check for any items and requests written right before container exit
        poll_new_items()
        poll_new_requests()

        # 6. Retrieve exit code and inspect execution state
        exit_code = -1
        error_msg = None
        is_lost = False
        is_oom = False

        try:
            container.reload()
            state = container.attrs.get("State", {})
            exit_code = state.get("ExitCode", -1)
            is_oom = state.get("OOMKilled", False)
            error_msg = state.get("Error", None) or None
        except NotFound:
            # Container was removed externally during execution
            if not all_logs and not self.storage.read_log(run_id):
                error_msg = "Execution container disappeared before the worker could collect its final result."
                is_lost = True
            else:
                error_msg = "Container was removed externally before normal exit code inspection."
        except Exception as e:
            logger.warning(f"Failed to inspect container state: {e}")
            error_msg = f"Failed to inspect container state: {e}"

        # 7. Map specific terminal error conditions
        if is_oom:
            exit_code = 137
            error_msg = "Spider container was terminated because it exceeded its memory limit."
        elif is_timeout:
            error_msg = f"Execution timed out after {timeout_seconds} seconds."
        elif is_cancelled:
            error_msg = "Execution was cancelled by user."
        elif exit_code != 0 and not error_msg:
            if exit_code == 137:
                error_msg = "Spider container exited with code 137 (likely terminated via SIGKILL or memory limit)."
            else:
                error_msg = f"Spider process exited with non-zero exit code {exit_code}."

        # 7b. Detect startup failures (ImportError, dependency issues, etc.)
        is_startup_failure = False
        if exit_code != 0 and not is_oom and not is_timeout and not is_cancelled:
            full_log_text = "".join(all_logs) if all_logs else ""
            if not full_log_text:
                full_log_text = self.storage.read_log(run_id) or ""
            startup_failure_patterns = [
                "ImportError",
                "ModuleNotFoundError",
                "cannot import name",
                "No module named",
                "SyntaxError",
                "twisted.internet._sslverify",
                "_setAcceptableProtocols",
            ]
            if any(pattern in full_log_text for pattern in startup_failure_patterns):
                is_startup_failure = True
                error_msg = (
                    f"Spider could not start because the runtime/dependencies are invalid.\n"
                    f"{error_msg or ''}"
                ).strip()

        # 8. Collect items and stats
        # First, ensure the container's output files are present locally. When the
        # worker itself runs inside a container (Docker-in-Docker), the bind-mount
        # source path (/app/data/runs/<id>) is resolved by the daemon against the
        # Docker *host*, not the worker container, so the crawler's items.jsonl may
        # never land in the worker's local run dir. Pull it directly from the
        # container filesystem via the Docker API instead.
        if container:
            self._collect_container_output(container, run_dir)

        items_file = self.storage.get_items_file(run_id)
        items = ScrapyCollector.read_items_from_jsonl(items_file)

        # Extract stats from output file or logs
        stats = ScrapyCollector.read_stats_from_file(self.storage.get_stats_file(run_id))
        if not stats:
            full_log_text = "".join(all_logs) if all_logs else self.storage.read_log(run_id)
            stats = ScrapyCollector.extract_stats_from_logs(full_log_text)

        return ExecutionResult(
            exit_code=exit_code,
            error=error_msg,
            is_timeout=is_timeout,
            is_cancelled=is_cancelled,
            is_lost=is_lost,
            is_startup_failure=is_startup_failure,
            items_count=len(items),
            stats=stats,
        )

    def _inject_runtime_files(
        self,
        container: docker.models.containers.Container,
        telemetry_src: Path,
        proxy_src: Optional[Path] = None,
        proxy_config: Optional[Dict[str, Any]] = None,
    ) -> None:
        """
        Copies platform runtime modules (platform_telemetry.py, and optionally
        platform_proxy.py + platform_proxy_config.json) directly into the
        container's /tmp/platform_runtime via container.put_archive.

        This avoids bind-mount path mismatches in Docker-in-Docker setups where
        the worker container's /app/data/runs/<id> lives on a named volume that
        the host Docker daemon cannot bind-mount into sibling spider containers.
        """
        try:
            buf = io.BytesIO()
            with tarfile.open(fileobj=buf, mode="w") as tar:
                dir_info = tarfile.TarInfo(name="platform_runtime")
                dir_info.type = tarfile.DIRTYPE
                dir_info.mode = 0o755
                tar.addfile(dir_info)

                def _add_bytes(rel_name: str, payload: bytes) -> None:
                    info = tarfile.TarInfo(name=f"platform_runtime/{rel_name}")
                    info.size = len(payload)
                    info.mode = 0o644
                    tar.addfile(info, io.BytesIO(payload))

                if telemetry_src.is_file():
                    _add_bytes("platform_telemetry.py", telemetry_src.read_bytes())

                if proxy_src and proxy_src.is_file():
                    _add_bytes("platform_proxy.py", proxy_src.read_bytes())
                if proxy_config is not None:
                    _add_bytes(
                        "platform_proxy_config.json",
                        json.dumps(proxy_config).encode("utf-8"),
                    )

            buf.seek(0)
            container.put_archive("/tmp", buf.getvalue())
        except Exception as e:
            logger.warning(f"Could not inject runtime files into container {container.name}: {e}")

    def _collect_container_output(
        self, container: docker.models.containers.Container, run_dir: Path
    ) -> None:
        """
        Copies the crawler's output files (items.jsonl, stats.json) out of the
        container's filesystem into the worker's local run directory using the
        Docker API (container.get_archive).

        This is robust against bind-mount path mismatches that occur in
        Docker-in-Docker setups where the worker container's local data path is
        not resolvable on the Docker host (e.g. a named volume mounted inside the
        worker is invisible to the daemon). Instead of relying on the volume
        mount landing in the worker's run dir, we read the files straight from
        the container's merged filesystem.
        """
        try:
            # get_archive returns (tar_stream, stat); read the /platform/output dir
            archive_stream, _ = container.get_archive("/platform/output")
            tar_bytes = b"".join(chunk for chunk in archive_stream)
            with tarfile.open(fileobj=io.BytesIO(tar_bytes), mode="r:*") as tar:
                for member in tar.getmembers():
                    if not member.isfile():
                        continue
                    name = os.path.basename(member.name)
                    if name not in ("items.jsonl", "stats.json", "requests.jsonl"):
                        continue
                    source = tar.extractfile(member)
                    if source is None:
                        continue
                    data = source.read()
                    target = run_dir / name
                    if data:
                        target.write_bytes(data)
                        logger.info(
                            f"Collected {name} from container ({len(data)} bytes) into {target}"
                        )
        except Exception as e:
            # Fall back to whatever the bind mount / log parsing provides
            logger.warning(f"Could not collect container output for run {container.name}: {e}")

    def cleanup_run(self, run_id: uuid.UUID) -> None:
        """Safely and idempotently remove the managed container."""
        container_name = self.container_manager.get_container_name(run_id)
        try:
            container = self.client.containers.get(container_name)
            self.container_manager.remove_container(container)
        except NotFound:
            pass
        except Exception as e:
            logger.error(f"Failed to cleanup container {container_name}: {e}")
        finally:
            with self._lock:
                self._cancelled_runs.discard(run_id)
