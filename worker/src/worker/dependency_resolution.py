from __future__ import annotations

import ast
import os
import re
from typing import Dict, List, Optional, Set, Tuple


BASELINE_SCRAPY = "scrapy==2.11.2"
BASELINE_TWISTED = "twisted==24.3.0"

# Additional baseline packages that are always needed
BASELINE_PACKAGES: list[str] = [
    BASELINE_SCRAPY,
    BASELINE_TWISTED,
]

_PLAYWRIGHT_CODE_PATTERNS = (
    "scrapy_playwright",
    "scrapy-playwright",
    "from playwright",
    "import playwright",
    "playwright_page",
    "playwright_include_page",
    "playwright_context",
    "playwright_page_methods",
    "pagemethod",
    '"playwright": true',
    "'playwright': true",
    '"playwright":true',
    "'playwright':true",
)

_PLAYWRIGHT_PKG_NAMES = {"playwright", "scrapy-playwright", "scrapy_playwright"}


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
    """Read requirements.txt if it exists (stripping any UTF-8 BOM)."""
    path = os.path.join(workspace_dir, "requirements.txt")
    if os.path.exists(path):
        with open(path, "r", encoding="utf-8-sig") as f:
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


def _extract_pkg_name(line: str) -> Optional[str]:
    stripped = line.strip()
    if not stripped or stripped.startswith("#") or stripped.startswith("-"):
        return None
    pkg_match = re.match(r"^([a-zA-Z0-9_\-\.]+)", stripped)
    return pkg_match.group(1).lower() if pkg_match else None


def _file_uses_playwright(file_path: str) -> bool:
    try:
        with open(file_path, "r", encoding="utf-8", errors="ignore") as f:
            content = f.read().lower()
        return any(pat in content for pat in _PLAYWRIGHT_CODE_PATTERNS)
    except Exception:
        return False


def _find_spider_file(
    workspace_dir: str,
    spider_name: Optional[str] = None,
    spider_path: Optional[str] = None,
) -> Optional[str]:
    """Locate the target spider's .py file inside workspace_dir."""
    if spider_path:
        norm = spider_path.replace("\\", "/").lstrip("/")
        direct = os.path.join(workspace_dir, norm)
        if os.path.isfile(direct):
            return direct
        # If scrapy.cfg promotion lifted a subdirectory to root, try stripping leading segments
        parts = norm.split("/")
        for i in range(1, len(parts)):
            candidate = os.path.join(workspace_dir, *parts[i:])
            if os.path.isfile(candidate):
                return candidate

    if spider_name:
        pattern = re.compile(
            rf"""\bname\s*=\s*['"]{re.escape(spider_name)}['"]"""
        )
        fallback_match: Optional[str] = None
        for root, _, files in os.walk(workspace_dir):
            for fname in files:
                if not fname.endswith(".py"):
                    continue
                fpath = os.path.join(root, fname)
                try:
                    with open(fpath, "r", encoding="utf-8", errors="ignore") as f:
                        if pattern.search(f.read()):
                            if "spiders" in root.replace("\\", "/").split("/"):
                                return fpath
                            if fallback_match is None:
                                fallback_match = fpath
                except Exception:
                    pass
        if fallback_match:
            return fallback_match

    return None


def _resolve_local_module(workspace_dir: str, current_file: str, module_name: str, level: int = 0) -> Optional[str]:
    """Resolve a Python import to a local .py file inside workspace_dir, if it exists."""
    base_dir = os.path.dirname(current_file)
    if level > 0:
        for _ in range(level - 1):
            base_dir = os.path.dirname(base_dir)
        search_roots = [base_dir]
    else:
        search_roots = [workspace_dir, base_dir]

    rel_parts = [p for p in module_name.split(".") if p] if module_name else []
    for root in search_roots:
        if not rel_parts:
            init_py = os.path.join(root, "__init__.py")
            if os.path.isfile(init_py):
                return init_py
            continue
        py_file = os.path.join(root, *rel_parts) + ".py"
        if os.path.isfile(py_file):
            return py_file
        pkg_init = os.path.join(root, *rel_parts, "__init__.py")
        if os.path.isfile(pkg_init):
            return pkg_init
    return None


