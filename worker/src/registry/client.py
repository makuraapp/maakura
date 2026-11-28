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

    def refresh_from_database(self) -> None:
        """Loads configured registry and credentials from system_settings table if available."""
        try:
            from sqlalchemy import text
            from src.database.connection import get_session_factory
            session_factory = get_session_factory()
            with session_factory() as s:
                rows = s.execute(text("SELECT key, value FROM system_settings WHERE key IN ('CONTAINER_REGISTRY', 'CONTAINER_REGISTRY_USERNAME', 'CONTAINER_REGISTRY_PASSWORD')")).fetchall()
                data = {r[0]: r[1] for r in rows if r[1]}
                reg = (data.get("CONTAINER_REGISTRY") or "").strip()
                user = (data.get("CONTAINER_REGISTRY_USERNAME") or "").strip()
                pwd = (data.get("CONTAINER_REGISTRY_PASSWORD") or "").strip()
                if user and pwd:
                    target_reg = reg or "docker.io"
                    self.credentials[target_reg] = {"username": user, "password": pwd}
                    if target_reg in {"docker.io", "index.docker.io", "registry-1.docker.io"}:
                        self.credentials["docker.io"] = {"username": user, "password": pwd}
                        self.credentials["index.docker.io"] = {"username": user, "password": pwd}
                        self.credentials["https://index.docker.io/v1/"] = {"username": user, "password": pwd}
        except Exception:
            pass

    def get_configured_registry(self) -> Optional[str]:
        """Returns the remote registry host configured in system_settings if any."""
        try:
            from sqlalchemy import text
            from src.database.connection import get_session_factory
            session_factory = get_session_factory()
            with session_factory() as s:
                row = s.execute(text("SELECT value FROM system_settings WHERE key = 'CONTAINER_REGISTRY'")).fetchone()
                if row and row[0] and row[0].strip():
                    return row[0].strip()
        except Exception:
            pass
        return None
