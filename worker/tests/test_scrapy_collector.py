import json
from pathlib import Path
from src.scrapy_integration.collector import ScrapyCollector
from src.scrapy_integration.settings import build_scrapy_command, build_environment_variables


def test_build_scrapy_command():
    cmd = build_scrapy_command(
        spider_name="quotes",
        output_items_path="/platform/output/items.jsonl",
        spider_args={"category": "books", "limit": 10},
    )
    assert cmd[0] == "scrapy"
    assert cmd[1] == "crawl"
    assert cmd[2] == "quotes"
    assert "-s" in cmd
    assert "-a" in cmd
    assert "category=books" in cmd
    assert "limit=10" in cmd


def test_build_environment_variables():
    env = build_environment_variables(
        proxy_config={"enabled": True, "url": "http://proxy.example.com:8080"},
        extra_env={"CUSTOM_KEY": "CUSTOM_VAL"},
        settings_module="tutorial.settings",
        project_name="tutorial",
    )
    assert env["HTTP_PROXY"] == "http://proxy.example.com:8080"
    assert env["HTTPS_PROXY"] == "http://proxy.example.com:8080"
    assert env["CUSTOM_KEY"] == "CUSTOM_VAL"
    assert env["SCRAPY_SETTINGS_MODULE"] == "tutorial.settings"
    assert env["SCRAPY_PROJECT"] == "tutorial"
    assert env["PYTHONUNBUFFERED"] == "1"
    assert "/app" in env["PYTHONPATH"]


def test_build_environment_variables_nested_module():
    env = build_environment_variables(
        settings_module="src.crawlers.settings",
    )
    assert env["SCRAPY_SETTINGS_MODULE"] == "src.crawlers.settings"
    assert "/app/src" in env["PYTHONPATH"]


def test_read_items_from_jsonl(tmp_path: Path):
    items_file = tmp_path / "items.jsonl"
    lines = [
        json.dumps({"title": "Quote 1", "author": "Einstein"}),
        json.dumps({"title": "Quote 2", "author": "Feynman"}),
        "INVALID JSON LINE",
        json.dumps({"title": "Quote 3", "author": "Curie"}),
    ]
    items_file.write_text("\n".join(lines), encoding="utf-8")

    items = ScrapyCollector.read_items_from_jsonl(items_file)
    assert len(items) == 3
    assert items[0]["author"] == "Einstein"
    assert items[1]["author"] == "Feynman"
    assert items[2]["author"] == "Curie"


def test_extract_stats_from_logs():
    sample_log = """
    2026-08-28 12:00:00 [scrapy.core.engine] INFO: Closing spider (finished)
    2026-08-28 12:00:01 [scrapy.statscollectors] INFO: Dumping Scrapy stats:
    {'downloader/request_bytes': 1234,
     'downloader/request_count': 5,
     'downloader/response_count': 5,
     'downloader/response_status_count/200': 5,
     'elapsed_time_seconds': 3.14,
     'finish_reason': 'finished',
     'finish_time': datetime.datetime(2026, 8, 28, 12, 0, 1, 123456),
     'item_scraped_count': 10,
     'log_count/INFO': 8,
     'start_time': datetime.datetime(2026, 8, 28, 12, 0, 0, 123456)}
    2026-08-28 12:00:02 [scrapy.core.engine] INFO: Spider closed (finished)
    """
    stats = ScrapyCollector.extract_stats_from_logs(sample_log)
    assert stats["item_scraped_count"] == 10
    assert stats["downloader/request_count"] == 5
    assert stats["finish_reason"] == "finished"
    assert stats["elapsed_time_seconds"] == 3.14
    assert "start_time" in stats
