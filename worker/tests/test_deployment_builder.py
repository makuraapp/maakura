from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock, patch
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


def test_deployment_builder_successful_lifecycle(db_session_factory, sample_project):
    # Setup mock docker client
    mock_docker = MagicMock()
    mock_img = MagicMock()
    mock_img.id = "sha256:abcd1234abcd1234"
    mock_img.attrs = {"RepoDigests": ["repo/crawler@sha256:abcd1234abcd1234"]}
    mock_docker.images.get.return_value = mock_img
    mock_docker.api.build.return_value = [
        {"stream": "Step 1/5 : FROM python:3.12-slim\n"},
        {"stream": "Step 2/5 : WORKDIR /app\n"},
        {"stream": "Successfully built sha256:abcd1234\n"},
    ]
    # Mock validation container
    validation_container = _mock_validation_container([
        "Python 3.12.3",
        "No broken requirements found.",
        "Scrapy 2.11.2",
        "quotes",
    ], exit_code=0)
    mock_docker.containers.run.return_value = validation_container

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
        assert "Successfully built" in dep.build_logs
        assert "Validation passed" in dep.build_logs


def test_deployment_builder_failure_handling(db_session_factory, sample_project):
    # Setup mock docker build failure
    mock_docker = MagicMock()
    mock_docker.api.build.return_value = [
        {"stream": "Step 1/5 : FROM python:3.12-slim\n"},
        {"error": "Failed to install requirements: dependency conflict"},
    ]

    with db_session_factory() as session:
        repo = Repository(session)
        # Create an existing READY deployment
        ready_dep = repo.create_deployment(
            project_id=sample_project.id,
            image="test/crawler:ready-v1",
            git_commit="commit-old",
            status="READY",
        )
        # Create new failing deployment
        failing_dep = repo.create_deployment(
            project_id=sample_project.id,
            image="test/crawler:failing-v2",
            git_commit="commit-new",
            status="QUEUED",
        )
        session.commit()
        ready_id = ready_dep.id
        failing_id = failing_dep.id

    builder = DeploymentBuilder(
        session_factory=db_session_factory,
        docker_client=mock_docker,
        worker_id="test-builder-1",
    )

    result = builder.process_queued_deployments()
    assert result == 1

    with db_session_factory() as session:
        repo = Repository(session)
        # Failed deployment marked FAILED with error
        failing = repo.get_deployment(failing_id)
        assert failing.status == "FAILED"
        assert "dependency conflict" in (failing.error or "")

        # Latest READY deployment remains the previous ready deployment
        latest_ready = repo.get_latest_ready_deployment(sample_project.id)
        assert latest_ready is not None
        assert latest_ready.id == ready_id


def test_deployment_builder_superseding_older_queued(db_session_factory, sample_project):
    mock_docker = MagicMock()
    mock_docker.images.get.return_value = MagicMock(id="sha256:newest")
    mock_docker.api.build.return_value = [{"stream": "Successfully built\n"}]
    # Mock validation container
    validation_container = _mock_validation_container([
        "Python 3.12.3",
        "No broken requirements found.",
        "Scrapy 2.11.2",
        "quotes",
    ], exit_code=0)
    mock_docker.containers.run.return_value = validation_container

    with db_session_factory() as session:
        repo = Repository(session)
        # Old push 1
        dep_old = repo.create_deployment(
            project_id=sample_project.id,
            image="test/crawler:commit-1",
            git_commit="commit-1",
            status="QUEUED",
        )
        # New push 2
        dep_new = repo.create_deployment(
            project_id=sample_project.id,
            image="test/crawler:commit-2",
            git_commit="commit-2",
            status="QUEUED",
        )
        session.commit()
        old_id = dep_old.id
        new_id = dep_new.id

    builder = DeploymentBuilder(
        session_factory=db_session_factory,
        docker_client=mock_docker,
        worker_id="test-builder-1",
    )

    # First execution claims the oldest and cancels the rest or claims newest
    # Note: process_queued_deployments claims oldest first and cancels any other QUEUED for that project
    builder.process_queued_deployments()

    with db_session_factory() as session:
        repo = Repository(session)
        d_old = repo.get_deployment(old_id)
        d_new = repo.get_deployment(new_id)

        # One became READY, the other was CANCELLED
        statuses = {d_old.status, d_new.status}
        assert "READY" in statuses
        assert "CANCELLED" in statuses


def test_finalize_scrapy_structure_subfolder_promotion(tmp_path, db_session_factory):
    # Simulate a repository with tutorial/scrapy.cfg and tutorial/tutorial/settings.py
    workspace = tmp_path / "workspace"
    workspace.mkdir()
    sub_proj = workspace / "tutorial"
    sub_proj.mkdir()
    (sub_proj / "scrapy.cfg").write_text(
        "[settings]\ndefault = tutorial.settings\n\n[deploy]\nproject = tutorial\n",
        encoding="utf-8"
    )
    inner_pkg = sub_proj / "tutorial"
    inner_pkg.mkdir()
    (inner_pkg / "__init__.py").write_text("", encoding="utf-8")
    (inner_pkg / "settings.py").write_text("BOT_NAME = 'tutorial'\n", encoding="utf-8")

    builder = DeploymentBuilder(
        session_factory=db_session_factory,
        docker_client=MagicMock(),
        worker_id="test-builder-1",
    )
    metadata = {}
    logs = []
    builder._finalize_scrapy_project_structure(str(workspace), metadata, logs)

    assert (workspace / "scrapy.cfg").exists()
    assert metadata.get("settings_module") == "tutorial.settings"
    assert metadata.get("project_name") == "tutorial"
    # Verify files were promoted to root
    assert (workspace / "tutorial" / "settings.py").exists()


def test_finalize_scrapy_structure_autogen_settings(tmp_path, db_session_factory):
    # Simulate a repo with crawlers/settings.py but no scrapy.cfg
    workspace = tmp_path / "workspace_autogen"
    workspace.mkdir()
    crawlers_dir = workspace / "crawlers"
    crawlers_dir.mkdir()
    (crawlers_dir / "settings.py").write_text("BOT_NAME = 'my_crawler'\n", encoding="utf-8")

    builder = DeploymentBuilder(
        session_factory=db_session_factory,
        docker_client=MagicMock(),
        worker_id="test-builder-1",
    )
    metadata = {}
    logs = []
    builder._finalize_scrapy_project_structure(str(workspace), metadata, logs)

    assert (workspace / "scrapy.cfg").exists()
    assert metadata.get("settings_module") == "crawlers.settings"
    assert metadata.get("project_name") == "my_crawler"