def _collect_local_imported_files(workspace_dir: str, entry_file: str) -> Set[str]:
    """Recursively collect local .py files imported by entry_file within workspace_dir."""
    visited: Set[str] = set()
    stack = [os.path.abspath(entry_file)]
    abs_workspace = os.path.abspath(workspace_dir)

    while stack:
        curr = stack.pop()
        if curr in visited or not curr.startswith(abs_workspace):
            continue
        visited.add(curr)
        try:
            with open(curr, "r", encoding="utf-8", errors="ignore") as f:
                tree = ast.parse(f.read(), filename=curr)
        except Exception:
            continue

        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                for alias in node.names:
                    resolved = _resolve_local_module(abs_workspace, curr, alias.name, level=0)
                    if resolved and os.path.abspath(resolved) not in visited:
                        stack.append(os.path.abspath(resolved))
            elif isinstance(node, ast.ImportFrom):
                resolved = _resolve_local_module(
                    abs_workspace, curr, node.module or "", level=node.level or 0
                )
                if resolved and os.path.abspath(resolved) not in visited:
                    stack.append(os.path.abspath(resolved))
    return visited


def _settings_uses_playwright(workspace_dir: str) -> bool:
    """Return True if any Scrapy settings.py globally references scrapy_playwright/playwright."""
    for root, _, files in os.walk(workspace_dir):
        if "settings.py" in files:
            if _file_uses_playwright(os.path.join(root, "settings.py")):
                return True
    return False


def _strip_playwright_from_requirements(workspace_dir: str, build_logs: List[str]) -> bool:
    """Remove unused playwright/scrapy-playwright entries from requirements.txt in the temp build workspace."""
    req_path = os.path.join(workspace_dir, "requirements.txt")
    if not os.path.isfile(req_path):
        return False
    try:
        with open(req_path, "r", encoding="utf-8") as f:
            lines = f.readlines()
        kept: List[str] = []
        removed: List[str] = []
        for line in lines:
            pkg = _extract_pkg_name(line)
            if pkg in _PLAYWRIGHT_PKG_NAMES:
                removed.append(line.strip())
            else:
                kept.append(line)
        if removed:
            with open(req_path, "w", encoding="utf-8") as f:
                f.writelines(kept)
            build_logs.append(
                f"[{__import__('datetime').datetime.now().isoformat()}] "
                f"Spider does not require a browser: skipped unused browser packages ({', '.join(removed)})"
            )
            return True
    except Exception:
        pass
    return False


def _detect_playwright_browser(
    workspace_dir: str,
    spider_name: Optional[str] = None,
    spider_path: Optional[str] = None,
) -> str:
    """Detect PLAYWRIGHT_BROWSER_TYPE ('firefox', 'webkit', or default 'chromium')."""
    files_to_check: List[str] = []
    if spider_name or spider_path:
        spider_file = _find_spider_file(workspace_dir, spider_name=spider_name, spider_path=spider_path)
        if spider_file:
            files_to_check.extend(_collect_local_imported_files(workspace_dir, spider_file))
    for root, _, files in os.walk(workspace_dir):
        if "settings.py" in files:
            files_to_check.append(os.path.join(root, "settings.py"))

    pat = re.compile(r"""PLAYWRIGHT_BROWSER_TYPE['"]?\s*[:=]\s*['"](chromium|firefox|webkit)['"]""", re.IGNORECASE)
    for fp in files_to_check:
        try:
            with open(fp, "r", encoding="utf-8", errors="ignore") as f:
                m = pat.search(f.read())
                if m:
                    return m.group(1).lower()
        except Exception:
            pass
    return "chromium"


