"""Message formatters for Telegram (HTML parse_mode) and Email (HTML)."""

import html
from datetime import datetime, timezone
from typing import Any, Dict, Optional, Tuple

from .constants import event_meta


def _esc(text: Any) -> str:
    if text is None:
        return ""
    return html.escape(str(text), quote=True)


def _tg_esc(text: Any) -> str:
    """Escape only <, >, & for Telegram HTML. Leaves emoji and UTF-8 intact."""
    if text is None:
        return ""
    return str(text).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def _truncate_error(error: Optional[str], max_lines: int = 8) -> str:
    if not error:
        return ""
    lines = error.strip().splitlines()
    if len(lines) > max_lines:
        lines = lines[-max_lines:]
    return "\n".join(lines).strip()


def _format_timestamp(ts: Optional[str]) -> str:
    if not ts:
        return ""
    try:
        dt = datetime.fromisoformat(ts.replace("Z", "+00:00"))
    except Exception:
        return ""
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")


def _is_started_event(event: str) -> bool:
    return event in ("run_started", "deployment_started", "deployment_queued")


def _is_failure_event(event: str) -> bool:
    return event in ("run_failed", "run_timeout", "run_cancelled", "deployment_failed")


def _build_lines(event: str, ctx: Dict[str, Any]):
    """Return a list of (label, value) rows, tailored to the event type."""
    lines = []
    if ctx.get("project_name"):
        lines.append(("Project", ctx["project_name"]))
    if ctx.get("spider_name"):
        lines.append(("Spider", ctx["spider_name"]))

    # Only show status for non-started events
    if not _is_started_event(event) and ctx.get("status_label"):
        lines.append(("Status", ctx["status_label"]))

    # Version: branch (commit)
    if ctx.get("branch"):
        commit = ctx.get("commit")
        value = f"{ctx['branch']}" + (f" ({commit})" if commit else "")
        lines.append(("Version", value))

    # Items and duration only for finished/failed events
    if not _is_started_event(event):
        if ctx.get("item_count") is not None:
            lines.append(("Items scraped", str(ctx["item_count"])))
        if ctx.get("duration"):
            lines.append(("Duration", ctx["duration"]))

    if ctx.get("trigger_type"):
        lines.append(("Trigger", ctx["trigger_type"]))

    time = _format_timestamp(ctx.get("timestamp"))
    if time:
        lines.append(("Time", time))
    return lines


def is_public_telegram_url(url: Optional[str]) -> bool:
    """Validate if a URL can be used in Telegram inline keyboard buttons.

    Telegram Bot API strictly rejects button URLs pointing to localhost, loopback,
    or non-routable private IP addresses with 'HTTP 400 Bad Request: Wrong HTTP URL'.
    """
    if not url:
        return False
    trimmed = str(url).strip()
    if trimmed.startswith("tg://"):
        return True
    if not (trimmed.startswith("http://") or trimmed.startswith("https://")):
        return False
    try:
        from urllib.parse import urlparse
        import ipaddress

        parsed = urlparse(trimmed)
        hostname = (parsed.hostname or "").lower().strip()
        if not hostname:
            return False
        if hostname in ("localhost", "127.0.0.1", "0.0.0.0", "::1"):
            return False
        if hostname.endswith(".local") or hostname.endswith(".internal") or hostname.endswith(".localhost"):
            return False
        try:
            ip = ipaddress.ip_address(hostname)
            if ip.is_private or ip.is_loopback or ip.is_link_local:
                return False
        except ValueError:
            pass  # It's a standard domain name
        return True
    except Exception:
        return False


