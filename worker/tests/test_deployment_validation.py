from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock, patch, PropertyMock
import uuid
import pytest

from src.database.models import Crawler, Deployment, DeploymentStatus, Project, RunStatus, utc_now
from src.database.repository import Repository
from src.worker.deployment_builder import DeploymentBuilder


def _mock_validation_container(output_lines, exit_code=0):
    """Create a mock container that returns specific output and exit code."""
    container = MagicMock()
    container.id = "mock_validation_container_1234567890"
    container.name = "validation-container"
    container.status = "exited"
    container.logs.return_value = [line.encode("utf-8") if isinstance(line, str) else line for line in output_lines]
    container.wait.return_value = {"StatusCode": exit_code}
    container.remove.return_value = None
    return container


def _build_mock_docker(validation_container, build_succeeds=True):
    """Build a mock docker client with build output and validation container."""
    mock_docker = MagicMock()

    # Mock build
    if build_succeeds:
        mock_docker.api.build.return_value = [
            {"stream": "Step 1/5 : FROM python:3.12-slim\n"},
            {"stream": "Step 2/5 : WORKDIR /app\n"},
            {"stream": "Successfully built sha256:abcd1234\n"},
        ]
    else:
        mock_docker.api.build.return_value = [
            {"stream": "Step 1/5 : FROM python:3.12-slim\n"},
            {"error": "Failed to build image"},
        ]

    # Mock image inspect
    mock_img = MagicMock()
    mock_img.id = "sha256:abcd1234abcd1234"
    mock_img.attrs = {"RepoDigests": ["repo/crawler@sha256:abcd1234abcd1234"]}
    mock_docker.images.get.return_value = mock_img

    # Mock validation container
    mock_docker.containers.run.return_value = validation_container

    return mock_docker


def test_deployment_validation_successful(db_session_factory, sample_project):
    """Working project with compatible dependencies: build -> validate -> READY."""
    validation_output = [
        "Python 3.12.3",
        "No broken requirements found.",
        "Scrapy 2.11.2 - no active project found\n",  # scrapy version
        "quotes\n",  # scrapy list output
    ]
    container = _mock_validation_container(validation_output, exit_code=0)
    mock_docker = _build_mock_docker(container)

    with db_session_factory() as session:
        repo = Repository(session)
        dep = repo.create_deployment(
            project_id=sample_project.id,
            image="test/crawler:v1",
            git_commit="abc1234567890",
            git_branch="main",
            status="QUEUED",
        )
        session.commit()
        dep_id = dep.id

    builder = DeploymentBuilder(
        session_factory=db_session_factory,
        docker_client=mock_docker,
        worker_id="test-builder-1",
    )

    result = builder.process_queued_deployments()
    assert result == 1

    with db_session_factory() as session:
        repo = Repository(session)
        dep = repo.get_deployment(dep_id)
        assert dep is not None
        assert dep.status == "READY"
        assert dep.image_digest is not None
        assert dep.build_finished_at is not None
        assert "Validation passed" in dep.build_logs
        assert "quotes" in dep.build_logs


def test_deployment_validation_failed_incompatible_deps(db_session_factory, sample_project):
    """Incompatible Scrapy/Twisted project: validation FAILED."""
    validation_output = [
        "Python 3.12.3",
        "twisted 26.4.0 has requirements cryptography != 50.0.1 (you have 50.0.1)",
        "",
        "Traceback (most recent call last):",
        "  File \"/usr/local/lib/python3.12/site-packages/scrapy/core/downloader/contextfactory.py\", line 5, in <module>",
        "    from twisted.internet._sslverify import _setAcceptableProtocols",
        "ImportError: cannot import name '_setAcceptableProtocols' from 'twisted.internet._sslverify'",
    ]
    container = _mock_validation_container(validation_output, exit_code=1)
    mock_docker = _build_mock_docker(container)

    with db_session_factory() as session:
        repo = Repository(session)
        dep = repo.create_deployment(
            project_id=sample_project.id,
            image="test/crawler:v1",
            git_commit="abc1234567890",
            git_branch="main",
            status="QUEUED",
        )
        session.commit()
        dep_id = dep.id

    builder = DeploymentBuilder(
        session_factory=db_session_factory,
        docker_client=mock_docker,
        worker_id="test-builder-1",
    )

    result = builder.process_queued_deployments()
    assert result == 1

    with db_session_factory() as session:
        repo = Repository(session)
        dep = repo.get_deployment(dep_id)
        assert dep is not None
        assert dep.status == "VALIDATION_FAILED"
        assert "_setAcceptableProtocols" in (dep.error or "")
        assert dep.build_finished_at is not None