def prune_unrelated_spiders(
    workspace_dir: str,
    spider_name: Optional[str],
    spider_path: Optional[str],
    build_logs: List[str],
) -> List[str]:
    """
    For a spider-specific build, remove unrelated sibling spider files from
    `spiders/` directories (including nested subpackages under `spiders/`) in
    the temporary build workspace so Scrapy's SpiderLoader does not import
    other spiders (which may require optional packages like scrapy-playwright
    that this spider does not need).

    Keeps the target spider file, any local modules it imports (via AST), and
    all `__init__.py` files.
    """
    if not spider_name and not spider_path:
        return []

    spider_file = _find_spider_file(
        workspace_dir, spider_name=spider_name, spider_path=spider_path
    )
    if not spider_file:
        return []

    kept_abs = {os.path.abspath(p) for p in _collect_local_imported_files(workspace_dir, spider_file)}
    # Track relative paths under `spiders/` so mirrored top-level `spiders/` keeps the exact same files
    kept_spider_relpaths: Set[str] = set()
    for p in kept_abs:
        norm_p = p.replace("\\", "/")
        idx = norm_p.rfind("/spiders/")
        if idx != -1:
            kept_spider_relpaths.add(norm_p[idx + len("/spiders/"):])

    removed: List[str] = []
    for root, _, files in os.walk(workspace_dir):
        norm_root = root.replace("\\", "/")
        spiders_idx = norm_root.rfind("/spiders")
        if spiders_idx == -1:
            continue
        after_spiders = norm_root[spiders_idx + len("/spiders"):]
        if after_spiders and not after_spiders.startswith("/"):
            continue
        sub_prefix = after_spiders.lstrip("/")

        for fname in files:
            if not fname.endswith(".py") or fname == "__init__.py":
                continue
            fpath = os.path.abspath(os.path.join(root, fname))
            rel_in_spiders = f"{sub_prefix}/{fname}" if sub_prefix else fname
            if fpath in kept_abs or rel_in_spiders in kept_spider_relpaths:
                continue
            try:
                os.remove(fpath)
                removed.append(os.path.relpath(fpath, workspace_dir))
            except Exception:
                pass

    if removed:
        build_logs.append(
            f"[{__import__('datetime').datetime.now().isoformat()}] "
            f"Scoped image to spider '{spider_name or os.path.basename(spider_file)}': "
            f"excluded {len(removed)} unrelated spider file(s) from build context"
        )
    return removed


def ensure_scrapy_dependency(
    workspace_dir: str,
    build_logs: List[str],
    spider_name: Optional[str] = None,
    spider_path: Optional[str] = None,
) -> None:
    """
    Ensures the workspace has a requirements.txt with a pinned compatible Scrapy
    runtime. Respects user-pinned versions; does NOT overwrite existing pins.
    When spider_name/spider_path is provided, scopes browser/Playwright dependencies
    to only what that spider actually requires.
    """
    sources = detect_dependency_sources(workspace_dir)
    needs_playwright = _has_playwright_spec(
        workspace_dir, spider_name=spider_name, spider_path=spider_path
    )

    # Check for a spider-specific requirements file (e.g. requirements-<spider_name>.txt)
    if spider_name and not sources.get("Dockerfile"):
        spider_req_candidates = [
            os.path.join(workspace_dir, f"requirements-{spider_name}.txt"),
            os.path.join(workspace_dir, f"requirements_{spider_name}.txt"),
        ]
        spider_file = _find_spider_file(workspace_dir, spider_name=spider_name, spider_path=spider_path)
        if spider_file:
            spider_req_candidates.append(
                os.path.join(os.path.dirname(spider_file), f"{spider_name}.requirements.txt")
            )
        for cand in spider_req_candidates:
            if os.path.isfile(cand):
                with open(cand, "r", encoding="utf-8") as sf:
                    spider_reqs = sf.read()
                with open(os.path.join(workspace_dir, "requirements.txt"), "w", encoding="utf-8") as rf:
                    rf.write(spider_reqs)
                build_logs.append(
                    f"[{__import__('datetime').datetime.now().isoformat()}] "
                    f"Using spider-specific requirements file: {os.path.relpath(cand, workspace_dir)}"
                )
                break

    # If user provides their own Dockerfile, skip modifying requirements
    # (the user's Dockerfile handles dependency installation)
    if sources.get("Dockerfile"):
        # But if there's no requirements.txt at all, still create a baseline
        # so the user Dockerfile can reference it
        req_path = os.path.join(workspace_dir, "requirements.txt")
        if not os.path.exists(req_path):
            packages = list(BASELINE_PACKAGES)
            if needs_playwright:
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
        if needs_playwright:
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

    # If building a specific spider that does NOT need Playwright and settings.py
    # doesn't globally import scrapy_playwright, strip playwright packages so the
    # image stays small and fast to build.
    if (spider_name or spider_path) and not needs_playwright:
        if not _settings_uses_playwright(workspace_dir):
            _strip_playwright_from_requirements(workspace_dir, build_logs)

    content = _parse_requirements_txt(workspace_dir)
    if content is None:
        return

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
        # Only pin baseline Twisted alongside our baseline Scrapy so we never
        # conflict with a user's newer Scrapy version (e.g. scrapy>=2.12/2.20).
        if not has_twisted:
            additions.append(BASELINE_TWISTED)
            build_logs.append(
                f"[{__import__('datetime').datetime.now().isoformat()}] "
                f"Appended platform baseline Twisted ({BASELINE_TWISTED}) "
                f"to existing requirements.txt"
            )

    # Auto-detect Playwright / scrapy-playwright usage for this spider
    if needs_playwright:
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


