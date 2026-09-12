from __future__ import annotations

import logging
from typing import Optional
import docker
from docker.errors import ImageNotFound, APIError

from src.registry.client import DockerRegistryClient

logger = logging.getLogger(__name__)


class ImageManager:
    """Manages pulling and caching of crawler container images."""

    def __init__(
        self,
        docker_client: docker.DockerClient,
        registry_client: Optional[DockerRegistryClient] = None,
    ):
        self.client = docker_client
        self.registry = registry_client or DockerRegistryClient()

    def image_exists_locally(self, image_ref: str, image_digest: Optional[str] = None) -> bool:
        """Check whether the image is already present in local Docker daemon."""
        try:
            img = self.client.images.get(image_ref)
            if image_digest:
                clean_expected = image_digest.split("@")[-1].replace("sha256:", "").strip()
                # Check RepoDigests (populated when the image was pushed to a registry)
                digests = img.attrs.get("RepoDigests", [])
                if any(clean_expected in d for d in digests):
                    return True
                # Check image ID (available for locally-built images)
                img_id = getattr(img, "id", "") or ""
                clean_id = img_id.replace("sha256:", "").strip()
                if clean_expected and (clean_expected in clean_id or clean_id in clean_expected):
                    return True
                # Check Descriptor if OCI image
                desc = img.attrs.get("Descriptor", {})
                if isinstance(desc, dict) and desc.get("digest"):
                    clean_desc = str(desc["digest"]).replace("sha256:", "").strip()
                    if clean_expected in clean_desc or clean_desc in clean_expected:
                        return True
                return False
            return True
        except ImageNotFound:
            return False
        except APIError as e:
            logger.warning(f"Error checking local image {image_ref}: {e}")
            return False

    def pull_image(
        self, image_ref: str, image_digest: Optional[str] = None
    ) -> docker.models.images.Image:
        """Pulls image from registry using appropriate authentication."""
        reg_host, repo, tag = self.registry.parse_image_reference(image_ref)
        auth_config = self.registry.get_auth_config(reg_host)

        pull_target = f"{reg_host}/{repo}" if reg_host != "docker.io" else repo
        pull_tag = tag or "latest"

        logger.info(
            f"Pulling image {pull_target}:{pull_tag} (registry={reg_host}, auth={'yes' if auth_config else 'no'})"
        )
        try:
            image = self.client.images.pull(
                pull_target, tag=pull_tag, auth_config=auth_config
            )
            return image
        except APIError as e:
            logger.error(f"Failed to pull image {image_ref}: {e}")
            raise

    def ensure_image(
        self, image_ref: str, image_digest: Optional[str] = None
    ) -> docker.models.images.Image:
        """Ensures the image is available locally, pulling only if necessary.

        For locally-built images (never pushed to a registry), the image exists
        in the local Docker daemon with its tag and image ID. If pulling fails
        (e.g. 404 from remote registry), it falls back to the existing local image.
        """
        if self.image_exists_locally(image_ref, image_digest):
            logger.info(f"Image {image_ref} found in local cache")
            return self.client.images.get(image_ref)

        logger.info(f"Image {image_ref} not found locally with matching digest, attempting pull")
        try:
            return self.pull_image(image_ref, image_digest)
        except Exception as pull_err:
            # Fallback: if pull failed (e.g. 404 Not Found from registry), check if
            # the image tag is present locally in Docker daemon.
            try:
                local_img = self.client.images.get(image_ref)
                logger.warning(
                    f"Pull failed for {image_ref} ({pull_err}), but found local image tag in Docker daemon. "
                    "Using local image."
                )
                return local_img
            except Exception:
                raise pull_err