def test_deployment_validation_failed_missing_spider(db_session_factory, sample_project):
    """Valid Scrapy project where requested spider doesn't exist: validation fails."""
    # Setup crawler with a specific spider name
    with db_session_factory() as session:
        repo = Repository(session)
        crawler = Crawler(
            project_id=sample_project.id,
            name="Test Crawler",
            spider_name="my_missing_spider",
            path="test_crawler/spiders/my_spider.py",
            enabled=True,
        )
        session.add(crawler)
        session.commit()
        crawler_id = crawler.id

    validation_output = [
        "Python 3.12.3",
        "No broken requirements found.",
        "Scrapy 2.11.2 - no active project found\n",
        "other_spider\n",  # scrapy list output (different spider)
    ]
    container = _mock_validation_container(validation_output, exit_code=0)
    mock_docker = _build_mock_docker(container)

    with db_session_factory() as session:
        repo = Repository(session)
        dep = repo.create_deployment(
            project_id=sample_project.id,
            image="test/crawler:v1",
            git_commit="abc1234567890",
            git_branch="main",
            status="QUEUED",
        )
        # Link deployment to crawler
        dep.crawler_id = crawler_id
        session.commit()
        dep_id = dep.id

    # Need to update crawler with spider_name for metadata
    builder = DeploymentBuilder(
        session_factory=db_session_factory,
        docker_client=mock_docker,
        worker_id="test-builder-1",
    )

    result = builder.process_queued_deployments()
    assert result == 1

    with db_session_factory() as session:
        repo = Repository(session)
        dep = repo.get_deployment(dep_id)
        assert dep is not None
        assert dep.status == "VALIDATION_FAILED"
        assert "my_missing_spider" in (dep.error or "")
        assert "not found" in (dep.error or "")


def test_deployment_validation_multiple_spiders_discovered(db_session_factory, sample_project):
    """A project with multiple spiders: all discovered via scrapy list."""
    validation_output = [
        "Python 3.12.3",
        "No broken requirements found.",
        "Scrapy 2.11.2 - no active project found\n",
        "bbc\n",
        "daraz\n",
        "example\n",
    ]
    container = _mock_validation_container(validation_output, exit_code=0)
    mock_docker = _build_mock_docker(container)

    with db_session_factory() as session:
        repo = Repository(session)
        dep = repo.create_deployment(
            project_id=sample_project.id,
            image="test/crawler:v1",
            git_commit="abc1234567890",
            git_branch="main",
            status="QUEUED",
        )
        session.commit()
        dep_id = dep.id

    builder = DeploymentBuilder(
        session_factory=db_session_factory,
        docker_client=mock_docker,
        worker_id="test-builder-1",
    )

    result = builder.process_queued_deployments()
    assert result == 1

    with db_session_factory() as session:
        repo = Repository(session)
        dep = repo.get_deployment(dep_id)
        assert dep is not None
        assert dep.status == "READY"
        assert "bbc" in dep.build_logs
        assert "daraz" in dep.build_logs
        assert "example" in dep.build_logs
        assert "Discovered spiders" in dep.build_logs


