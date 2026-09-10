from typing import Any, Dict, Optional, Protocol, Tuple


class RegistryClient(Protocol):
    """Protocol for registry authentication and image reference resolution."""

    def parse_image_reference(self, image_ref: str) -> Tuple[str, str, Optional[str]]:
        """Parse image reference into (registry_host, repository, tag_or_digest)."""
        ...

    def get_auth_config(self, registry_host: str) -> Optional[Dict[str, Any]]:
        """Retrieve Docker SDK auth_config dictionary for the given registry."""
        ...
