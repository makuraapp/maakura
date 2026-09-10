import json
from unittest.mock import MagicMock
import uuid
import pytest
from docker.errors import NotFound
from src.database.models import CrawlRun, RunStatus
from src.database.repository import Repository
from src.execution.docker_backend import DockerExecutionBackend
from src.worker.runner import RunRunner


def test_runner_successful_execution(db_session_factory, storage_provider, sample_project, sample_deployment):
    # Setup run
    with db_session_factory() as session:
        repo = Repository(session)
        run = repo.create_run(
            project_id=sample_project.id,
            deployment_id=sample_deployment.id,
            spider_name="quotes",
        )
        run.transition_to(RunStatus.STARTING)
        session.commit()
        run_id = run.id

    # Write mock items to storage
    items_file = storage_provider.get_items_file(run_id)
    items_file.write_text(
        json.dumps({"text": "A quote", "author": "Author 1"}) + "\n" +
        json.dumps({"text": "Another quote", "author": "Author 2"}) + "\n",
        encoding="utf-8"
    )

    # Mock Docker Client & Container
    mock_container = MagicMock()
    mock_container.id = "mock_container_123456"
    mock_container.name = f"crawler-run-{run_id}"
    mock_container.status = "exited"
    mock_container.attrs = {"State": {"ExitCode": 0, "Error": None}}
    mock_container.labels = {"platform.managed": "true"}
    mock_container.logs.return_value = [
        b"2026-08-28 12:00:00 [scrapy.statscollectors] INFO: Dumping Scrapy stats:\n{'item_scraped_count': 2}\n"
    ]

    from docker.errors import NotFound

    mock_client = MagicMock()
    mock_client.containers.create.return_value = mock_container
    # First get() during create_container raises NotFound (no stale container), subsequent get() returns mock_container
    mock_client.containers.get.side_effect = [NotFound("not found"), mock_container, mock_container, mock_container]
    mock_image = MagicMock()
    mock_image.attrs = {"RepoDigests": []}
    mock_client.images.get.return_value = mock_image

    backend = DockerExecutionBackend(
        docker_client=mock_client,
        storage_provider=storage_provider,
    )
    runner = RunRunner(
        execution_backend=backend,
        storage_provider=storage_provider,
        session_factory=db_session_factory,
    )

    final_status = runner.run(run_id)
    assert final_status == RunStatus.SUCCEEDED

    # Verify DB state
    with db_session_factory() as session:
        repo = Repository(session)
        updated_run = repo.get_run(run_id)
        assert updated_run.status == RunStatus.SUCCEEDED
        assert updated_run.exit_code == 0
        assert updated_run.started_at is not None
        assert updated_run.finished_at is not None

        items = repo.get_run_items(run_id)
        assert len(items) == 2
        assert items[0].item["author"] == "Author 1"

        stats = repo.get_run_stats(run_id)
        assert stats is not None
        assert stats.stats.get("item_scraped_count") == 2

    # Verify container cleanup was invoked
    mock_container.remove.assert_called_once_with(force=True)


def test_runner_failed_execution(db_session_factory, storage_provider, sample_project, sample_deployment):
    with db_session_factory() as session:
        repo = Repository(session)
        run = repo.create_run(
            project_id=sample_project.id,
            deployment_id=sample_deployment.id,
            spider_name="error_spider",
        )
        run.transition_to(RunStatus.STARTING)
        session.commit()
        run_id = run.id

    mock_container = MagicMock()
    mock_container.id = "mock_container_failed"
    mock_container.name = f"crawler-run-{run_id}"
    mock_container.status = "exited"
    mock_container.attrs = {"State": {"ExitCode": 1, "Error": "Runtime exception"}}
    mock_container.labels = {"platform.managed": "true"}
    mock_container.logs.return_value = [b"RuntimeError: Spider crashed\n"]

    mock_client = MagicMock()
    mock_client.containers.create.return_value = mock_container
    mock_client.containers.get.side_effect = [NotFound("not found"), mock_container, mock_container, mock_container]
    mock_image = MagicMock()
    mock_image.attrs = {"RepoDigests": []}
    mock_client.images.get.return_value = mock_image

    backend = DockerExecutionBackend(
        docker_client=mock_client,
        storage_provider=storage_provider,
    )
    runner = RunRunner(
        execution_backend=backend,
        storage_provider=storage_provider,
        session_factory=db_session_factory,
    )

    final_status = runner.run(run_id)
    assert final_status == RunStatus.FAILED

    with db_session_factory() as session:
        repo = Repository(session)
        updated_run = repo.get_run(run_id)
        assert updated_run.status == RunStatus.FAILED
        assert updated_run.exit_code == 1