def _has_playwright_spec(
    workspace_dir: str,
    spider_name: Optional[str] = None,
    spider_path: Optional[str] = None,
) -> bool:
    """
    Detect if the target spider (or workspace when no spider is specified)
    requires Playwright / browser binaries.

    When spider_name or spider_path is provided and the spider's source file
    can be located, only that spider and its local imported modules are checked
    so non-browser spiders in a multi-spider repo get a lightweight image.
    """
    if spider_name or spider_path:
        spider_file = _find_spider_file(
            workspace_dir, spider_name=spider_name, spider_path=spider_path
        )
        if spider_file:
            related_files = _collect_local_imported_files(workspace_dir, spider_file)
            return any(_file_uses_playwright(fp) for fp in related_files)

    # Fallback: workspace-wide detection (used when building a generic project image
    # or when the specific spider file couldn't be resolved)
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
                    if _file_uses_playwright(os.path.join(root, file)):
                        return True
    except Exception:
        pass

    return False


def _needs_libpq(workspace_dir: str) -> bool:
    """Return True if dependency manifests reference psycopg/psycopg2."""
    for fname in ("requirements.txt", "pyproject.toml", "Pipfile", "setup.py", "setup.cfg"):
        fpath = os.path.join(workspace_dir, fname)
        if os.path.isfile(fpath):
            try:
                with open(fpath, "r", encoding="utf-8", errors="ignore") as f:
                    if "psycopg" in f.read().lower():
                        return True
            except Exception:
                pass
    return False


