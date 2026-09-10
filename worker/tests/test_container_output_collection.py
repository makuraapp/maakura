"""Tests for collecting crawler output from the container via the Docker API.

This addresses the Docker-in-Docker bind-mount mismatch where the worker's
local data path (e.g. /app/data/runs/<id>) is not resolvable on the Docker
host, so items.jsonl never lands in the worker's local run directory. The
backend now pulls the output files straight from the container filesystem.
"""
import io
import json
import tarfile
from unittest.mock import MagicMock
import uuid
import pytest

from src.database.models import RunStatus
from src.database.repository import Repository
from src.execution.docker_backend import DockerExecutionBackend
from src.worker.runner import RunRunner


def _make_output_tar(items_jsonl: str, stats_json: str = "") -> io.BytesIO:
    """Build an in-memory tar archive simulating /platform/output contents."""
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w") as tar:
        data = items_jsonl.encode("utf-8")
        info = tarfile.TarInfo(name="/platform/output/items.jsonl")
        info.size = len(data)
        tar.addfile(info, io.BytesIO(data))
        if stats_json:
            data2 = stats_json.encode("utf-8")
            info2 = tarfile.TarInfo(name="/platform/output/stats.json")
            info2.size = len(data2)
            tar.addfile(info2, io.BytesIO(data2))
    buf.seek(0)
    return buf


def test_collect_container_output_writes_local_files(tmp_path):
    """get_archive output should be written to the local run dir."""
    tar_buf = _make_output_tar(
        items_jsonl=json.dumps({"a": 1}) + "\n" + json.dumps({"a": 2}) + "\n",
        stats_json='{"item_scraped_count": 2}',
    )

    mock_container = MagicMock()
    mock_container.name = "crawler-run-test"
    mock_container.get_archive.return_value = ([tar_buf.getvalue()], {"size": 0})

    backend = DockerExecutionBackend(docker_client=MagicMock())

    run_dir = tmp_path / "runs" / str(uuid.uuid4())
    run_dir.mkdir(parents=True)

    backend._collect_container_output(mock_container, run_dir)

    items_file = run_dir / "items.jsonl"
    assert items_file.exists()
    content = items_file.read_text(encoding="utf-8")
    assert json.loads(content.splitlines()[0]) == {"a": 1}

    stats_file = run_dir / "stats.json"
    assert stats_file.exists()
    assert json.loads(stats_file.read_text(encoding="utf-8")) == {"item_scraped_count": 2}


def test_collect_container_output_ignores_other_files(tmp_path):
    """Files other than items.jsonl/stats.json should be ignored."""
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w") as tar:
        data = b"unrelated"
        info = tarfile.TarInfo(name="/platform/output/robots.txt")
        info.size = len(data)
        tar.addfile(info, io.BytesIO(data))
    buf.seek(0)

    mock_container = MagicMock()
    mock_container.name = "crawler-run-test"
    mock_container.get_archive.return_value = ([buf.getvalue()], {"size": 0})

    backend = DockerExecutionBackend(docker_client=MagicMock())
    run_dir = tmp_path / "runs" / str(uuid.uuid4())
    run_dir.mkdir(parents=True)

    backend._collect_container_output(mock_container, run_dir)

    assert not (run_dir / "robots.txt").exists()
    assert not (run_dir / "items.jsonl").exists()


def test_collect_container_output_handles_missing_output(tmp_path):
    """Missing /platform/output should be handled gracefully (no exception)."""
    mock_container = MagicMock()
    mock_container.name = "crawler-run-test"
    mock_container.get_archive.side_effect = Exception("path not found")

    backend = DockerExecutionBackend(docker_client=MagicMock())
    run_dir = tmp_path / "runs" / str(uuid.uuid4())
    run_dir.mkdir(parents=True)

    # Should not raise
    backend._collect_container_output(mock_container, run_dir)


def test_runner_collects_items_from_container_when_local_missing(
    db_session_factory, storage_provider, sample_project, sample_deployment
):
    """Simulates dinD: local items.jsonl is absent but the container has it.

    The runner should end up with items in the DB because the backend pulls
    them from the container filesystem via get_archive.
    """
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

    # NOTE: we do NOT write items.jsonl to storage_provider - simulating the
    # dinD case where the bind mount did not land locally.
    items_jsonl = json.dumps({"text": "From container", "author": "A"}) + "\n"

    mock_container = MagicMock()
    mock_container.id = "mock_container_dind"
    mock_container.name = f"crawler-run-{run_id}"
    mock_container.status = "exited"
    mock_container.attrs = {"State": {"ExitCode": 0, "Error": None}}
    mock_container.labels = {"platform.managed": "true"}
    mock_container.logs.return_value = [
        b"2026-08-28 12:00:00 [scrapy.statscollectors] INFO: Dumping Scrapy stats:\n{'item_scraped_count': 1}\n"
    ]
    tar_buf = _make_output_tar(items_jsonl=items_jsonl, stats_json='{"item_scraped_count": 1}')
    mock_container.get_archive.return_value = ([tar_buf.getvalue()], {"size": 0})

    from docker.errors import NotFound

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

    with db_session_factory() as session:
        repo = Repository(session)
        updated_run = repo.get_run(run_id)
        assert updated_run.status == RunStatus.SUCCEEDED
        assert updated_run.item_count == 1

        items = repo.get_run_items(run_id)
        assert len(items) == 1
        assert items[0].item["text"] == "From container"