def test_runner_timeout_execution(db_session_factory, storage_provider, sample_project, sample_deployment):
    from docker.errors import NotFound

    with db_session_factory() as session:
        repo = Repository(session)
        run = repo.create_run(
            project_id=sample_project.id,
            deployment_id=sample_deployment.id,
            spider_name="quotes",
            timeout_seconds=0,  # immediate timeout
        )
        run.transition_to(RunStatus.STARTING)
        session.commit()
        run_id = run.id

    mock_container = MagicMock()
    mock_container.id = "mock_container_timeout"
    mock_container.name = f"crawler-run-{run_id}"
    mock_container.status = "running"
    mock_container.attrs = {"State": {"ExitCode": 137, "Error": None}}
    mock_container.labels = {"platform.managed": "true"}
    mock_container.logs.return_value = [b"Log before timeout\n"]

    mock_client = MagicMock()
    mock_client.containers.create.return_value = mock_container
    mock_client.containers.get.side_effect = [NotFound("not found"), mock_container, mock_container, mock_container]
    mock_image = MagicMock()
    mock_image.attrs = {"RepoDigests": []}
    mock_client.images.get.return_value = mock_image

    backend = DockerExecutionBackend(
        docker_client=mock_client,
        storage_provider=storage_provider,
    )
    runner = RunRunner(
        execution_backend=backend,
        storage_provider=storage_provider,
        session_factory=db_session_factory,
    )

    final_status = runner.run(run_id)
    assert final_status == RunStatus.TIMEOUT

    with db_session_factory() as session:
        repo = Repository(session)
        updated_run = repo.get_run(run_id)
        assert updated_run.status == RunStatus.TIMEOUT


def test_runner_cancellation_execution(db_session_factory, storage_provider, sample_project, sample_deployment):
    from docker.errors import NotFound

    with db_session_factory() as session:
        repo = Repository(session)
        run = repo.create_run(
            project_id=sample_project.id,
            deployment_id=sample_deployment.id,
            spider_name="quotes",
        )
        run.transition_to(RunStatus.STARTING)
        session.commit()
        run_id = run.id

    mock_container = MagicMock()
    mock_container.id = "mock_container_cancelled"
    mock_container.name = f"crawler-run-{run_id}"
    mock_container.status = "running"
    mock_container.attrs = {"State": {"ExitCode": 130, "Error": None}}
    mock_container.labels = {"platform.managed": "true"}
    mock_container.logs.return_value = [b"Log before cancel\n"]

    mock_client = MagicMock()
    mock_client.containers.create.return_value = mock_container
    mock_client.containers.get.side_effect = [NotFound("not found"), mock_container, mock_container, mock_container]
    mock_image = MagicMock()
    mock_image.attrs = {"RepoDigests": []}
    mock_client.images.get.return_value = mock_image

    backend = DockerExecutionBackend(
        docker_client=mock_client,
        storage_provider=storage_provider,
    )
    # Trigger cancellation before execution start
    backend._cancelled_runs.add(run_id)

    runner = RunRunner(
        execution_backend=backend,
        storage_provider=storage_provider,
        session_factory=db_session_factory,
    )

    final_status = runner.run(run_id)
    assert final_status == RunStatus.CANCELLED

    with db_session_factory() as session:
        repo = Repository(session)
        updated_run = repo.get_run(run_id)
        assert updated_run.status == RunStatus.CANCELLED


