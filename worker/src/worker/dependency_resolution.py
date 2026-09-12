from __future__ import annotations

import os
import re
from typing import Dict, List, Optional, Tuple


BASELINE_SCRAPY = "scrapy==2.11.2"
BASELINE_TWISTED = "twisted==24.3.0"

# Additional baseline packages that are always needed
BASELINE_PACKAGES: list[str] = [
    BASELINE_SCRAPY,
    BASELINE_TWISTED,
]


def detect_dependency_sources(workspace_dir: str) -> Dict[str, bool]:
    """Detect which dependency specification files exist in the workspace."""
    files = [
        "requirements.txt",
        "pyproject.toml",
        "Pipfile",
        "Pipfile.lock",
        "poetry.lock",
        "uv.lock",
        "setup.py",
        "setup.cfg",
        "Dockerfile",
    ]
    result: Dict[str, bool] = {}
    for f in files:
        result[f] = os.path.exists(os.path.join(workspace_dir, f))
    return result


def _parse_requirements_txt(workspace_dir: str) -> Optional[str]:
    """Read requirements.txt if it exists."""
    path = os.path.join(workspace_dir, "requirements.txt")
    if os.path.exists(path):
        with open(path, "r", encoding="utf-8") as f:
            return f.read()
    return None


def _has_scrapy_spec(content: str) -> bool:
    """Check if requirements.txt content already specifies scrapy or twisted."""
    for line in content.splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("#") or stripped.startswith("-"):
            continue
        # Match package name (before any version specifiers, extras, etc.)
        pkg_match = re.match(r"^([a-zA-Z0-9_\-\.]+)", stripped)
        if pkg_match:
            pkg = pkg_match.group(1).lower()
            if pkg in ("scrapy", "scrapy-framework"):
                return True
    return False


def _has_twisted_spec(content: str) -> bool:
    """Check if requirements.txt content specifies twisted."""
    for line in content.splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("#") or stripped.startswith("-"):
            continue
        pkg_match = re.match(r"^([a-zA-Z0-9_\-\.]+)", stripped)
        if pkg_match:
            pkg = pkg_match.group(1).lower()
            if pkg == "twisted":
                return True
    return False


def ensure_scrapy_dependency(workspace_dir: str, build_logs: List[str]) -> None:
    """
    Ensures the workspace has a requirements.txt with a pinned compatible Scrapy
    runtime. Respects user-pinned versions; does NOT overwrite existing pins.

    Rules:
    - If the user provides a Dockerfile, we do not modify requirements.
    - If requirements.txt exists and pins scrapy, respect it.
    - If requirements.txt exists but does NOT pin scrapy, append platform baseline.
    - If requirements.txt exists but does NOT pin twisted, append platform baseline twisted.
    - If no requirements.txt exists, create one with the platform baseline.
    """
    sources = detect_dependency_sources(workspace_dir)

    # If user provides their own Dockerfile, skip modifying requirements
    # (the user's Dockerfile handles dependency installation)
    if sources.get("Dockerfile"):
        # But if there's no requirements.txt at all, still create a baseline
        # so the user Dockerfile can reference it
        req_path = os.path.join(workspace_dir, "requirements.txt")
        if not os.path.exists(req_path):
            packages = list(BASELINE_PACKAGES)
            if _has_playwright_spec(workspace_dir):
                packages.append("scrapy-playwright")
            with open(req_path, "w", encoding="utf-8") as f:
                f.write("\n".join(packages) + "\n")
            build_logs.append(
                f"[{__import__('datetime').datetime.now().isoformat()}] "
                f"Created baseline requirements.txt (no user requirements found)"
            )
        return

    req_path = os.path.join(workspace_dir, "requirements.txt")

    if not os.path.exists(req_path):
        packages = list(BASELINE_PACKAGES)
        if _has_playwright_spec(workspace_dir):
            packages.append("scrapy-playwright")
            build_logs.append(
                f"[{__import__('datetime').datetime.now().isoformat()}] "
                f"Detected Playwright spider code: added 'scrapy-playwright' to baseline requirements"
            )
        content = "\n".join(packages) + "\n"
        with open(req_path, "w", encoding="utf-8") as f:
            f.write(content)
        build_logs.append(
            f"[{__import__('datetime').datetime.now().isoformat()}] "
            f"Created pinned requirements.txt with platform baseline "
            f"({', '.join(packages)})"
        )
        return

    content = _parse_requirements_txt(workspace_dir)
    if content is None:
        return

    lines = content.splitlines()
    has_scrapy = _has_scrapy_spec(content)
    has_twisted = _has_twisted_spec(content)

    additions: List[str] = []

    if not has_scrapy:
        additions.append(BASELINE_SCRAPY)
        build_logs.append(
            f"[{__import__('datetime').datetime.now().isoformat()}] "
            f"Appended platform baseline Scrapy ({BASELINE_SCRAPY}) "
            f"to existing requirements.txt"
        )

    if not has_twisted:
        additions.append(BASELINE_TWISTED)
        build_logs.append(
            f"[{__import__('datetime').datetime.now().isoformat()}] "
            f"Appended platform baseline Twisted ({BASELINE_TWISTED}) "
            f"to existing requirements.txt"
        )

    # Auto-detect Playwright / scrapy-playwright usage in project
    if _has_playwright_spec(workspace_dir):
        req_content = _parse_requirements_txt(workspace_dir) or ""
        if "playwright" not in req_content.lower():
            additions.append("scrapy-playwright")
            build_logs.append(
                f"[{__import__('datetime').datetime.now().isoformat()}] "
                f"Detected Playwright spider code: appended 'scrapy-playwright' to requirements.txt"
            )

    if additions:
        with open(req_path, "a", encoding="utf-8") as f:
            f.write("\n" + "\n".join(additions) + "\n")

    return


