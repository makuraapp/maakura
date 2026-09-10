"""Tests for startup failure detection in docker_backend and runner."""
from unittest.mock import MagicMock, patch
import uuid
import pytest

from src.database.models import Crawler, Deployment, Project, RunStatus, utc_now
from src.database.repository import Repository
from src.execution.docker_backend import DockerExecutionBackend
from src.execution.interface import ExecutionResult


def _make_mock_container(exit_code=0, logs_output=None, oom_killed=False, error=None):
    """Create a properly mocked container for docker_backend."""
    container = MagicMock()
    container.id = "mock_container_1234567890"
    container.name = "crawler-run-test"
    container.status = "exited"
    container.attrs = {
        "State": {
            "ExitCode": exit_code,
            "Error": error,
            "OOMKilled": oom_killed,
        }
    }
    container.labels = {"platform.managed": "true"}
    container.reload.return_value = None  # no-op

    if logs_output is None:
        logs_output = [b"Mock log line\n"]
    container.logs.return_value = iter(logs_output)

    return container


def test_startup_failure_detection_import_error(db_session_factory, sample_project, sample_deployment, mock_docker_client):
    """Container exit with ImportError should be classified as startup failure."""
    import_error_output = (
        "Traceback (most recent call last):\n"
        "  File \"/usr/local/lib/python3.12/site-packages/scrapy/crawler.py\", line 28, in <module>\n"
        "    from scrapy.core.downloader.handlers.http11 import HTTP11DownloadHandler\n"
        "  File \"/usr/local/lib/python3.12/site-packages/scrapy/core/downloader/contextfactory.py\", line 5, in <module>\n"
        "    from twisted.internet._sslverify import _setAcceptableProtocols\n"
        "ImportError: cannot import name '_setAcceptableProtocols' from 'twisted.internet._sslverify'\n"
    )

    mock_container = _make_mock_container(
        exit_code=1,
        logs_output=[import_error_output.encode("utf-8")],
    )

    # Override both create and get to return our mock container
    mock_docker_client.containers.create.return_value = mock_container
    mock_docker_client.containers.get.return_value = mock_container
    mock_docker_client.images.get.return_value = MagicMock()

    backend = DockerExecutionBackend(docker_client=mock_docker_client)

    with db_session_factory() as session:
        repo = Repository(session)
        run = repo.create_run(
            project_id=sample_project.id,
            deployment_id=sample_deployment.id,
            spider_name="test_spider",
        )
        session.commit()
        run_obj = repo.get_run(run.id)

    # Mock storage to return the error log text
    storage = MagicMock()
    storage.get_run_dir.return_value = MagicMock()
    storage.get_items_file.return_value = MagicMock()
    storage.get_stats_file.return_value = MagicMock()
    storage.read_log.return_value = import_error_output

    backend.storage = storage
    backend.image_manager = MagicMock()

    result = backend.execute_run(run=run_obj, deployment=sample_deployment)

    assert result.exit_code == 1
    assert result.is_startup_failure is True
    assert "runtime/dependencies are invalid" in (result.error or "")


def test_startup_failure_detection_module_not_found(db_session_factory, sample_project, sample_deployment, mock_docker_client):
    """Container exit with ModuleNotFoundError should be classified as startup failure."""
    error_output = "ModuleNotFoundError: No module named 'nonexistent_package'\n"

    mock_container = _make_mock_container(
        exit_code=1,
        logs_output=[error_output.encode("utf-8")],
    )

    mock_docker_client.containers.create.return_value = mock_container
    mock_docker_client.containers.get.return_value = mock_container
    mock_docker_client.images.get.return_value = MagicMock()

    backend = DockerExecutionBackend(docker_client=mock_docker_client)

    with db_session_factory() as session:
        repo = Repository(session)
        run = repo.create_run(
            project_id=sample_project.id,
            deployment_id=sample_deployment.id,
            spider_name="test_spider",
        )
        session.commit()
        run_obj = repo.get_run(run.id)

    storage = MagicMock()
    storage.get_run_dir.return_value = MagicMock()
    storage.get_items_file.return_value = MagicMock()
    storage.get_stats_file.return_value = MagicMock()
    storage.read_log.return_value = error_output

    backend.storage = storage
    backend.image_manager = MagicMock()

    result = backend.execute_run(run=run_obj, deployment=sample_deployment)

    assert result.exit_code == 1
    assert result.is_startup_failure is True
    assert "runtime/dependencies are invalid" in (result.error or "")


def test_crawl_failure_not_startup_failure(db_session_factory, sample_project, sample_deployment, mock_docker_client):
    """Container exit without import errors should NOT be classified as startup failure."""
    crawl_error_output = "ERROR: Spider errored during start\n2024-01-01 00:00:00 [scrapy.core.engine] INFO: Spider opened\n"

    mock_container = _make_mock_container(
        exit_code=1,
        logs_output=[crawl_error_output.encode("utf-8")],
    )

    mock_docker_client.containers.create.return_value = mock_container
    mock_docker_client.containers.get.return_value = mock_container
    mock_docker_client.images.get.return_value = MagicMock()

    backend = DockerExecutionBackend(docker_client=mock_docker_client)

    with db_session_factory() as session:
        repo = Repository(session)
        run = repo.create_run(
            project_id=sample_project.id,
            deployment_id=sample_deployment.id,
            spider_name="test_spider",
        )
        session.commit()
        run_obj = repo.get_run(run.id)

    storage = MagicMock()
    storage.get_run_dir.return_value = MagicMock()
    storage.get_items_file.return_value = MagicMock()
    storage.get_stats_file.return_value = MagicMock()
    storage.read_log.return_value = crawl_error_output

    backend.storage = storage
    backend.image_manager = MagicMock()

    result = backend.execute_run(run=run_obj, deployment=sample_deployment)

    assert result.exit_code == 1
    assert result.is_startup_failure is False
