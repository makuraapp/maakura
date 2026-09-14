from pathlib import Path
import uuid
import pytest
from unittest.mock import MagicMock
from src.docker_runtime.container_manager import (
    ContainerManager,
    parse_memory_string,
    PLATFORM_MANAGED_LABEL,
    RUN_ID_LABEL,
)
from src.docker_runtime.image_manager import ImageManager
from src.registry.client import DockerRegistryClient


def test_parse_memory_string():
    assert parse_memory_string("2g") == 2 * 1024 * 1024 * 1024
    assert parse_memory_string("512m") == 512 * 1024 * 1024
    assert parse_memory_string("1024k") == 1024 * 1024
    assert parse_memory_string(1048576) == 1048576
    assert parse_memory_string(None) is None
    assert parse_memory_string("invalid") is None


def test_registry_image_parsing():
    client = DockerRegistryClient()

    # Docker Hub standard
    reg, repo, tag = client.parse_image_reference("docker.io/myuser/crawler:8f32a1c")
    assert reg == "docker.io"
    assert repo == "myuser/crawler"
    assert tag == "8f32a1c"

    # GHCR
    reg, repo, tag = client.parse_image_reference("ghcr.io/org/crawler:v1.0")
    assert reg == "ghcr.io"
    assert repo == "org/crawler"
    assert tag == "v1.0"

    # Localhost registry with port
    reg, repo, tag = client.parse_image_reference("localhost:5000/my-crawler:abc")
    assert reg == "localhost:5000"
    assert repo == "my-crawler"
    assert tag == "abc"

    # Image digest
    reg, repo, tag = client.parse_image_reference("registry.example.com/crawler@sha256:123456")
    assert reg == "registry.example.com"
    assert repo == "crawler"
    assert tag == "sha256:123456"


def test_container_manager_create(mock_docker_client, tmp_path: Path):
    manager = ContainerManager(mock_docker_client)

    run_id = uuid.uuid4()
    project_id = uuid.uuid4()
    deployment_id = uuid.uuid4()

    output_dir = tmp_path / "output"

    container = manager.create_container(
        image_ref="test-crawler:v1",
        command=["scrapy", "crawl", "quotes"],
        run_id=run_id,
        project_id=project_id,
        deployment_id=deployment_id,
        host_output_dir=output_dir,
        resource_limits={"cpu": 1.5, "memory": "512m", "pids": 256},
    )

    assert container is not None
    mock_docker_client.containers.create.assert_called_once()
    call_kwargs = mock_docker_client.containers.create.call_args.kwargs

    assert call_kwargs["image"] == "test-crawler:v1"
    assert call_kwargs["name"] == f"crawler-run-{run_id}"
    assert call_kwargs["labels"][PLATFORM_MANAGED_LABEL] == "true"
    assert call_kwargs["labels"][RUN_ID_LABEL] == str(run_id)
    assert call_kwargs["mem_limit"] == 512 * 1024 * 1024
    assert call_kwargs["nano_cpus"] == 1_500_000_000
    assert call_kwargs["pids_limit"] == 256
    assert call_kwargs["network_mode"] == "bridge"


def test_image_manager_ensure_cached(mock_docker_client):
    image_manager = ImageManager(mock_docker_client)
    img = image_manager.ensure_image("test-crawler:latest")
    assert img.id == "sha256:mockimage123"
    # Should get from local images without pull
    mock_docker_client.images.get.assert_called()
    mock_docker_client.images.pull.assert_not_called()


def test_image_manager_local_only_digest_no_pull(mock_docker_client):
    """A locally-built image (never pushed) has empty RepoDigests but a real
    image ID. ensure_image should treat it as present and NOT attempt a
    registry pull (which would fail with 404/access denied)."""
    # Locally-built image: RepoDigests empty, only an image ID is available
    mock_img = MagicMock()
    mock_img.id = "sha256:localonlyabc1234567890"
    mock_img.attrs = {"RepoDigests": []}
    mock_docker_client.images.get.return_value = mock_img

    image_manager = ImageManager(mock_docker_client)

    # The digest stored by the deployment builder is the image ID (img.id)
    img = image_manager.ensure_image(
        "myorg/platform-crawler:quotes-abc1234",
        image_digest="sha256:localonlyabc1234567890",
    )
    assert img.id == "sha256:localonlyabc1234567890"
    mock_docker_client.images.get.assert_called_with("myorg/platform-crawler:quotes-abc1234")
    mock_docker_client.images.pull.assert_not_called()