def _has_playwright_spec(workspace_dir: str) -> bool:
    """
    Detect if the workspace requires Playwright or scrapy-playwright.
    Checks:
    1. Dependency files (requirements.txt, pyproject.toml, Pipfile, setup.py, setup.cfg)
    2. Scrapy settings files (settings.py)
    3. Spider source code (*.py files)
    """
    # 1. Check requirements.txt
    req_path = os.path.join(workspace_dir, "requirements.txt")
    if os.path.exists(req_path):
        try:
            with open(req_path, "r", encoding="utf-8", errors="ignore") as f:
                for line in f.read().splitlines():
                    clean = line.strip().lower()
                    if clean and not clean.startswith("#"):
                        if "playwright" in clean or "scrapy-playwright" in clean or "scrapy_playwright" in clean:
                            return True
        except Exception:
            pass

    # 2. Check pyproject.toml
    pyproject_path = os.path.join(workspace_dir, "pyproject.toml")
    if os.path.exists(pyproject_path):
        try:
            with open(pyproject_path, "r", encoding="utf-8", errors="ignore") as f:
                if "playwright" in f.read().lower():
                    return True
        except Exception:
            pass

    # 3. Check other package manifest files
    for fname in ["Pipfile", "setup.py", "setup.cfg"]:
        fpath = os.path.join(workspace_dir, fname)
        if os.path.exists(fpath):
            try:
                with open(fpath, "r", encoding="utf-8", errors="ignore") as f:
                    if "playwright" in f.read().lower():
                        return True
            except Exception:
                pass

    # 4. Deep check: scan settings.py and spider files in workspace
    try:
        for root, _, files in os.walk(workspace_dir):
            for file in files:
                if file.endswith(".py"):
                    file_path = os.path.join(root, file)
                    try:
                        with open(file_path, "r", encoding="utf-8", errors="ignore") as f:
                            content = f.read()
                            if "scrapy_playwright" in content or "from playwright" in content or "import playwright" in content:
                                return True
                    except Exception:
                        pass
    except Exception:
        pass

    return False


def generate_dockerfile_content(
    workspace_dir: str,
    settings_module: Optional[str] = None,
    project_name: Optional[str] = None,
) -> str:
    """Generate a Dockerfile based on detected dependency sources."""
    sources = detect_dependency_sources(workspace_dir)
    has_playwright = _has_playwright_spec(workspace_dir)

    deps_install_cmd = "pip install --no-cache-dir -r requirements.txt"

    # Check for poetry lock file
    if sources.get("poetry.lock"):
        deps_install_cmd = (
            "pip install --no-cache-dir poetry && "
            "poetry config virtualenvs.create false && "
            "poetry install --no-interaction --no-ansi --no-root"
        )
    elif sources.get("Pipfile.lock") and sources.get("Pipfile"):
        deps_install_cmd = (
            "pip install --no-cache-dir pipenv && "
            "pipenv sync --system"
        )
    elif sources.get("uv.lock"):
        deps_install_cmd = (
            "pip install --no-cache-dir uv && "
            "uv pip install --system -r pyproject.toml"
        )
    elif sources.get("pyproject.toml"):
        deps_install_cmd = "pip install --no-cache-dir -e ."

    extra_paths = ["/app", "/app/crawlers", "/app/sources", "/app/spiders"]
    if settings_module:
        parts = settings_module.split(".")
        if len(parts) >= 2:
            extra_paths.append("/app/" + "/".join(parts[:-1]))
    if project_name:
        extra_paths.append(f"/app/{project_name}")

    pythonpath = ":".join(extra_paths)

    dockerfile = (
        "FROM python:3.12-slim\n"
        "WORKDIR /app\n"
        "RUN apt-get update && apt-get install -y --no-install-recommends gcc libpq-dev && rm -rf /var/lib/apt/lists/*\n"
    )

    # Copy dependency files based on what's available
    copy_files = []
    if sources.get("requirements.txt"):
        copy_files.append("requirements.txt")
    if sources.get("pyproject.toml"):
        copy_files.append("pyproject.toml")
    if sources.get("Pipfile"):
        copy_files.append("Pipfile")
    if sources.get("Pipfile.lock"):
        copy_files.append("Pipfile.lock")
    if sources.get("poetry.lock"):
        copy_files.append("poetry.lock")
    if sources.get("uv.lock"):
        copy_files.append("uv.lock")
    if sources.get("setup.py"):
        copy_files.append("setup.py")
    if sources.get("setup.cfg"):
        copy_files.append("setup.cfg")

    if copy_files:
        dockerfile += f"COPY {' '.join(copy_files)} ./\n"
    dockerfile += f"RUN {deps_install_cmd}\n"
    if has_playwright:
        dockerfile += (
            "ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright\n"
            "RUN playwright install --with-deps chromium && chmod -R 777 /ms-playwright\n"
        )
    dockerfile += "COPY . .\n"
    dockerfile += f"ENV PYTHONUNBUFFERED=1\n"
    dockerfile += f"ENV PYTHONPATH={pythonpath}\n"
    if has_playwright:
        dockerfile += "ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright\n"
    dockerfile += 'CMD ["scrapy", "list"]\n'

    return dockerfile