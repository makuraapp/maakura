"""Notification orchestration for crawl runs and deployments.

These functions are called from the worker at status-transition points. They
run in background threads (non-daemon) so they never block the run/deploy
pipeline, but still complete before the process exits.
"""

import os
import threading
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, Optional

import structlog

from src.database.connection import get_session
from src.database.repository import Repository
from .config import load_platform_config
from .formatters import build_email_message, build_telegram_message
from .senders import send_email, send_telegram

logger = structlog.get_logger(__name__)


def _get_public_url() -> str:
    """Resolve the platform public URL from APP_URL env var."""
    url = (os.environ.get("APP_URL") or "").strip().rstrip("/")
    if url and (url.startswith("http://") or url.startswith("https://")):
        return url
    return "http://localhost:3000"


def _human_status(value: Optional[str]) -> str:
    if not value:
        return ""
    return value.replace("_", " ").title()


def _fmt_duration(started, finished) -> Optional[str]:
    if not started or not finished:
        return None
    try:
        secs = (finished - started).total_seconds()
    except Exception:
        return None
    if secs < 60:
        return f"{int(secs)}s"
    return f"{int(secs // 60)}m {int(secs % 60)}s"


def _dispatch(event: str, project_id, context: Dict[str, Any], repo: Repository) -> None:
    """Synchronous dispatch given an open session/repo."""
    if isinstance(project_id, str):
        try:
            project_id = uuid.UUID(project_id)
        except Exception:
            pass

    settings = repo.get_project_notification_settings(project_id)
    if not settings or not settings.enabled:
        logger.debug("dispatch_skip_no_settings", project=str(project_id), event_type=event, enabled=getattr(settings, "enabled", None))
        return

    logger.info("dispatch_checking", project=str(project_id), event_type=event, channels=settings.channels, events=settings.events)
    crawler_id = context.get("crawler_id")
    spider_name = context.get("spider_name")
    entity_type = context.get("entity_type")

    # Evaluate spider-specific independent events
    raw_spider_events = getattr(settings, "spider_events", None) or {}
    has_per_spider_config = isinstance(raw_spider_events, dict) and len(raw_spider_events) > 0

    if entity_type == "run":
        if has_per_spider_config:
            matched_key = None
            for key in raw_spider_events.keys():
                if crawler_id and (str(key) == str(crawler_id)):
                    matched_key = key
                    break
                if spider_name and str(key).lower() == str(spider_name).lower():
                    matched_key = key
                    break

            if not matched_key:
                logger.debug("dispatch_skip_no_spider_match", event_type=event, crawler_id=crawler_id, spider_name=spider_name)
                return

            allowed_events = raw_spider_events.get(matched_key) or []
            if event not in allowed_events:
                logger.debug("dispatch_skip_event_not_in_spider", event_type=event, allowed=allowed_events)
                return
        else:
            if event not in (settings.events or []):
                logger.debug("dispatch_skip_event_not_allowed", event_type=event, allowed=settings.events)
                return
            spider_filter = settings.spiders or []
            if spider_filter:
                matches = False
                if crawler_id and (str(crawler_id) in spider_filter or crawler_id in spider_filter):
                    matches = True
                if spider_name and spider_name in spider_filter:
                    matches = True
                if not matches:
                    logger.debug("dispatch_skip_spider_filtered", event_type=event, crawler_id=crawler_id, spider_name=spider_name)
                    return
    elif entity_type == "deployment":
        matched = False
        if has_per_spider_config and (crawler_id or spider_name):
            for key in raw_spider_events.keys():
                if crawler_id and (str(key) == str(crawler_id)):
                    if event in (raw_spider_events.get(key) or []):
                        matched = True
                    break
                if spider_name and str(key).lower() == str(spider_name).lower():
                    if event in (raw_spider_events.get(key) or []):
                        matched = True
                    break

        if not matched and event in (settings.events or []):
            matched = True

        if not matched:
            logger.debug("dispatch_skip_deployment_not_matched", event_type=event, crawler_id=crawler_id)
            return

    smtp, telegram = load_platform_config(repo)

    # ---- Email ----
    if "email" in (settings.channels or []) and smtp and smtp.get("host"):
        recipients = settings.email_recipients or []
        if not recipients and smtp.get("defaultRecipient"):
            recipients = [smtp["defaultRecipient"]]
        elif not recipients and smtp.get("fromAddress"):
            recipients = [smtp["fromAddress"]]
        elif not recipients and smtp.get("username"):
            recipients = [smtp["username"]]
        if recipients:
            try:
                subject, html = build_email_message(event, context)
                send_email(smtp, recipients, subject, html)
                logger.info("notification_email_sent", event_type=event, project=str(project_id))
            except Exception as e:
                logger.warning("notification_email_failed", event_type=event, error=str(e), exc_info=True)

    # ---- Telegram ----
    if "telegram" in (settings.channels or []) and telegram and telegram.get("botToken"):
        chat_id = telegram.get("chatId")
        if not chat_id and telegram.get("chatIds"):
            chat_id = telegram["chatIds"][0]
        if not chat_id and settings.telegram_chat_ids:
            chat_id = settings.telegram_chat_ids[0]

        if chat_id:
            try:
                text, button_url, button_label = build_telegram_message(event, context)
                reply_markup = None
                if button_url:
                    reply_markup = {"inline_keyboard": [[{"text": button_label, "url": button_url}]]}
                send_telegram(telegram, [str(chat_id)], text, reply_markup=reply_markup)
                logger.info("notification_telegram_sent", event_type=event, project=str(project_id), chat_id=str(chat_id))
            except Exception as e:
                logger.warning("notification_telegram_failed", event_type=event, error=str(e), exc_info=True)
        else:
            logger.warning("dispatch_skip_no_chat_id", event_type=event, project=str(project_id))
    elif "telegram" in (settings.channels or []):
        logger.warning("dispatch_skip_telegram_no_config", event_type=event, project=str(project_id), has_config=telegram is not None)


