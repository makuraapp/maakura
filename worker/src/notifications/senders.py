"""Low-level delivery for Email (SMTP) and Telegram. Pure stdlib, no deps."""

import json
import smtplib
import urllib.error
import urllib.request
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from typing import List, Optional


def send_email(
    smtp: dict,
    recipients: List[str],
    subject: str,
    html_body: str,
    timeout: int = 15,
) -> None:
    """
    Send an HTML email via SMTP. `smtp` is the parsed SMTP_CONFIG blob.
    Raises on failure so callers can log/handle.
    """
    if not recipients:
        raise ValueError("No email recipients provided")

    host = smtp.get("host")
    port = int(smtp.get("port") or 587)
    username = smtp.get("username") or ""
    password = smtp.get("password") or ""
    from_addr = smtp.get("fromAddress") or username
    use_tls = bool(smtp.get("useTls", True))

    if not host or not from_addr:
        raise ValueError("SMTP host and fromAddress are required")

    msg = MIMEMultipart("alternative")
    msg["Subject"] = subject
    msg["From"] = from_addr
    msg["To"] = ", ".join(recipients)
    msg.attach(MIMEText(html_body, "html"))

    if port == 465:
        with smtplib.SMTP_SSL(host, port, timeout=timeout) as server:
            if username and password:
                server.login(username, password)
            server.sendmail(from_addr, recipients, msg.as_string())
    else:
        with smtplib.SMTP(host, port, timeout=timeout) as server:
            server.ehlo()
            if use_tls:
                server.starttls()
                server.ehlo()
            if username and password:
                server.login(username, password)
            server.sendmail(from_addr, recipients, msg.as_string())


def send_telegram(
    telegram: dict,
    chat_ids: List[str],
    text: str,
    timeout: int = 15,
    reply_markup: Optional[dict] = None,
) -> None:
    """
    Send a Telegram message (parse_mode=HTML) to each chat id.
    `telegram` is the parsed TELEGRAM_CONFIG blob.
    If `reply_markup` is provided (e.g. inline_keyboard), it is included.
    """
    bot_token = telegram.get("botToken")
    if not bot_token:
        raise ValueError("Telegram bot token is required")
    if not chat_ids:
        raise ValueError("No Telegram chat ids provided")

    url = f"https://api.telegram.org/bot{bot_token}/sendMessage"

    payload_base: dict = {
        "text": text,
        "parse_mode": "HTML",
        "disable_web_page_preview": True,
    }

    # Support forum/topics message_thread_id
    thread_id = telegram.get("messageThreadId") or telegram.get("message_thread_id")
    if thread_id is not None and str(thread_id).strip():
        val = str(thread_id).strip()
        payload_base["message_thread_id"] = int(val) if val.isdigit() else val

    # Sanitize reply_markup: only keep buttons with valid public URLs (Telegram blocks localhost/private IPs)
    from .formatters import is_public_telegram_url

    sanitized_markup = None
    if reply_markup and "inline_keyboard" in reply_markup:
        valid_rows = []
        for row in reply_markup["inline_keyboard"]:
            valid_btns = [
                btn for btn in row
                if btn.get("url") and is_public_telegram_url(btn["url"])
            ]
            if valid_btns:
                valid_rows.append(valid_btns)
        if valid_rows:
            sanitized_markup = {"inline_keyboard": valid_rows}

    if sanitized_markup:
        payload_base["reply_markup"] = sanitized_markup

    last_error: Optional[Exception] = None
    for chat_id in chat_ids:
        if not chat_id:
            continue
        payload = json.dumps(
            {"chat_id": chat_id, **payload_base},
            ensure_ascii=False,
        ).encode("utf-8")
        request = urllib.request.Request(
            url,
            data=payload,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        try:
            with urllib.request.urlopen(request, timeout=timeout) as resp:
                resp.read()
        except urllib.error.HTTPError as e:
            try:
                body = e.read().decode("utf-8", errors="replace")
                err_msg = f"HTTP Error {e.code}: {e.reason} - {body}"
            except Exception:
                err_msg = f"HTTP Error {e.code}: {e.reason}"
            last_error = RuntimeError(err_msg)
        except Exception as e:  # network errors etc.
            last_error = e
    if last_error:
        raise last_error