def build_telegram_message(event: str, ctx: Dict[str, Any]) -> Tuple[str, Optional[str], str]:
    """Return (message_text, button_url, button_label) for Telegram (HTML parse_mode)."""
    meta = event_meta(event)
    parts: list[str] = [
        f"{meta['emoji']} <b>{_tg_esc(meta['title'])}</b>",
        f"<i>{_tg_esc(meta.get('summary', ''))}</i>",
        "",
    ]

    for label, value in _build_lines(event, ctx):
        parts.append(f"<b>{_tg_esc(label)}:</b> {_tg_esc(value)}")

    if _is_failure_event(event):
        error = _truncate_error(ctx.get("error"))
        if error:
            parts.append("")
            parts.append("<b>Error:</b>")
            parts.append(f"<pre>{_tg_esc(error)}</pre>")

    entity = "run" if ctx.get("entity_type") == "run" else "deployment"
    raw_url = (ctx.get("url") or "").strip()

    if raw_url and is_public_telegram_url(raw_url):
        button_url = raw_url
        button_label = f"View {entity}"
    else:
        button_url = "https://platform.com"
        button_label = f"View {entity} (Url not set)"

    return "\n".join(parts), button_url, button_label


def build_email_message(event: str, ctx: Dict[str, Any]) -> Tuple[str, str]:
    meta = event_meta(event)
    color = meta["email_color"]
    title = meta["title"]
    summary = meta.get("summary", "")

    rows_html = ""
    for label, value in _build_lines(event, ctx):
        rows_html += (
            f'<tr><td style="padding:6px 16px 6px 0;color:#64748b;font-size:13px;'
            f'white-space:nowrap;vertical-align:top;font-weight:500;">{_esc(label)}</td>'
            f'<td style="padding:6px 0;color:#1e293b;font-size:13px;font-weight:600;">{_esc(value)}</td></tr>'
        )

    error_html = ""
    if _is_failure_event(event):
        error = _truncate_error(ctx.get("error"))
        error_html = (
            '<div style="margin-top:18px;padding:12px 14px;background:#fef2f2;'
            'border:1px solid #fecaca;border-radius:8px;">'
            '<div style="font-size:12px;font-weight:700;color:#b91c1c;margin-bottom:6px;'
            'text-transform:uppercase;letter-spacing:0.04em;">Error Details</div>'
            '<pre style="margin:0;white-space:pre-wrap;word-break:break-word;'
            'font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;'
            f'line-height:1.5;color:#7f1d1d;">{_esc(error)}</pre></div>'
        )

    url = ctx.get("url")
    link_html = ""
    if url:
        entity = "Run" if ctx.get("entity_type") == "run" else "Deployment"
        link_html = (
            '<div style="margin-top:22px;">'
            f'<a href="{_esc(url)}" style="display:inline-block;background:{color};'
            'color:#ffffff;text-decoration:none;font-size:13px;font-weight:600;'
            f'padding:10px 20px;border-radius:8px;">View {entity} →</a></div>'
        )

    project = _esc(ctx.get("project_name", "Scrapy Platform"))
    spider = ctx.get("spider_name")
    subject = f"{meta['emoji']} [{project}] {title}" + (f" — {spider}" if spider else "")

    body = f"""<!DOCTYPE html>
<html><body style="margin:0;background:#f1f5f9;padding:28px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;box-shadow:0 1px 3px rgba(15,23,42,0.06);">
    <div style="height:4px;background:{color};"></div>
    <div style="padding:24px 26px;">
      <div style="display:flex;align-items:center;gap:10px;">
        <span style="font-size:22px;line-height:1;">{meta['emoji']}</span>
        <span style="font-size:18px;font-weight:700;color:#1e293b;">{_esc(title)}</span>
      </div>
      <div style="font-size:13px;color:#64748b;margin-top:6px;">{_esc(summary)}</div>
      <div style="font-size:12px;color:#94a3b8;margin-top:2px;">{project}</div>
      <table style="margin-top:18px;border-collapse:collapse;width:100%;">{rows_html}</table>
      {error_html}
      {link_html}
    </div>
    <div style="padding:14px 26px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:11px;color:#94a3b8;">
      Scrapy Platform — automated crawler &amp; deployment notifications
    </div>
  </div>
</body></html>"""

    return subject, body