def generate_dockerfile_content(
    workspace_dir: str,
    settings_module: Optional[str] = None,
    project_name: Optional[str] = None,
    spider_name: Optional[str] = None,
    spider_path: Optional[str] = None,
) -> str:
    """Generate a lean multi-stage Dockerfile tailored to what the target spider actually needs."""
    sources = detect_dependency_sources(workspace_dir)
    has_playwright = _has_playwright_spec(
        workspace_dir, spider_name=spider_name, spider_path=spider_path
    )

    venv_pip = "/opt/venv/bin/pip"
    deps_install_cmd = f"{venv_pip} install --no-cache-dir --no-compile -r requirements.txt"

    # Check for poetry / pipenv / uv / pyproject
    if sources.get("poetry.lock"):
        deps_install_cmd = (
            f"{venv_pip} install --no-cache-dir --no-compile poetry && "
            "/opt/venv/bin/poetry config virtualenvs.create false && "
            "PATH=\"/opt/venv/bin:$PATH\" /opt/venv/bin/poetry install --no-interaction --no-ansi --no-root"
        )
    elif sources.get("Pipfile.lock") and sources.get("Pipfile"):
        deps_install_cmd = (
            f"{venv_pip} install --no-cache-dir --no-compile pipenv && "
            "VIRTUAL_ENV=/opt/venv PATH=\"/opt/venv/bin:$PATH\" /opt/venv/bin/pipenv sync"
        )
    elif sources.get("uv.lock"):
        deps_install_cmd = (
            f"{venv_pip} install --no-cache-dir --no-compile uv && "
            "VIRTUAL_ENV=/opt/venv /opt/venv/bin/uv pip install --no-cache -r pyproject.toml"
        )
    elif sources.get("pyproject.toml"):
        deps_install_cmd = f"{venv_pip} install --no-cache-dir --no-compile -e ."

    extra_paths = ["/app", "/app/crawlers", "/app/sources", "/app/spiders"]
    if settings_module:
        parts = settings_module.split(".")
        if len(parts) >= 2:
            extra_paths.append("/app/" + "/".join(parts[:-1]))
    if project_name:
        proj_path = f"/app/{project_name}"
        if proj_path not in extra_paths:
            extra_paths.append(proj_path)

    pythonpath = ":".join(extra_paths)

    # Copy dependency files based on what's available
    copy_files = []
    for fname in (
        "requirements.txt",
        "pyproject.toml",
        "Pipfile",
        "Pipfile.lock",
        "poetry.lock",
        "uv.lock",
        "setup.py",
        "setup.cfg",
    ):
        if sources.get(fname):
            copy_files.append(fname)

    copy_deps_line = f"COPY {' '.join(copy_files)} ./\n" if copy_files else ""

    venv_cleanup_cmd = (
        "rm -rf /opt/venv/lib/python3.12/site-packages/pip* "
        "/opt/venv/lib/python3.12/site-packages/setuptools* "
        "/opt/venv/lib/python3.12/site-packages/wheel* "
        "/opt/venv/bin/pip* && "
        "find /opt/venv -type d \\( -name test -o -name tests -o -name __pycache__ \\) -exec rm -rf {} + && "
        "find /opt/venv -type f \\( -name '*.pyc' -o -name '*.pyo' -o -name '*.a' -o -name '*.c' -o -name '*.h' \\) -delete && "
        "find /opt/venv -name '*.so*' -type f -exec strip --strip-unneeded {} + 2>/dev/null || true"
    )

    needs_libpq = _needs_libpq(workspace_dir)
    builder_apt = "gcc binutils" + (" libpq-dev" if needs_libpq else "")
    runtime_apt_line = (
        "RUN apt-get update && apt-get install -y --no-install-recommends libpq5 && rm -rf /var/lib/apt/lists/*\n"
        if needs_libpq
        else ""
    )

    dockerfile = (
        "FROM python:3.12-slim AS builder\n"
        "WORKDIR /app\n"
        f"RUN apt-get update && apt-get install -y --no-install-recommends {builder_apt} && rm -rf /var/lib/apt/lists/*\n"
        "RUN python3 -m venv /opt/venv\n"
        f"{copy_deps_line}"
        f"RUN {deps_install_cmd} && {venv_cleanup_cmd}\n"
        "\n"
        "FROM python:3.12-slim\n"
        "WORKDIR /app\n"
        f"{runtime_apt_line}"
        "COPY --from=builder /opt/venv /opt/venv\n"
        'ENV PATH="/opt/venv/bin:$PATH"\n'
    )

    if has_playwright:
        browser = _detect_playwright_browser(
            workspace_dir, spider_name=spider_name, spider_path=spider_path
        )
        dockerfile += (
            "ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright\n"
            f"RUN playwright install --with-deps {browser} && chmod -R 777 /ms-playwright && rm -rf /var/lib/apt/lists/*\n"
        )

    dockerfile += (
        "COPY . .\n"
        "ENV PYTHONUNBUFFERED=1\n"
        "ENV PYTHONDONTWRITEBYTECODE=1\n"
        "ENV MALLOC_ARENA_MAX=2\n"
        f"ENV PYTHONPATH={pythonpath}\n"
    )
    if has_playwright:
        dockerfile += "ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright\n"
    dockerfile += 'CMD ["scrapy", "list"]\n'

    return dockerfile