import os
import tempfile
import pytest

from src.worker.dependency_resolution import (
    _has_playwright_spec,
    ensure_scrapy_dependency,
    generate_dockerfile_content,
)
from src.scrapy_integration.settings import build_environment_variables


def test_has_playwright_spec_in_requirements():
    with tempfile.TemporaryDirectory() as tmpdir:
        req_file = os.path.join(tmpdir, "requirements.txt")
        with open(req_file, "w", encoding="utf-8") as f:
            f.write("scrapy==2.11.2\nscrapy-playwright>=0.0.34\n")
        assert _has_playwright_spec(tmpdir) is True


def test_has_playwright_spec_in_spider_code():
    with tempfile.TemporaryDirectory() as tmpdir:
        spiders_dir = os.path.join(tmpdir, "spiders")
        os.makedirs(spiders_dir, exist_ok=True)
        spider_file = os.path.join(spiders_dir, "browser_spider.py")
        with open(spider_file, "w", encoding="utf-8") as f:
            f.write(
                "import scrapy\n"
                "from scrapy_playwright.page import PageMethod\n"
                "class BrowserSpider(scrapy.Spider):\n"
                "    name = 'browser'\n"
            )
        assert _has_playwright_spec(tmpdir) is True


def test_has_no_playwright_spec_standard_spider():
    with tempfile.TemporaryDirectory() as tmpdir:
        spiders_dir = os.path.join(tmpdir, "spiders")
        os.makedirs(spiders_dir, exist_ok=True)
        spider_file = os.path.join(spiders_dir, "quotes_spider.py")
        with open(spider_file, "w", encoding="utf-8") as f:
            f.write(
                "import scrapy\n"
                "class QuotesSpider(scrapy.Spider):\n"
                "    name = 'quotes'\n"
            )
        req_file = os.path.join(tmpdir, "requirements.txt")
        with open(req_file, "w", encoding="utf-8") as f:
            f.write("scrapy==2.11.2\n")
        assert _has_playwright_spec(tmpdir) is False


def test_ensure_scrapy_dependency_appends_playwright():
    with tempfile.TemporaryDirectory() as tmpdir:
        spiders_dir = os.path.join(tmpdir, "spiders")
        os.makedirs(spiders_dir, exist_ok=True)
        with open(os.path.join(spiders_dir, "browser.py"), "w", encoding="utf-8") as f:
            f.write("import scrapy\nfrom scrapy_playwright.page import PageMethod\n")

        logs = []
        ensure_scrapy_dependency(tmpdir, logs)

        req_file = os.path.join(tmpdir, "requirements.txt")
        with open(req_file, "r", encoding="utf-8") as f:
            content = f.read()

        assert "scrapy==" in content
        assert "scrapy-playwright" in content


def test_generate_dockerfile_content_includes_playwright_browsers():
    with tempfile.TemporaryDirectory() as tmpdir:
        with open(os.path.join(tmpdir, "requirements.txt"), "w", encoding="utf-8") as f:
            f.write("scrapy==2.11.2\nscrapy-playwright==0.0.43\n")

        dockerfile = generate_dockerfile_content(tmpdir)
        assert "ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright" in dockerfile
        assert "RUN playwright install --with-deps chromium && chmod -R 777 /ms-playwright" in dockerfile


def test_build_environment_variables_sets_playwright_browsers_path():
    env = build_environment_variables()
    assert env.get("PLAYWRIGHT_BROWSERS_PATH") == "/ms-playwright"
