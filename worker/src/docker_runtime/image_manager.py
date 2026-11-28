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
        """Check whether the image is already present in local Docker daemon.

        Utilizes Docker SDK `client.images.get()`, `client.images.list()`, and `Image.tag()`.
        If the image is found by digest, ID, or commit tag under a sibling spider tag,
        it automatically tags it with `image_ref` so subsequent container operations succeed.
        """
        reg_host, repo, tag = self.registry.parse_image_reference(image_ref)
        repo_name = f"{reg_host}/{repo}" if reg_host != "docker.io" else repo

        # 1. Direct tag lookup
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
            pass
        except APIError as e:
            logger.warning(f"Error checking local image {image_ref}: {e}")
            return False

        # 2. If tag lookup failed but image_digest was provided, try getting by digest/ID directly
        if image_digest:
            clean_digest = image_digest.split("@")[-1].strip()
            candidates = [
                image_digest,
                clean_digest,
                f"sha256:{clean_digest.replace('sha256:', '')}",
            ]
            for candidate in candidates:
                try:
                    img = self.client.images.get(candidate)
                    # Found by digest/ID: tag as image_ref so client.images.get(image_ref) works
                    img.tag(repo_name, tag=tag or "latest")
                    logger.info(f"Tagged local image {candidate} as {image_ref}")
                    return True
                except (ImageNotFound, APIError):
                    continue

        # 3. Fallback: Search local images for matching repository and commit SHA
        try:
            clean_expected = (
                image_digest.split("@")[-1].replace("sha256:", "").strip()
                if image_digest
                else None
            )
            commit_suffix = tag.split("-")[-1] if (tag and "-" in tag) else tag

            images_pool = self.client.images.list(name=repo_name) or self.client.images.list()
            for img in images_pool:
                img_id = (getattr(img, "id", "") or "").replace("sha256:", "").strip()
                digests = img.attrs.get("RepoDigests", []) or []
                tags = img.tags or []

                matched = False
                if clean_expected and (
                    clean_expected in img_id
                    or img_id in clean_expected
                    or any(clean_expected in d for d in digests)
                ):
                    matched = True
                elif commit_suffix and any(
                    t.endswith(f"-{commit_suffix}") or f":{commit_suffix}" in t for t in tags
                ):
                    matched = True

                if matched:
                    img.tag(repo_name, tag=tag or "latest")
                    logger.info(f"Matched local image {img.id} by commit/digest; tagged as {image_ref}")
                    return True
        except Exception as search_err:
            logger.debug(f"Local image list search failed for {image_ref}: {search_err}")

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
        # Refresh registry credentials from DB settings if available
        try:
            self.registry.refresh_from_database()
        except Exception:
            pass

        # 1. Exact local match by tag and digest/commit
        if self.image_exists_locally(image_ref, image_digest):
            logger.info(f"Image {image_ref} found in local cache")
            return self.client.images.get(image_ref)

        # 2. Check if the image exists locally by tag alone, and whether a remote registry is even configured
        try:
            local_img = self.client.images.get(image_ref)
            reg_host, _, _ = self.registry.parse_image_reference(image_ref)
            configured_reg = self.registry.get_configured_registry()
            # If no remote registry was configured in settings or no credentials exist,
            # use the existing local image directly without failing on an external pull
            if not configured_reg or not self.registry.get_auth_config(reg_host):
                logger.info(f"Local image with tag {image_ref} exists and no remote registry configured. Using local image.")
                return local_img
        except Exception:
            pass

        # 3. Pull image from configured remote registry
        logger.info(f"Image {image_ref} not found locally with matching digest, attempting pull")
        try:
            return self.pull_image(image_ref, image_digest)
        except Exception as pull_err:
            # Fallback 1: if pull failed (e.g. 404 Not Found from registry), check if
            # the image is present locally with matching digest in Docker daemon.
            if self.image_exists_locally(image_ref, image_digest):
                logger.warning(
                    f"Pull failed for {image_ref} ({pull_err}), but found local image in Docker daemon. "
                    "Using local image."
                )
                return self.client.images.get(image_ref)

            # Fallback 2: if pull failed (e.g. 404 because image was built locally and not pushed to Docker Hub),
            # check if the image is present locally by tag alone.
            try:
                local_img = self.client.images.get(image_ref)
                logger.warning(
                    f"Pull failed for {image_ref} ({pull_err}), but local image with tag {image_ref} exists in Docker daemon. "
                    "Using local image."
                )
                return local_img
            except Exception:
                pass

            # Fallback 3: check if any local image matches by repo or commit SHA without strict digest
            if self.image_exists_locally(image_ref, None):
                logger.warning(
                    f"Pull failed for {image_ref} ({pull_err}), but found local image matching commit or repository. "
                    "Using local image."
                )
                return self.client.images.get(image_ref)

            raise pull_err

    def remove_image(self, image_ref: str, force: bool = False) -> bool:
        """Removes or untags an image from local Docker daemon.

        Returns True if removed or already absent, False on error.
        """
        try:
            self.client.images.remove(image_ref, force=force)
            logger.info(f"Removed Docker image {image_ref}")
            return True
        except ImageNotFound:
            return True
        except Exception as e:
            logger.warning(f"Failed to remove Docker image {image_ref}: {e}")
            return False

    def prune_dangling_images(self) -> dict:
        """Prune untagged (dangling) intermediate images from Docker daemon."""
        try:
            result = self.client.images.prune(filters={"dangling": True})
            reclaimed = result.get("SpaceReclaimed", 0) if isinstance(result, dict) else 0
            logger.info(f"Pruned dangling Docker images (space reclaimed: {reclaimed} bytes)")
            return result or {}
        except Exception as e:
            logger.warning(f"Failed to prune dangling Docker images: {e}")
            return {}
