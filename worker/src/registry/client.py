from __future__ import annotations

from typing import Any, Dict, Optional, Tuple

from src.config import settings


class DockerRegistryClient:
    """Handles registry authentication and image reference parsing for OCI/Docker images."""

    def __init__(self, credentials: Optional[Dict[str, Dict[str, str]]] = None):
        self.credentials = credentials or settings.registry_credentials

    def parse_image_reference(self, image_ref: str) -> Tuple[str, str, Optional[str]]:
        """
        Parses image reference strings into (registry, repository, tag_or_digest).
        Examples:
          - "docker.io/myuser/products-crawler:8f32a1c" -> ("docker.io", "myuser/products-crawler", "8f32a1c")
          - "ghcr.io/org/crawler:latest" -> ("ghcr.io", "org/crawler", "latest")
          - "localhost:5000/my-crawler@sha256:abc" -> ("localhost:5000", "my-crawler", "sha256:abc")
          - "my-crawler:v1" -> ("docker.io", "library/my-crawler", "v1")
        """
        ref = image_ref.strip()
        tag_or_digest = None

        if "@" in ref:
            ref, tag_or_digest = ref.split("@", 1)
        elif ":" in ref.split("/")[-1]:
            # Has tag
            parts = ref.rsplit(":", 1)
            ref = parts[0]
            tag_or_digest = parts[1]

        # Check if first component contains a dot or port (indicating host)
        parts = ref.split("/", 1)
        if len(parts) > 1 and ("." in parts[0] or ":" in parts[0] or parts[0] == "localhost"):
            registry = parts[0]
            repository = parts[1]
        else:
            registry = "docker.io"
            repository = ref if "/" in ref else f"library/{ref}"

        return registry, repository, tag_or_digest

    def get_auth_config(self, registry_host: str) -> Optional[Dict[str, Any]]:
        """Retrieve auth_config for Docker SDK pull/push operations."""
        # Normalize docker hub aliases
        lookup_keys = [registry_host]
        if registry_host in {"docker.io", "index.docker.io", "registry-1.docker.io"}:
            lookup_keys.extend(["docker.io", "index.docker.io", "https://index.docker.io/v1/"])

        for key in lookup_keys:
            if key in self.credentials:
                cred = self.credentials[key]
                return {
                    "username": cred.get("username", ""),
                    "password": cred.get("password", ""),
                    "email": cred.get("email", ""),
                }
        return None
