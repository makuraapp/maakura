import uuid
import pytest
from src.database.models import (
    CrawlRun,
    InvalidStateTransitionError,
    RunStatus,
    VALID_STATE_TRANSITIONS,
)
from src.database.repository import Repository
from src.queue.postgres_queue import PostgresJobQueue


def test_valid_state_transitions(db_session, sample_run):
    repo = Repository(db_session)
    run_id = sample_run.id

    assert sample_run.status == RunStatus.QUEUED

    # QUEUED -> STARTING
    sample_run.transition_to(RunStatus.STARTING)
    assert sample_run.status == RunStatus.STARTING

    # STARTING -> RUNNING
    sample_run.transition_to(RunStatus.RUNNING)
    assert sample_run.status == RunStatus.RUNNING

    # RUNNING -> SUCCEEDED
    sample_run.transition_to(RunStatus.SUCCEEDED)
    assert sample_run.status == RunStatus.SUCCEEDED


def test_invalid_state_transitions(sample_run):
    assert sample_run.status == RunStatus.QUEUED

    # Invalid: QUEUED -> SUCCEEDED
    with pytest.raises(InvalidStateTransitionError):
        sample_run.transition_to(RunStatus.SUCCEEDED)

    # Invalid: QUEUED -> TIMEOUT
    with pytest.raises(InvalidStateTransitionError):
        sample_run.transition_to(RunStatus.TIMEOUT)

    # Transition to terminal state
    sample_run.transition_to(RunStatus.STARTING)
    sample_run.transition_to(RunStatus.RUNNING)
    sample_run.transition_to(RunStatus.FAILED)

    # Invalid: FAILED -> RUNNING
    with pytest.raises(InvalidStateTransitionError):
        sample_run.transition_to(RunStatus.RUNNING)


def test_repository_items_and_stats(db_session, sample_run):
    repo = Repository(db_session)
    run_id = sample_run.id

    # Save batch items
    items = [{"title": "Item 1", "price": 100}, {"title": "Item 2", "price": 200}]
    count = repo.save_items_batch(run_id, items)
    assert count == 2
    assert repo.count_run_items(run_id) == 2

    fetched_items = repo.get_run_items(run_id)
    assert len(fetched_items) == 2
    assert fetched_items[0].item["title"] == "Item 1"

    # Save stats
    stats_data = {"item_scraped_count": 2, "elapsed_time_seconds": 1.5}
    stat_obj = repo.save_or_update_stats(run_id, stats_data)
    assert stat_obj.stats["item_scraped_count"] == 2

    fetched_stats = repo.get_run_stats(run_id)
    assert fetched_stats is not None
    assert fetched_stats.stats["elapsed_time_seconds"] == 1.5


def test_job_queue_claim(db_session_factory, sample_project, sample_deployment):
    queue = PostgresJobQueue(session_factory=db_session_factory)

    # Create two queued runs
    with db_session_factory() as session:
        repo = Repository(session)
        run1 = repo.create_run(
            project_id=sample_project.id,
            deployment_id=sample_deployment.id,
            spider_name="spider1",
        )
        run2 = repo.create_run(
            project_id=sample_project.id,
            deployment_id=sample_deployment.id,
            spider_name="spider2",
        )
        session.commit()
        run1_id = run1.id
        run2_id = run2.id

    # Worker A claims first run
    claimed1 = queue.claim_next_run(worker_id="worker-A")
    assert claimed1 is not None
    assert claimed1.id == run1_id
    assert claimed1.status == RunStatus.STARTING
    assert claimed1.worker_id == "worker-A"

    # Worker B claims second run
    claimed2 = queue.claim_next_run(worker_id="worker-B")
    assert claimed2 is not None
    assert claimed2.id == run2_id
    assert claimed2.status == RunStatus.STARTING
    assert claimed2.worker_id == "worker-B"

    # Worker C tries to claim when queue is empty
    claimed3 = queue.claim_next_run(worker_id="worker-C")
    assert claimed3 is None