def test_runner_oom_killed_handling(db_session_factory, storage_provider, sample_project, sample_deployment):
    with db_session_factory() as session:
        repo = Repository(session)
        run = repo.create_run(
            project_id=sample_project.id,
            deployment_id=sample_deployment.id,
            spider_name="quotes",
        )
        run.transition_to(RunStatus.STARTING)
        session.commit()
        run_id = run.id

    mock_container = MagicMock()
    mock_container.id = "mock_container_oom"
    mock_container.name = f"crawler-run-{run_id}"
    mock_container.status = "exited"
    mock_container.attrs = {"State": {"ExitCode": 137, "OOMKilled": True, "Error": None}}
    mock_container.labels = {"platform.managed": "true"}
    mock_container.logs.return_value = [b"Memory allocation failed\n"]

    mock_client = MagicMock()
    mock_client.containers.create.return_value = mock_container
    mock_client.containers.get.side_effect = [NotFound("not found"), mock_container, mock_container, mock_container]
    mock_image = MagicMock()
    mock_image.attrs = {"RepoDigests": []}
    mock_client.images.get.return_value = mock_image

    backend = DockerExecutionBackend(
        docker_client=mock_client,
        storage_provider=storage_provider,
    )
    runner = RunRunner(
        execution_backend=backend,
        storage_provider=storage_provider,
        session_factory=db_session_factory,
    )

    final_status = runner.run(run_id)
    assert final_status == RunStatus.FAILED

    with db_session_factory() as session:
        repo = Repository(session)
        updated_run = repo.get_run(run_id)
        assert updated_run.status == RunStatus.FAILED
        assert updated_run.exit_code == 137
        assert "exceeded its memory limit" in (updated_run.error or "")


def test_container_removed_after_success_not_lost(db_session_factory, storage_provider, sample_project, sample_deployment):
    """Verifies that removing the container during normal cleanup never marks run as LOST."""
    with db_session_factory() as session:
        repo = Repository(session)
        run = repo.create_run(
            project_id=sample_project.id,
            deployment_id=sample_deployment.id,
            spider_name="quotes",
        )
        run.transition_to(RunStatus.STARTING)
        session.commit()
        run_id = run.id

    mock_container = MagicMock()
    mock_container.id = "mock_container_clean"
    mock_container.name = f"crawler-run-{run_id}"
    mock_container.status = "exited"
    mock_container.attrs = {"State": {"ExitCode": 0, "OOMKilled": False, "Error": None}}
    mock_container.labels = {"platform.managed": "true"}
    mock_container.logs.return_value = [b"Finished successfully\n"]

    mock_client = MagicMock()
    mock_client.containers.create.return_value = mock_container
    mock_client.containers.get.side_effect = [NotFound("not found"), mock_container, mock_container, mock_container]
    mock_image = MagicMock()
    mock_image.attrs = {"RepoDigests": []}
    mock_client.images.get.return_value = mock_image

    backend = DockerExecutionBackend(
        docker_client=mock_client,
        storage_provider=storage_provider,
    )
    runner = RunRunner(
        execution_backend=backend,
        storage_provider=storage_provider,
        session_factory=db_session_factory,
    )

    final_status = runner.run(run_id)
    assert final_status == RunStatus.SUCCEEDED

    # Verify that container cleanup happened and run remains SUCCEEDED (not LOST)
    with db_session_factory() as session:
        repo = Repository(session)
        updated_run = repo.get_run(run_id)
        assert updated_run.status == RunStatus.SUCCEEDED
        assert updated_run.status != RunStatus.LOST


def test_retry_logic_infrastructure_failure(db_session_factory, storage_provider, sample_project, sample_deployment):
    """Verifies that image pull failure retries the run when retry_count < max_retries."""
    with db_session_factory() as session:
        repo = Repository(session)
        run = repo.create_run(
            project_id=sample_project.id,
            deployment_id=sample_deployment.id,
            spider_name="quotes",
            max_retries=2,
        )
        run.transition_to(RunStatus.STARTING)
        session.commit()
        run_id = run.id

    # Mock Docker Client that fails image pull
    mock_client = MagicMock()
    mock_client.images.get.side_effect = Exception("Image pull failed: temporary network error")
    mock_client.images.pull.side_effect = Exception("Image pull failed: temporary network error")

    backend = DockerExecutionBackend(
        docker_client=mock_client,
        storage_provider=storage_provider,
    )
    runner = RunRunner(
        execution_backend=backend,
        storage_provider=storage_provider,
        session_factory=db_session_factory,
    )

    final_status = runner.run(run_id)
    assert final_status == RunStatus.QUEUED

    # Check that retry_count was incremented and status reset to QUEUED for next worker attempt
    with db_session_factory() as session:
        repo = Repository(session)
        updated_run = repo.get_run(run_id)
        assert updated_run.status == RunStatus.QUEUED
        assert updated_run.retry_count == 1
        assert "Retrying (1/2)" in (updated_run.error or "")


