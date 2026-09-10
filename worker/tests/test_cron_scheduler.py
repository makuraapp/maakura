from datetime import datetime, timedelta, timezone
import uuid
import pytest
from zoneinfo import ZoneInfo

from src.database.models import CrawlRun, CrawlSchedule, Deployment, Project, RunStatus, utc_now
from src.database.repository import Repository
from src.worker.cron_scheduler import (
    CronScheduler,
    calculate_next_future_run,
    calculate_next_run_time,
)


def _to_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def test_cron_calculations():
    # Base: 2026-08-29 12:00:00 UTC
    base_time = datetime(2026, 8, 29, 12, 0, 0, tzinfo=timezone.utc)

    # 1. Every 5 minutes
    next_5m = calculate_next_run_time("*/5 * * * *", "UTC", base_time)
    assert next_5m == datetime(2026, 8, 29, 12, 5, 0, tzinfo=timezone.utc)

    # 2. Hourly
    next_1h = calculate_next_run_time("0 * * * *", "UTC", base_time)
    assert next_1h == datetime(2026, 8, 29, 13, 0, 0, tzinfo=timezone.utc)

    # 3. Daily at 09:00 in Asia/Kathmandu (UTC+5:45)
    # 09:00 NPT = 03:15 UTC
    # If base is 12:00 UTC (17:45 NPT), next 09:00 NPT is next day 03:15 UTC
    next_daily_npt = calculate_next_run_time("0 9 * * *", "Asia/Kathmandu", base_time)
    assert next_daily_npt == datetime(2026, 8, 30, 3, 15, 0, tzinfo=timezone.utc)

    # 4. Daily at 09:00 in America/New_York (EDT = UTC-4 in August)
    # 09:00 EDT = 13:00 UTC
    next_daily_ny = calculate_next_run_time("0 9 * * *", "America/New_York", base_time)
    assert next_daily_ny == datetime(2026, 8, 29, 13, 0, 0, tzinfo=timezone.utc)


def test_missed_runs_calculation():
    # Long downtime: schedule created 2 hours ago for every 10 minutes
    now = utc_now()
    past_time = now - timedelta(hours=2)

    # calculate_next_future_run should advance past current time
    next_future = calculate_next_future_run("*/10 * * * *", "UTC", past_time)
    assert next_future > now


def test_cron_scheduler_due_execution(db_session_factory, sample_project, sample_deployment):
    with db_session_factory() as session:
        repo = Repository(session)

        # Create schedule due in the past
        past_time = utc_now() - timedelta(minutes=5)
        schedule = repo.create_schedule(
            project_id=sample_project.id,
            spider_name="quotes",
            name="Test Due Schedule",
            cron="*/15 * * * *",
            timezone="UTC",
            next_run_at=past_time,
            enabled=True,
        )
        session.commit()
        schedule_id = schedule.id

    scheduler = CronScheduler(session_factory=db_session_factory, worker_id="test-worker-1")
    created = scheduler.process_due_schedules()

    assert created == 1

    with db_session_factory() as session:
        # Verify CrawlRun was created with trigger_type='SCHEDULE'
        repo = Repository(session)
        runs = session.query(CrawlRun).filter_by(schedule_id=schedule_id).all()
        assert len(runs) >= 1

        run = runs[0]
        assert run.trigger_type == "SCHEDULE"
        assert run.status == RunStatus.QUEUED
        assert run.spider_name == "quotes"

        # Verify schedule.next_run_at was advanced into the future
        sched = repo.get_schedule(schedule_id)
        assert _to_utc(sched.next_run_at) > utc_now()
        assert sched.last_run_at is not None


def test_cron_scheduler_future_schedule_ignored(db_session_factory, sample_project):
    with db_session_factory() as session:
        repo = Repository(session)
        future_time = utc_now() + timedelta(hours=1)
        repo.create_schedule(
            project_id=sample_project.id,
            spider_name="quotes",
            name="Future Schedule",
            cron="0 * * * *",
            next_run_at=future_time,
            enabled=True,
        )
        session.commit()

    scheduler = CronScheduler(session_factory=db_session_factory, worker_id="test-worker-1")
    created = scheduler.process_due_schedules()
    assert created == 0


def test_cron_scheduler_disabled_schedule_ignored(db_session_factory, sample_project):
    with db_session_factory() as session:
        repo = Repository(session)
        past_time = utc_now() - timedelta(minutes=5)
        repo.create_schedule(
            project_id=sample_project.id,
            spider_name="quotes",
            name="Disabled Schedule",
            cron="0 * * * *",
            next_run_at=past_time,
            enabled=False,
        )
        session.commit()

    scheduler = CronScheduler(session_factory=db_session_factory, worker_id="test-worker-1")
    created = scheduler.process_due_schedules()
    assert created == 0


def test_duplicate_protection_simulated_workers(db_session_factory, sample_project, sample_deployment):
    with db_session_factory() as session:
        repo = Repository(session)
        past_time = utc_now() - timedelta(minutes=1)
        schedule = repo.create_schedule(
            project_id=sample_project.id,
            spider_name="quotes",
            name="Contended Schedule",
            cron="*/5 * * * *",
            next_run_at=past_time,
            enabled=True,
        )
        session.commit()
        sched_id = schedule.id

    worker_1 = CronScheduler(session_factory=db_session_factory, worker_id="worker-1")
    worker_2 = CronScheduler(session_factory=db_session_factory, worker_id="worker-2")

    # Worker 1 processes first
    created_1 = worker_1.process_due_schedules()
    assert created_1 == 1

    # Worker 2 attempts immediately after - schedule is already advanced to the future
    created_2 = worker_2.process_due_schedules()
    assert created_2 == 0

    with db_session_factory() as session:
        runs = session.query(CrawlRun).filter_by(schedule_id=sched_id).all()
        # Exactly ONE run created
        assert len(runs) == 1
