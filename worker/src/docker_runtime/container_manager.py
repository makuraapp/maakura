from __future__ import annotations

import logging
from pathlib import Path
from typing import Any, Dict, Generator, List, Optional, Tuple
import uuid
import docker
from docker.errors import NotFound, APIError
from docker.models.containers import Container

from src.config import settings

logger = logging.getLogger(__name__)

PLATFORM_MANAGED_LABEL = "platform.managed"
RUN_ID_LABEL = "platform.run_id"
PROJECT_ID_LABEL = "platform.project_id"
DEPLOYMENT_ID_LABEL = "platform.deployment_id"


def parse_memory_string(mem_val: Any) -> Optional[int]:
    """Parse memory string (e.g. '2g', '512m', '1024k') into bytes integer."""
    if mem_val is None:
        return None
    if isinstance(mem_val, int):
        return mem_val
    if not isinstance(mem_val, str):
        return None

    val = mem_val.strip().lower()
    multipliers = {
        "k": 1024,
        "kb": 1024,
        "m": 1024 * 1024,
        "mb": 1024 * 1024,
        "g": 1024 * 1024 * 1024,
        "gb": 1024 * 1024 * 1024,
    }
    for unit, factor in multipliers.items():
        if val.endswith(unit):
            try:
                num = float(val[: -len(unit)].strip())
                return int(num * factor)
            except ValueError:
                return None
    try:
        return int(val)
    except ValueError:
        return None


class ContainerManager:
    """Manages creation, execution, log streaming, and lifecycle of crawler containers."""

    def __init__(self, docker_client: docker.DockerClient):
        self.client = docker_client

    @staticmethod
    def get_container_name(run_id: uuid.UUID) -> str:
        return f"crawler-run-{run_id}"

    def build_labels(
        self,
        run_id: uuid.UUID,
        project_id: uuid.UUID,
        deployment_id: uuid.UUID,
    ) -> Dict[str, str]:
        return {
            PLATFORM_MANAGED_LABEL: "true",
            RUN_ID_LABEL: str(run_id),
            PROJECT_ID_LABEL: str(project_id),
            DEPLOYMENT_ID_LABEL: str(deployment_id),
        }

    def create_container(
        self,
        image_ref: str,
        command: List[str],
        run_id: uuid.UUID,
        project_id: uuid.UUID,
        deployment_id: uuid.UUID,
        host_output_dir: Path,
        resource_limits: Optional[Dict[str, Any]] = None,
        environment: Optional[Dict[str, str]] = None,
        working_dir: Optional[str] = "/app",
    ) -> Container:
        """Create an isolated crawler container with resource limits and labels."""
        limits = resource_limits or {}
        container_name = self.get_container_name(run_id)
        labels = self.build_labels(run_id, project_id, deployment_id)

        # Build HostConfig limits
        mem_limit_bytes = parse_memory_string(
            limits.get("memory", settings.default_memory_limit)
        )
        cpu_count = limits.get("cpu", settings.default_cpu_limit)
        nano_cpus = int(float(cpu_count) * 1e9) if cpu_count else None
        pids_limit = limits.get("pids", settings.default_pids_limit)

        # Host directory mount into container at /platform/output
        # Ensure host_output_dir exists
        host_output_dir = host_output_dir.resolve()
        host_output_dir.mkdir(parents=True, exist_ok=True)

        volumes = {
            str(host_output_dir): {
                "bind": "/platform/output",
                "mode": "rw",
            }
        }

        # Build environment
        env_vars = environment or {}

        # Remove existing container with the same name if any (e.g. from previous aborted run)
        try:
            old_container = self.client.containers.get(container_name)
            if old_container.labels.get(PLATFORM_MANAGED_LABEL) == "true":
                logger.warning(f"Removing old stale container with name {container_name}")
                old_container.remove(force=True)
        except NotFound:
            pass

        logger.info(
            f"Creating container {container_name} for image {image_ref} (cpu={cpu_count}, mem={mem_limit_bytes}, pids={pids_limit}, working_dir={working_dir})"
        )

        create_kwargs: Dict[str, Any] = {
            "image": image_ref,
            "command": command,
            "name": container_name,
            "labels": labels,
            "volumes": volumes,
            "environment": env_vars,
            "network_mode": "bridge",
            "security_opt": ["no-new-privileges:true"],
            "mem_limit": mem_limit_bytes,
            "nano_cpus": nano_cpus,
            "pids_limit": pids_limit,
            "log_config": {
                "type": "json-file",
                "config": {
                    "max-size": "5m",
                    "max-file": "1",
                },
            },
        }
        if working_dir:
            create_kwargs["working_dir"] = working_dir

        container = self.client.containers.create(**create_kwargs)
        return container

    def start_container(self, container: Container) -> None:
        """Starts the created container."""
        container.start()
        logger.info(f"Container {container.name} ({container.id[:12]}) started")

    def stream_logs(
        self, container: Container
    ) -> Generator[Tuple[str, str], None, None]:
        """
        Streams stdout and stderr logs from the running container in real-time.
        Yields (stream_type, message_line).
        """
        try:
            # stream=True, follow=True returns a generator yielding bytes
            # with multiplexing (or raw stream)
            log_stream = container.logs(
                stream=True,
                follow=True,
                stdout=True,
                stderr=True,
            )
            buffer = ""
            for chunk in log_stream:
                if isinstance(chunk, bytes):
                    text = chunk.decode("utf-8", errors="replace")
                else:
                    text = str(chunk)
                buffer += text
                while "\n" in buffer:
                    line, buffer = buffer.split("\n", 1)
                    line = line.rstrip("\r")
                    if line:
                        yield ("stdout", line)
            if buffer.strip():
                yield ("stdout", buffer.rstrip("\r\n"))
        except Exception as e:
            logger.warning(f"Log streaming interrupted for container {container.id[:12]}: {e}")

    def wait_for_container(
        self, container: Container, timeout: Optional[int] = None
    ) -> Tuple[int, Optional[str]]:
        """
        Waits for container to exit and returns (exit_code, error_message).
        """
        try:
            result = container.wait(timeout=timeout)
            exit_code = result.get("StatusCode", -1)
            error_msg = result.get("Error", None)
            return exit_code, str(error_msg) if error_msg else None
        except Exception as e:
            logger.error(f"Error waiting for container {container.id[:12]}: {e}")
            raise

    def stop_container(self, container: Container, timeout: int = 10) -> None:
        """Gracefully stops the container with fallback to SIGKILL."""
        try:
            logger.info(f"Stopping container {container.name} (timeout={timeout}s)")
            container.stop(timeout=timeout)
        except NotFound:
            pass
        except APIError as e:
            logger.warning(f"Error stopping container {container.name}: {e}. Attempting force kill.")
            try:
                container.kill()
            except Exception:
                pass

    def remove_container(self, container: Container) -> None:
        """Safely removes the container if it is managed by the platform."""
        try:
            # Check label for safety
            labels = container.labels or {}
            if labels.get(PLATFORM_MANAGED_LABEL) == "true":
                logger.info(f"Removing platform-managed container {container.name}")
                container.remove(force=True)
            else:
                logger.warning(
                    f"Refusing to remove unmanaged container {container.name} (labels={labels})"
                )
        except NotFound:
            pass
        except Exception as e:
            logger.error(f"Error removing container {container.name}: {e}")

    def list_managed_containers(self) -> List[Container]:
        """Returns all containers labeled as platform-managed."""
        return self.client.containers.list(
            all=True,
            filters={"label": f"{PLATFORM_MANAGED_LABEL}=true"},
        )
