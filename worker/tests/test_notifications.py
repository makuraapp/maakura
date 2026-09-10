import json
import uuid
from unittest.mock import MagicMock, patch

from src.database.models import ProjectNotification
from src.notifications.notify import _dispatch


def test_dispatch_per_spider_independent_events():
    """Verify that spider 1 only receives its configured run events, and spider 2 receives its deployment events."""
    repo = MagicMock()
    project_id = uuid.uuid4()
    crawler_1_id = uuid.uuid4()
    crawler_2_id = uuid.uuid4()

    settings = MagicMock(spec=ProjectNotification)
    settings.enabled = True
    settings.channels = ["telegram"]
    settings.events = ["deployment_finished"]  # project-level
    settings.spiders = []
    settings.spider_events = {
        str(crawler_1_id): ["run_finished", "run_failed"],
        str(crawler_2_id): ["deployment_finished", "deployment_failed"],
    }
    repo.get_project_notification_settings.return_value = settings

    with patch("src.notifications.notify.load_platform_config") as mock_conf, \
         patch("src.notifications.notify.send_telegram") as mock_send_telegram:

        mock_conf.return_value = (
            {"enabled": False},
            {"enabled": True, "botToken": "fake-token", "chatId": "-100123456789"},
        )

        # 1. Spider 1 run succeeds -> SHOULD dispatch
        ctx_run_1 = {
            "entity_type": "run",
            "crawler_id": crawler_1_id,
            "spider_name": "spider_one",
        }
        _dispatch("run_finished", project_id, ctx_run_1, repo)
        assert mock_send_telegram.call_count == 1
        assert mock_send_telegram.call_args[0][1] == ["-100123456789"]

        # 2. Spider 1 deployment finished -> SHOULD NOT dispatch (spider 1 didn't select deploy)
        mock_send_telegram.reset_mock()
        ctx_dep_1 = {
            "entity_type": "deployment",
            "crawler_id": crawler_1_id,
            "spider_name": "spider_one",
        }
        # Note: project settings.events has deployment_finished, but let's test if project events don't match
        settings.events = []
        _dispatch("deployment_finished", project_id, ctx_dep_1, repo)
        assert mock_send_telegram.call_count == 0

        # 3. Spider 2 deployment finished -> SHOULD dispatch
        ctx_dep_2 = {
            "entity_type": "deployment",
            "crawler_id": crawler_2_id,
            "spider_name": "spider_two",
        }
        _dispatch("deployment_finished", project_id, ctx_dep_2, repo)
        assert mock_send_telegram.call_count == 1
        assert mock_send_telegram.call_args[0][1] == ["-100123456789"]

        # 4. Spider 2 run started -> SHOULD NOT dispatch (spider 2 only has deploy)
        mock_send_telegram.reset_mock()
        ctx_run_2 = {
            "entity_type": "run",
            "crawler_id": crawler_2_id,
            "spider_name": "spider_two",
        }
        _dispatch("run_started", project_id, ctx_run_2, repo)
        assert mock_send_telegram.call_count == 0


def test_dispatch_email_default_recipient():
    """Verify that email dispatch sends to defaultRecipient when no project recipients specified."""
    repo = MagicMock()
    project_id = uuid.uuid4()

    settings = MagicMock(spec=ProjectNotification)
    settings.enabled = True
    settings.channels = ["email"]
    settings.events = ["run_finished"]
    settings.spiders = []
    settings.spider_events = {}
    settings.email_recipients = []
    repo.get_project_notification_settings.return_value = settings

    with patch("src.notifications.notify.load_platform_config") as mock_conf, \
         patch("src.notifications.notify.send_email") as mock_send_email:

        mock_conf.return_value = (
            {
                "enabled": True,
                "host": "smtp.example.com",
                "fromAddress": "noreply@example.com",
                "defaultRecipient": "alerts@company.com",
            },
            {"enabled": False},
        )

        ctx = {
            "entity_type": "run",
            "spider_name": "sample_spider",
        }
        _dispatch("run_finished", project_id, ctx, repo)
        assert mock_send_email.call_count == 1
        assert mock_send_email.call_args[0][1] == ["alerts@company.com"]


def test_is_public_telegram_url():
    from src.notifications.formatters import is_public_telegram_url

    # Rejected URLs
    assert not is_public_telegram_url("http://localhost:3000/runs/123")
    assert not is_public_telegram_url("https://localhost/runs/123")
    assert not is_public_telegram_url("http://127.0.0.1:8000/runs/123")
    assert not is_public_telegram_url("http://192.168.1.50/runs/123")
    assert not is_public_telegram_url("http://10.0.0.1/runs/123")
    assert not is_public_telegram_url("http://server.local/runs/123")
    assert not is_public_telegram_url("/runs/123")
    assert not is_public_telegram_url(None)
    assert not is_public_telegram_url("")

    # Accepted public URLs
    assert is_public_telegram_url("https://scrapy.example.com/runs/123")
    assert is_public_telegram_url("https://abc.trycloudflare.com/runs/123")
    assert is_public_telegram_url("tg://resolve?domain=mybot")


def test_telegram_message_formatting_localhost_link():
    from src.notifications.formatters import build_telegram_message

    ctx = {
        "entity_type": "run",
        "spider_name": "quotes",
        "url": "http://localhost:3000/runs/test-uuid",
    }
    text, button_url, button_label = build_telegram_message("run_started", ctx)

    # Localhost button should fallback to https://platform.com
    assert button_url == "https://platform.com"
    assert button_label == "View run (Url not set)"


def test_send_telegram_includes_thread_id():
    from src.notifications.senders import send_telegram

    with patch("urllib.request.urlopen") as mock_urlopen:
        mock_resp = MagicMock()
        mock_resp.read.return_value = b'{"ok":true}'
        mock_resp.__enter__.return_value = mock_resp
        mock_urlopen.return_value = mock_resp

        config = {
            "botToken": "dummy_bot_token",
            "messageThreadId": "2",
        }
        send_telegram(config, ["-1004463920167"], "Hello topic", reply_markup={"inline_keyboard": [[{"text": "Btn", "url": "http://localhost:3000"}]]})

        assert mock_urlopen.call_count == 1
        req = mock_urlopen.call_args[0][0]
        body = json.loads(req.data.decode("utf-8"))
        assert body["chat_id"] == "-1004463920167"
        assert body["message_thread_id"] == 2
        # Localhost button must have been stripped from reply_markup
        assert "reply_markup" not in body