def test_image_manager_missing_local_triggers_pull(mock_docker_client):
    """If the image is genuinely not present locally, a registry pull happens."""
    from docker.errors import ImageNotFound

    mock_docker_client.images.get.side_effect = ImageNotFound("not found")
    mock_img = MagicMock()
    mock_img.id = "sha256:pulled123"
    mock_docker_client.images.pull.return_value = mock_img

    image_manager = ImageManager(mock_docker_client)
    img = image_manager.ensure_image("ghcr.io/org/crawler:v1", image_digest=None)

    assert img.id == "sha256:pulled123"
    mock_docker_client.images.pull.assert_called_once()


def test_image_manager_matches_by_digest_and_tags(mock_docker_client):
    """When the tag is missing locally, ImageManager finds the image by digest and tags it."""
    from docker.errors import ImageNotFound

    mock_img = MagicMock()
    mock_img.id = "sha256:foundbydigest123"
    mock_img.attrs = {"RepoDigests": ["myorg/platform-crawler@sha256:foundbydigest123"]}

    def get_side_effect(name):
        if name == "myorg/platform-crawler:quotes-abc1234":
            raise ImageNotFound("tag not found")
        if "foundbydigest123" in name:
            return mock_img
        raise ImageNotFound("not found")

    mock_docker_client.images.get.side_effect = get_side_effect

    image_manager = ImageManager(mock_docker_client)
    assert image_manager.image_exists_locally(
        "myorg/platform-crawler:quotes-abc1234",
        image_digest="myorg/platform-crawler@sha256:foundbydigest123",
    ) is True

    # Verify that Docker SDK Image.tag() was called with repository and tag
    mock_img.tag.assert_called_with("myorg/platform-crawler", tag="quotes-abc1234")


def test_image_manager_matches_by_commit_tag_and_tags(mock_docker_client):
    """When the spider tag is missing, ImageManager matches a sibling spider image by commit suffix and tags it."""
    from docker.errors import ImageNotFound

    mock_docker_client.images.get.side_effect = ImageNotFound("tag not found")
    mock_img = MagicMock()
    mock_img.id = "sha256:sibling123"
    mock_img.tags = ["myorg/platform-crawler:authors-71ffbfb"]
    mock_img.attrs = {"RepoDigests": []}
    mock_docker_client.images.list.return_value = [mock_img]

    image_manager = ImageManager(mock_docker_client)
    assert image_manager.image_exists_locally(
        "myorg/platform-crawler:quotes-71ffbfb",
        image_digest=None,
    ) is True

    mock_img.tag.assert_called_with("myorg/platform-crawler", tag="quotes-71ffbfb")


def test_image_manager_remove_image(mock_docker_client):
    """Verifies that remove_image calls client.images.remove."""
    image_manager = ImageManager(mock_docker_client)
    res = image_manager.remove_image("myorg/platform-crawler:quotes-71ffbfb")
    assert res is True
    mock_docker_client.images.remove.assert_called_once_with("myorg/platform-crawler:quotes-71ffbfb", force=False)


def test_image_manager_prune_dangling_images(mock_docker_client):
    """Verifies that prune_dangling_images calls client.images.prune with dangling filter."""
    mock_docker_client.images.prune.return_value = {
        "ImagesDeleted": [{"Deleted": "sha256:dangling123"}],
        "SpaceReclaimed": 1048576,
    }
    image_manager = ImageManager(mock_docker_client)
    res = image_manager.prune_dangling_images()
    assert res.get("SpaceReclaimed") == 1048576
    mock_docker_client.images.prune.assert_called_once_with(filters={"dangling": True})