def test_deployment_integrity_referenced_version(db_session_factory, storage_provider, sample_project):
    """Verifies that the runner strictly executes the referenced older deployment, not an unreferenced one."""
    with db_session_factory() as session:
        repo = Repository(session)
        dep_v1 = repo.create_deployment(
            project_id=sample_project.id,
            image="aakashdhakal/platform-crawler:v1-old",
        )
        dep_v2 = repo.create_deployment(
            project_id=sample_project.id,
            image="aakashdhakal/platform-crawler:v2-latest",
        )
        # Create run targeting v1 specifically
        run = repo.create_run(
            project_id=sample_project.id,
            deployment_id=dep_v1.id,
            spider_name="quotes",
        )
        run.transition_to(RunStatus.STARTING)
        session.commit()
        run_id = run.id

    mock_container = MagicMock()
    mock_container.id = "mock_container_v1"
    mock_container.name = f"crawler-run-{run_id}"
    mock_container.status = "exited"
    mock_container.attrs = {"State": {"ExitCode": 0, "Error": None}}
    mock_container.labels = {"platform.managed": "true"}
    mock_container.logs.return_value = [b"Ran v1\n"]

    mock_client = MagicMock()
    mock_client.containers.create.return_value = mock_container
    mock_client.containers.get.side_effect = [NotFound("not found"), mock_container, mock_container, mock_container]
    mock_image = MagicMock()
    mock_image.attrs = {"RepoDigests": []}
    mock_client.images.get.return_value = mock_image

    backend = DockerExecutionBackend(
        docker_client=mock_client,
        storage_provider=storage_provider,
    )
    runner = RunRunner(
        execution_backend=backend,
        storage_provider=storage_provider,
        session_factory=db_session_factory,
    )

    final_status = runner.run(run_id)
    assert final_status == RunStatus.SUCCEEDED

    # Verify that containers.create was called with v1 image, NOT v2
    call_args = mock_client.containers.create.call_args
    assert call_args.kwargs["image"] == "aakashdhakal/platform-crawler:v1-old"


def test_runner_environment_and_working_dir_injection(db_session_factory, storage_provider, sample_project):
    with db_session_factory() as session:
        repo = Repository(session)
        dep = repo.create_deployment(
            project_id=sample_project.id,
            image="test/crawler:v1",
        )
        dep.metadata_ = {
            "settings_module": "quotes_crawler.settings",
            "project_name": "quotes_crawler",
            "working_dir": "/app",
        }
        run = repo.create_run(
            project_id=sample_project.id,
            deployment_id=dep.id,
            spider_name="quotes",
        )
        run.transition_to(RunStatus.STARTING)
        session.commit()
        run_id = run.id

    mock_container = MagicMock()
    mock_container.id = "mock_container_env"
    mock_container.name = f"crawler-run-{run_id}"
    mock_container.status = "exited"
    mock_container.attrs = {"State": {"ExitCode": 0, "Error": None}}
    mock_container.labels = {"platform.managed": "true"}
    mock_container.logs.return_value = [b"Ran\n"]

    mock_client = MagicMock()
    mock_client.containers.create.return_value = mock_container
    mock_client.containers.get.side_effect = [NotFound("not found"), mock_container, mock_container, mock_container]
    mock_image = MagicMock()
    mock_image.attrs = {"RepoDigests": []}
    mock_client.images.get.return_value = mock_image

    backend = DockerExecutionBackend(
        docker_client=mock_client,
        storage_provider=storage_provider,
    )
    runner = RunRunner(
        execution_backend=backend,
        storage_provider=storage_provider,
        session_factory=db_session_factory,
    )

    final_status = runner.run(run_id)
    assert final_status == RunStatus.SUCCEEDED

    call_args = mock_client.containers.create.call_args
    assert call_args.kwargs["working_dir"] == "/app"
    env = call_args.kwargs["environment"]
    assert env["SCRAPY_SETTINGS_MODULE"] == "quotes_crawler.settings"
    assert env["SCRAPY_PROJECT"] == "quotes_crawler"
    assert "/app/quotes_crawler" in env["PYTHONPATH"]
    assert "/app/spiders" in env["PYTHONPATH"]


