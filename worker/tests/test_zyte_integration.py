from __future__ import annotations

from unittest.mock import MagicMock, patch
import uuid
import pytest

from src.database.models import CrawlRun, Project, RunStatus, SystemSetting
from src.zyte.client import ZyteClient
from src.worker.zyte_syncer import ZyteSyncer


def test_zyte_client_requires_api_key_or_session_jwt():
    with pytest.raises(ValueError):
        ZyteClient(api_key="", session_jwt="")


@patch("requests.get")
def test_zyte_client_list_projects_v2(mock_get):
    mock_resp = MagicMock()
    mock_resp.status_code = 200
    mock_resp.json.return_value = {
        "count": 2,
        "results": [
            {"id": 855145, "name": "Facebook", "version": "79f4a7c-main"},
            {"id": 859328, "name": "IOST", "version": "06079a2-master"},
        ],
    }
    mock_get.return_value = mock_resp

    client = ZyteClient(session_jwt="sample_jwt_token")
    projects = client.list_projects_v2("903072")

    assert len(projects) == 2
    assert projects[0]["name"] == "Facebook"
    assert projects[1]["id"] == 859328
    mock_get.assert_called_once()


@patch("requests.get")
def test_zyte_client_list_spiders(mock_get):
    mock_resp = MagicMock()
    mock_resp.status_code = 200
    mock_resp.json.return_value = {
        "status": "ok",
        "spiders": [{"id": "quotes", "name": "quotes", "type": "manual"}],
    }
    mock_get.return_value = mock_resp

    client = ZyteClient(api_key="test_api_key_123")
    spiders = client.list_spiders("12345")

    assert len(spiders) == 1
    assert spiders[0]["name"] == "quotes"
    mock_get.assert_called_once()


@patch("requests.post")
def test_zyte_client_schedule_run(mock_post):
    mock_resp = MagicMock()
    mock_resp.status_code = 200
    mock_resp.json.return_value = {
        "status": "ok",
        "jobid": "12345/1/1",
    }
    mock_post.return_value = mock_resp

    client = ZyteClient(api_key="test_api_key_123")
    res = client.schedule_run("12345", "quotes", spider_args={"tag": "humor"})

    assert res["status"] == "ok"
    assert res["jobid"] == "12345/1/1"


@patch("requests.post")
def test_zyte_client_stop_job(mock_post):
    mock_resp = MagicMock()
    mock_resp.status_code = 200
    mock_resp.json.return_value = {"status": "ok"}
    mock_post.return_value = mock_resp

    client = ZyteClient(api_key="test_api_key_123")
    success = client.stop_job("12345", "12345/1/1")
    assert success is True


@patch("requests.get")
def test_zyte_client_get_items(mock_get):
    mock_resp = MagicMock()
    mock_resp.status_code = 200
    mock_resp.json.return_value = [{"quote": "Life is good", "author": "Anonymous"}]
    mock_get.return_value = mock_resp

    client = ZyteClient(api_key="test_api_key_123")
    items = client.get_items("12345/1/1")

    assert len(items) == 1
    assert items[0]["author"] == "Anonymous"


def test_zyte_syncer_reconciles_finished_job(db_session_factory):
    with db_session_factory() as session:
        # Save API key in system settings
        session.add(SystemSetting(key="ZYTE_API_KEY", value="zyte_secret_key"))

        # Create Zyte Project
        project = Project(
            id=uuid.uuid4(),
            name="Zyte Test Project",
            provider="zyte",
            zyte_project_id="12345",
        )
        session.add(project)

        # Create running crawl run
        run = CrawlRun(
            id=uuid.uuid4(),
            project_id=project.id,
            provider="zyte",
            external_job_id="12345/1/1",
            spider_name="quotes",
            status=RunStatus.RUNNING,
        )
        session.add(run)
        session.commit()
        run_id = run.id

    syncer = ZyteSyncer(db_session_factory)

    with patch.object(ZyteClient, "list_jobs") as mock_jobs, \
         patch.object(ZyteClient, "get_stats") as mock_stats, \
         patch.object(ZyteClient, "get_items") as mock_items:

        mock_jobs.return_value = [
            {
                "id": "12345/1/1",
                "state": "finished",
                "items": 42,
                "errors": 0,
            }
        ]
        mock_stats.return_value = {"item_scraped_count": 42, "downloader/request_count": 50}
        mock_items.return_value = [{"title": f"Quote {i}"} for i in range(42)]

        stats = syncer.sync_active_runs()

        assert stats["zyte_runs_checked"] == 1
        assert stats["zyte_runs_finished"] == 1

    # Verify run updated in database
    with db_session_factory() as session:
        updated_run = session.query(CrawlRun).filter_by(id=run_id).first()
        assert updated_run.status == RunStatus.SUCCEEDED
        assert updated_run.item_count == 42
        assert updated_run.exit_code == 0
        assert updated_run.finished_at is not None
