import datetime
from unittest.mock import MagicMock
import uuid
import pytest
from src.database.models import CrawlRun, RunStatus, utc_now
from src.database.repository import Repository
from src.docker_runtime.container_manager import (
    ContainerManager,
    PLATFORM_MANAGED_LABEL,
    RUN_ID_LABEL,
)
from src.worker.reconciler import Reconciler


def test_reconciler_orphan_cleanup_and_lost_run(db_session_factory, sample_project, sample_deployment):
    # Setup DB state
    with db_session_factory() as session:
        repo = Repository(session)
        # Active run 1: container is missing -> should be marked LOST
        run1 = repo.create_run(
            project_id=sample_project.id,
            deployment_id=sample_deployment.id,
            spider_name="spider1",
        )
        run1.transition_to(RunStatus.STARTING)
        run1.transition_to(RunStatus.RUNNING)
        run1.started_at = utc_now() - datetime.timedelta(seconds=120)

        # Finished run 2: container still exists -> should be cleaned up as orphan
        run2 = repo.create_run(
            project_id=sample_project.id,
            deployment_id=sample_deployment.id,
            spider_name="spider2",
        )
        run2.transition_to(RunStatus.STARTING)
        run2.transition_to(RunStatus.RUNNING)
        run2.transition_to(RunStatus.SUCCEEDED)

        session.commit()
        run1_id = run1.id
        run2_id = run2.id

    # Mock container for run 2 (orphan because run2 is SUCCEEDED)
    mock_container_orphan = MagicMock()
    mock_container_orphan.name = f"crawler-run-{run2_id}"
    mock_container_orphan.labels = {
        PLATFORM_MANAGED_LABEL: "true",
        RUN_ID_LABEL: str(run2_id),
    }

    mock_client = MagicMock()
    mock_client.containers.list.return_value = [mock_container_orphan]

    container_manager = ContainerManager(mock_client)
    reconciler = Reconciler(container_manager, session_factory=db_session_factory)

    stats = reconciler.reconcile()

    # Verify orphan container was removed
    assert stats["orphaned_containers_removed"] == 1
    mock_container_orphan.remove.assert_called_once_with(force=True)

    # Verify missing active run was marked LOST
    assert stats["lost_runs_marked"] == 1

    with db_session_factory() as session:
        repo = Repository(session)
        r1 = repo.get_run(run1_id)
        assert r1.status == RunStatus.LOST
        assert "disappeared" in (r1.error or "").lower()


def test_reconciler_recovers_exited_container(db_session_factory, sample_project, sample_deployment):
    """Verifies that reconciler inspecting an exited container with exitCode=0 marks it SUCCEEDED, not LOST."""
    with db_session_factory() as session:
        repo = Repository(session)
        run = repo.create_run(
            project_id=sample_project.id,
            deployment_id=sample_deployment.id,
            spider_name="spider_exited_cleanly",
        )
        run.transition_to(RunStatus.STARTING)
        run.transition_to(RunStatus.RUNNING)
        session.commit()
        run_id = run.id

    mock_container = MagicMock()
    mock_container.name = f"crawler-run-{run_id}"
    mock_container.status = "exited"
    mock_container.attrs = {"State": {"ExitCode": 0, "OOMKilled": False, "Error": None}}
    mock_container.labels = {
        PLATFORM_MANAGED_LABEL: "true",
        RUN_ID_LABEL: str(run_id),
    }

    mock_client = MagicMock()
    mock_client.containers.list.return_value = [mock_container]

    container_manager = ContainerManager(mock_client)
    reconciler = Reconciler(container_manager, session_factory=db_session_factory)

    stats = reconciler.reconcile()
    assert stats["lost_runs_marked"] == 1

    with db_session_factory() as session:
        repo = Repository(session)
        recovered_run = repo.get_run(run_id)
        assert recovered_run.status == RunStatus.SUCCEEDED
        assert recovered_run.exit_code == 0

