"""Event definitions and metadata for the notification system."""

from typing import Dict

# Map of crawl-run status -> notification event key
RUN_STATUS_EVENT: Dict[str, str] = {
    "RUNNING": "run_started",
    "SUCCEEDED": "run_finished",
    "FAILED": "run_failed",
    "TIMEOUT": "run_timeout",
    "CANCELLED": "run_cancelled",
    "LOST": "run_failed",
    "STARTUP_FAILED": "run_failed",
}

EVENT_META: Dict[str, Dict[str, str]] = {
    "deployment_queued": {
        "title": "Deployment Queued",
        "emoji": "📦",
        "email_color": "#8b5cf6",
        "summary": "A new crawler image build has been queued.",
    },
    "deployment_started": {
        "title": "Deployment Started",
        "emoji": "🚀",
        "email_color": "#2563eb",
        "summary": "A new crawler image build has started.",
    },
    "deployment_finished": {
        "title": "Deployment Succeeded",
        "emoji": "✅",
        "email_color": "#16a34a",
        "summary": "The crawler image build completed successfully.",
    },
    "deployment_failed": {
        "title": "Deployment Failed",
        "emoji": "❌",
        "email_color": "#dc2626",
        "summary": "The crawler image build failed.",
    },
    "run_started": {
        "title": "Crawl Run Started",
        "emoji": "🚀",
        "email_color": "#2563eb",
        "summary": "A spider run has started executing.",
    },
    "run_finished": {
        "title": "Crawl Run Succeeded",
        "emoji": "✅",
        "email_color": "#16a34a",
        "summary": "The spider run completed successfully.",
    },
    "run_failed": {
        "title": "Crawl Run Failed",
        "emoji": "❌",
        "email_color": "#dc2626",
        "summary": "The spider run failed with errors.",
    },
    "run_timeout": {
        "title": "Crawl Run Timed Out",
        "emoji": "⏱️",
        "email_color": "#d97706",
        "summary": "The spider run exceeded its configured timeout.",
    },
    "run_cancelled": {
        "title": "Crawl Run Cancelled",
        "emoji": "🚫",
        "email_color": "#6b7280",
        "summary": "The spider run was cancelled.",
    },
}


def event_meta(event: str) -> Dict[str, str]:
    return EVENT_META.get(
        event,
        {
            "title": event.replace("_", " ").title(),
            "emoji": "🔔",
            "email_color": "#2563eb",
            "summary": "A notification event occurred.",
        },
    )
