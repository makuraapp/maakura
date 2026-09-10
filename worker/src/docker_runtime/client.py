from __future__ import annotations

import logging
from typing import Optional
import docker
from docker.errors import DockerException

from src.config import settings

logger = logging.getLogger(__name__)


class DockerClientProvider:
    """Manages connection to Docker Engine API."""

    def __init__(self, docker_host: Optional[str] = None):
        self.docker_host = docker_host or settings.docker_host
        self._client: Optional[docker.DockerClient] = None

    def get_client(self) -> docker.DockerClient:
        if self._client is None:
            try:
                if self.docker_host:
                    self._client = docker.DockerClient(base_url=self.docker_host)
                else:
                    self._client = docker.from_env()
                # Test connectivity
                self._client.ping()
            except DockerException as e:
                logger.error(f"Failed to connect to Docker Engine: {e}")
                raise
        return self._client

    def close(self) -> None:
        if self._client is not None:
            try:
                self._client.close()
            except Exception:
                pass
            self._client = None