def test_deployment_validation_respects_user_dependency_versions(db_session_factory, sample_project, tmp_path):
    """User's pinned Scrapy/Twisted versions are not overwritten by platform baseline."""
    # Create a workspace with requirements.txt that pins specific versions
    workspace = tmp_path / "workspace"
    workspace.mkdir()
    (workspace / "requirements.txt").write_text(
        "scrapy==2.5.0\ntwisted==22.10.0\nrequests>=2.28.0\n", encoding="utf-8"
    )
    (workspace / "scrapy.cfg").write_text(
        "[settings]\ndefault = test_crawler.settings\n\n[deploy]\nproject = test_crawler\n",
        encoding="utf-8",
    )

    from src.worker.dependency_resolution import ensure_scrapy_dependency

    build_logs = []
    ensure_scrapy_dependency(str(workspace), build_logs)

    # Verify the user's versions are preserved
    content = (workspace / "requirements.txt").read_text(encoding="utf-8")
    assert "scrapy==2.5.0" in content
    assert "twisted==22.10.0" in content
    assert "requests>=2.28.0" in content

    # Verify no platform baseline was appended
    assert "scrapy==2.11.2" not in content
    assert "twisted==24.3.0" not in content

    # Build logs should NOT mention appending baseline
    assert len([l for l in build_logs if "Appended" in l]) == 0


def test_deployment_validation_appends_baseline_when_no_scrapy(db_session_factory, sample_project, tmp_path):
    """When requirements.txt exists but has no scrapy, platform baseline is appended."""
    workspace = tmp_path / "workspace"
    workspace.mkdir()
    (workspace / "requirements.txt").write_text(
        "requests>=2.28.0\nbeautifulsoup4\n", encoding="utf-8"
    )

    from src.worker.dependency_resolution import ensure_scrapy_dependency

    build_logs = []
    ensure_scrapy_dependency(str(workspace), build_logs)

    content = (workspace / "requirements.txt").read_text(encoding="utf-8")
    assert "requests>=2.28.0" in content
    assert "beautifulsoup4" in content
    assert "scrapy==2.11.2" in content  # baseline appended
    assert "twisted==24.3.0" in content  # baseline appended

    # Should have logs about appending
    appended_logs = [l for l in build_logs if "Appended" in l]
    assert len(appended_logs) >= 1


def test_deployment_validation_creates_pinned_requirements_when_missing(db_session_factory, sample_project, tmp_path):
    """When no requirements.txt exists, create one with platform baseline."""
    workspace = tmp_path / "workspace"
    workspace.mkdir()

    from src.worker.dependency_resolution import ensure_scrapy_dependency

    build_logs = []
    ensure_scrapy_dependency(str(workspace), build_logs)

    assert (workspace / "requirements.txt").exists()
    content = (workspace / "requirements.txt").read_text(encoding="utf-8")
    assert "scrapy==2.11.2" in content
    assert "twisted==24.3.0" in content

    created_logs = [l for l in build_logs if "Created" in l]
    assert len(created_logs) == 1


def test_deployment_build_failure_still_marks_failed(db_session_factory, sample_project):
    """Build failures should still mark deployment as FAILED, not VALIDATION_FAILED."""
    mock_docker = MagicMock()
    mock_docker.api.build.return_value = [
        {"stream": "Step 1/5 : FROM python:3.12-slim\n"},
        {"error": "Docker build failed: cannot find package"},
    ]

    with db_session_factory() as session:
        repo = Repository(session)
        dep = repo.create_deployment(
            project_id=sample_project.id,
            image="test/crawler:v1",
            git_commit="abc1234567890",
            git_branch="main",
            status="QUEUED",
        )
        session.commit()
        dep_id = dep.id

    builder = DeploymentBuilder(
        session_factory=db_session_factory,
        docker_client=mock_docker,
        worker_id="test-builder-1",
    )

    result = builder.process_queued_deployments()
    assert result == 1

    with db_session_factory() as session:
        repo = Repository(session)
        dep = repo.get_deployment(dep_id)
        assert dep is not None
        assert dep.status == "FAILED"
        assert "Docker build failed" in (dep.error or "")