def notify_run_event(run_id, event: str) -> None:
    """Trigger a notification for a crawl run status change."""
    if not event:
        return

    def _job() -> None:
        try:
            with get_session() as session:
                repo = Repository(session)
                run = repo.get_run(run_id)
                if not run:
                    return

                # Idempotency check: skip if this event was already sent
                notified = getattr(run, "notified_events", None) or []
                if isinstance(notified, str):
                    import json
                    try:
                        notified = json.loads(notified)
                    except Exception:
                        notified = []
                if event in notified:
                    logger.debug("notify_run_event_skip_already_sent", run=str(run_id), event_name=event)
                    return

                crawler_id = run.deployment.crawler_id if run.deployment else None
                public_url = _get_public_url()
                link = f"{public_url}/runs/{run.id}"

                context = {
                    "entity_type": "run",
                    "project_name": run.project.name if run.project else None,
                    "spider_name": run.spider_name,
                    "status_label": _human_status(run.status.value if hasattr(run.status, "value") else str(run.status)),
                    "branch": run.deployment.git_branch if run.deployment else None,
                    "commit": (run.deployment.git_commit or "")[:8] if run.deployment and run.deployment.git_commit else None,
                    "error": run.error,
                    "item_count": run.item_count,
                    "duration": _fmt_duration(run.started_at, run.finished_at),
                    "trigger_type": run.trigger_type,
                    "crawler_id": crawler_id,
                    "timestamp": (run.finished_at or run.started_at or datetime.now(timezone.utc)).isoformat(),
                    "url": link,
                }
                _dispatch(event, run.project_id, context, repo)

                # Mark event as notified
                import json
                new_notified = list(notified) + [event]
                run.notified_events = json.dumps(new_notified)
                session.commit()
        except Exception as e:
            logger.warning("notify_run_event_failed", run=str(run_id), error=str(e), exc_info=True)

    t = threading.Thread(target=_job, name=f"notify-run-{run_id}-{event}")
    t.start()


def notify_deployment_event(deployment_id, event: str) -> None:
    """Trigger a notification for a deployment (build) status change."""
    if not event:
        return

    def _job() -> None:
        try:
            with get_session() as session:
                repo = Repository(session)
                deployment = repo.get_deployment(deployment_id)
                if not deployment:
                    return
                crawler_id = deployment.crawler_id
                spider_name = deployment.crawler.spider_name if deployment.crawler else None
                public_url = _get_public_url()
                link = f"{public_url}/projects/{deployment.project_id}/deployments/{deployment.id}"

                context = {
                    "entity_type": "deployment",
                    "project_name": deployment.project.name if deployment.project else None,
                    "spider_name": spider_name,
                    "status_label": _human_status(deployment.status),
                    "branch": deployment.git_branch,
                    "commit": (deployment.git_commit or "")[:8] if deployment.git_commit else None,
                    "error": deployment.error,
                    "crawler_id": crawler_id,
                    "timestamp": (deployment.build_finished_at or deployment.created_at or datetime.now(timezone.utc)).isoformat(),
                    "url": link,
                }
                _dispatch(event, deployment.project_id, context, repo)
        except Exception as e:
            logger.warning("notify_deployment_event_failed", deployment=str(deployment_id), error=str(e), exc_info=True)

    t = threading.Thread(target=_job, name=f"notify-deploy-{deployment_id}-{event}")
    t.start()
