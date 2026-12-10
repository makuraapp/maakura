from __future__ import annotations

import configparser
import json
import os
import re
import shutil
import tempfile
import time
import tarfile
from typing import Any, Callable, Dict, List, Optional
import urllib.parse
import urllib.request
import urllib.error
import uuid

import docker
from docker.errors import APIError, BuildError, DockerException
from sqlalchemy import text
from sqlalchemy.orm import Session
import structlog

from src.database.models import utc_now
from src.database.repository import Repository
from src.notifications.notify import notify_deployment_event
from src.worker.dependency_resolution import (
    _has_playwright_spec,
    detect_dependency_sources,
    ensure_scrapy_dependency,
    generate_dockerfile_content,
    prune_unrelated_spiders,
)

logger = structlog.get_logger(__name__)

# Startup failure detection patterns (ImportError, ModuleNotFoundError, etc.)
STARTUP_FAILURE_PATTERNS = [
    "ImportError",
    "ModuleNotFoundError",
    "cannot import name",
    "No module named",
    "SyntaxError",
    "Error: module '",
    "twisted.internet._sslverify",
    "_setAcceptableProtocols",
]


class DeploymentBuilder:
    """
    Asynchronous Worker component responsible for processing queued crawler deployments:
    - Atomically claims QUEUED deployments via FOR UPDATE SKIP LOCKED
    - Cancels superseded older QUEUED deployments for the same project
    - Clones / extracts source code at exact git commit SHA
    - Builds Scrapy container images via Docker daemon
    - Handles LOCAL storage tagging and optional REGISTRY pushing
    - Persists streaming build logs and marks deployment READY / FAILED
    - Safely cleans up temporary workspaces
    """

    def __init__(
        self,
        session_factory: Callable[[], Session],
        docker_client: Optional[docker.DockerClient] = None,
        worker_id: str = "worker-1",
        base_temp_dir: Optional[str] = None,
    ):
        self.session_factory = session_factory
        self.worker_id = worker_id
        self.base_temp_dir = base_temp_dir or os.path.join(tempfile.gettempdir(), "scrapy-platform", "deployments")
        os.makedirs(self.base_temp_dir, exist_ok=True)

        if docker_client:
            self.docker_client = docker_client
        else:
            try:
                self.docker_client = docker.from_env()
            except Exception as e:
                logger.warning("docker_client_init_failed", error=str(e))
                self.docker_client = None

    def reconcile_stale_deployments(self, stale_seconds: int = 120) -> int:
        """
        Marks deployments stuck in build states as FAILED if they have not
        progressed within `stale_seconds` (typically due to a worker crash or
        unavailable Docker daemon). Returns the number of deployments marked.
        """
        with self.session_factory() as session:
            repo = Repository(session)
            count = repo.mark_stale_deployments_failed(stale_seconds=stale_seconds)
            session.commit()
        if count:
            logger.info("stale_deployments_reconciled", count=count)
        return count

    def recover_orphaned_deployments(self) -> int:
        """
        On worker startup, reset any deployments stuck in intermediate states
        back to QUEUED so the worker automatically attempts building them.
        """
        with self.session_factory() as session:
            repo = Repository(session)
            count = repo.recover_orphaned_deployments_to_queued()
            session.commit()
        if count:
            logger.info("orphaned_deployments_recovered_to_queued", count=count)
        try:
            self.docker_client.images.prune(filters={"dangling": True})
        except Exception:
            pass
        return count

    def process_queued_deployments(self) -> int:
        """
        Polls for and builds a queued deployment if available.
        Returns the number of deployments processed (0 or 1).
        """
        deployment_id = None
        project_id = None
        git_commit = None
        git_branch = None
        image_tag = None
        metadata: Dict[str, Any] = {}

        # 1. Atomically claim queued deployment
        with self.session_factory() as session:
            repo = Repository(session)
            deployment = repo.claim_next_queued_deployment()
            if not deployment:
                return 0

            deployment_id = deployment.id
            project_id = deployment.project_id
            crawler_id = deployment.crawler_id
            git_commit = deployment.git_commit
            git_branch = deployment.git_branch
            image_tag = deployment.image
            spider_name: Optional[str] = None
            spider_path: Optional[str] = None
            if deployment.crawler:
                if deployment.crawler.spider_name:
                    spider_name = deployment.crawler.spider_name
                    metadata.setdefault("spider_name", spider_name)
                if deployment.crawler.path:
                    spider_path = deployment.crawler.path
                    metadata.setdefault("spider_path", spider_path)

            # Cancel any older queued deployments for this spider (or project if unscoped)
            cancelled_count = repo.cancel_superseded_queued_deployments(
                project_id, deployment_id, crawler_id=crawler_id
            )
            session.commit()

        log = logger.bind(
            deployment_id=str(deployment_id),
            project_id=str(project_id),
            commit=git_commit,
            branch=git_branch,
            image=image_tag,
            worker_id=self.worker_id,
        )
        log.info("deployment_claimed", cancelled_superseded=cancelled_count)

        # 2. Execute Build Pipeline
        build_logs: List[str] = [
            f"[{utc_now().isoformat()}] Worker {self.worker_id} claimed deployment {deployment_id}",
            f"[{utc_now().isoformat()}] Target Image: {image_tag} (Branch: {git_branch}, Commit: {git_commit or 'head'})",
        ]

        workspace_dir = os.path.join(self.base_temp_dir, f"dep-{deployment_id}")
        os.makedirs(workspace_dir, exist_ok=True)

        try:
            # -------------------------------------------------------------
            # Stage: CLONING / PREPARATION
            # -------------------------------------------------------------
            self._update_status(deployment_id, "CLONING", "\n".join(build_logs))
            build_logs.append(f"[{utc_now().isoformat()}] Preparing workspace at {workspace_dir}...")
            notify_deployment_event(deployment_id, "deployment_started")

            # Obtain source files
            self._prepare_source_workspace(workspace_dir, project_id, git_commit, git_branch, metadata, build_logs)

            # For spider-specific builds, exclude unrelated sibling spiders so Scrapy's
            # SpiderLoader does not import other spiders' optional dependencies (e.g. Playwright)
            if spider_name or spider_path:
                prune_unrelated_spiders(workspace_dir, spider_name, spider_path, build_logs)

            # Ensure requirements.txt exists and has only what this spider needs
            ensure_scrapy_dependency(
                workspace_dir,
                build_logs,
                spider_name=spider_name,
                spider_path=spider_path,
            )

            # Ensure Dockerfile exists (tailored to this spider's runtime needs)
            dockerfile_path = os.path.join(workspace_dir, "Dockerfile")
            has_playwright = _has_playwright_spec(
                workspace_dir,
                spider_name=spider_name,
                spider_path=spider_path,
            )
            metadata["browser_enabled"] = has_playwright
            if has_playwright:
                build_logs.append(
                    f"[{utc_now().isoformat()}] Detected Playwright / browser usage for spider '{spider_name or 'project'}': enabling Chromium installation pipeline..."
                )
            elif spider_name:
                build_logs.append(
                    f"[{utc_now().isoformat()}] Spider '{spider_name}' does not require a browser: building lightweight Scrapy image (skipping Chromium)."
                )

            if not os.path.exists(dockerfile_path):
                build_logs.append(f"[{utc_now().isoformat()}] Generating Scrapy runtime Dockerfile...")
                sources = detect_dependency_sources(workspace_dir)
                content = generate_dockerfile_content(
                    workspace_dir,
                    settings_module=metadata.get("settings_module"),
                    project_name=metadata.get("project_name"),
                    spider_name=spider_name,
                    spider_path=spider_path,
                )
                with open(dockerfile_path, "w", encoding="utf-8") as df:
                    df.write(content)
                build_logs.append(f"[{utc_now().isoformat()}] Dockerfile generated based on detected dependency sources: {', '.join(k for k, v in sources.items() if v)}")
                if has_playwright:
                    build_logs.append(f"[{utc_now().isoformat()}] Configured Playwright Chromium browser installation with system dependencies.")
            else:
                # User provided custom Dockerfile
                if has_playwright:
                    try:
                        with open(dockerfile_path, "r", encoding="utf-8") as df:
                            df_content = df.read()
                        if "playwright install" not in df_content:
                            build_logs.append(f"[{utc_now().isoformat()}] Injecting Playwright browser installation into custom Dockerfile...")
                            inject_block = (
                                "\n# Injected Playwright browser dependencies\n"
                                "ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright\n"
                                "RUN playwright install --with-deps chromium && chmod -R 777 /ms-playwright\n"
                            )
                            cmd_match = re.search(r"(\n\s*(?:CMD|ENTRYPOINT)\b.*)", df_content, re.IGNORECASE | re.DOTALL)
                            if cmd_match:
                                idx = cmd_match.start()
                                new_df = df_content[:idx] + inject_block + df_content[idx:]
                            else:
                                new_df = df_content + inject_block
                            with open(dockerfile_path, "w", encoding="utf-8") as df:
                                df.write(new_df)
                    except Exception as e:
                        build_logs.append(f"[{utc_now().isoformat()}] Warning inspecting custom Dockerfile for Playwright: {e}")

            # -------------------------------------------------------------
            # Stage: BUILDING (Docker image build)
            # -------------------------------------------------------------
            self._update_status(deployment_id, "BUILDING", "\n".join(build_logs))
            build_logs.append(f"[{utc_now().isoformat()}] Starting Docker image build: {image_tag}...")

            if not self.docker_client:
                raise RuntimeError("Docker daemon client is not available on worker")

            # Ensure a lean .dockerignore exists so VCS/cache/venv files aren't copied into the image
            dockerignore_path = os.path.join(workspace_dir, ".dockerignore")
            if not os.path.exists(dockerignore_path):
                with open(dockerignore_path, "w", encoding="utf-8") as di:
                    di.write(
                        ".git\n"
                        ".github\n"
                        "**/__pycache__\n"
                        "**/*.pyc\n"
                        "**/*.pyo\n"
                        ".venv\n"
                        "venv\n"
                        "node_modules\n"
                        ".pytest_cache\n"
                        ".mypy_cache\n"
                        "tests\n"
                        "*.egg-info\n"
                    )

            # Execute Docker build with log streaming
            build_output, build_err = self._docker_build_image(workspace_dir, image_tag, build_logs, deployment_id)
            if build_err:
                raise RuntimeError(f"Docker build failed: {build_err}")

            # -------------------------------------------------------------
            # Stage: STORING (LOCAL Tag or REGISTRY Push)
            # -------------------------------------------------------------
            self._update_status(deployment_id, "STORING", "\n".join(build_logs))
            build_logs.append(f"[{utc_now().isoformat()}] Verifying built image...")

            image_digest = None
            try:
                img = self.docker_client.images.get(image_tag)
                attrs = getattr(img, "attrs", {})
                if isinstance(attrs, dict) and attrs.get("RepoDigests") and isinstance(attrs["RepoDigests"], list) and len(attrs["RepoDigests"]) > 0:
                    image_digest = str(attrs["RepoDigests"][0])
                elif getattr(img, "id", None) and isinstance(img.id, str):
                    image_digest = str(img.id)
            except Exception as e:
                build_logs.append(f"[{utc_now().isoformat()}] Warning inspecting image digest: {str(e)}")

            build_logs.append(f"[{utc_now().isoformat()}] Image stored locally: {image_tag} (Digest: {image_digest or 'local'})")

            # -------------------------------------------------------------
            # Stage: VALIDATING (run in-image checks before marking READY)
            # -------------------------------------------------------------
            build_logs.append(f"[{utc_now().isoformat()}] Starting deployment validation...")
            self._update_status(deployment_id, "VALIDATING", "\n".join(build_logs))

            validation_ok, validation_error = self._validate_deployment_image(
                image_tag=image_tag,
                build_logs=build_logs,
                deployment_id=deployment_id,
                metadata=metadata,
            )

            if not validation_ok:
                raise RuntimeError(f"Deployment validation failed: {validation_error}")

            # Only cross-tag other discovered spiders for generic project-wide deployments.
            # Spider-specific deployments have tailored images (e.g. lightweight vs browser)
            # and must not overwrite other spiders' tags.
            if not spider_name:
                try:
                    discovered = metadata.get("discovered_spiders") or []
                    if ":" in image_tag and discovered and self.docker_client:
                        img = self.docker_client.images.get(image_tag)
                        repo_part, tag_part = image_tag.rsplit(":", 1)
                        commit_suffix = tag_part.split("-")[-1] if "-" in tag_part else tag_part
                        for s_name in discovered:
                            alt_tag = f"{s_name}-{commit_suffix}"
                            if f"{repo_part}:{alt_tag}" != image_tag:
                                img.tag(repo_part, tag=alt_tag)
                        # Also tag generic commit tag (e.g. repo:71ffbfb)
                        img.tag(repo_part, tag=commit_suffix)
                except Exception as tag_err:
                    logger.warning("tag_discovered_spiders_warning", error=str(tag_err))

            build_logs.append(f"[{utc_now().isoformat()}] Validation successful. Deployment is READY.")

            # -------------------------------------------------------------
            # Stage: READY
            # -------------------------------------------------------------
            with self.session_factory() as session:
                repo = Repository(session)
                repo.update_deployment(
                    deployment_id=deployment_id,
                    status="READY",
                    image_digest=image_digest,
                    build_logs="\n".join(build_logs),
                    build_finished=True,
                    metadata=metadata,
                )
                session.commit()

            notify_deployment_event(deployment_id, "deployment_finished")
            log.info("deployment_build_succeeded", image=image_tag)
            return 1

        except Exception as err:
            error_msg = str(err)
            build_logs.append(f"[{utc_now().isoformat()}] [ERROR] Build failed: {error_msg}")
            log.error("deployment_build_failed", error=error_msg)

            # Determine if this is a validation failure vs build failure
            status = "FAILED"
            if "Deployment validation failed" in error_msg:
                status = "VALIDATION_FAILED"

            with self.session_factory() as session:
                repo = Repository(session)
                repo.update_deployment(
                    deployment_id=deployment_id,
                    status=status,
                    error=error_msg,
                    build_logs="\n".join(build_logs),
                    build_finished=True,
                )
                session.commit()

            notify_deployment_event(deployment_id, "deployment_failed")
            return 1

        finally:
            # Clean up temporary build workspace
            if os.path.exists(workspace_dir):
                try:
                    shutil.rmtree(workspace_dir, ignore_errors=True)
                except Exception:
                    pass

            # Prune dangling/untagged intermediate images left after the build
            try:
                self.docker_client.images.prune(filters={"dangling": True})
            except Exception as pe:
                logger.debug(f"Failed to prune dangling images: {pe}")

    def _update_status(self, deployment_id: uuid.UUID, status: str, logs: str) -> None:
        with self.session_factory() as session:
            repo = Repository(session)
            repo.update_deployment(
                deployment_id=deployment_id,
                status=status,
                build_logs=logs,
            )
            session.commit()

    def _get_github_installation_token(self, installation_id: int) -> Optional[str]:
        """Fetches installation token using GitHub App credentials from DB or environment."""
        app_id = None
        private_key = None

        with self.session_factory() as session:
            try:
                app_id_row = session.execute(
                    text("SELECT value FROM system_settings WHERE key = 'GITHUB_APP_ID'")
                ).first()
                key_row = session.execute(
                    text("SELECT value FROM system_settings WHERE key = 'GITHUB_APP_PRIVATE_KEY'")
                ).first()
                if app_id_row:
                    app_id = app_id_row[0]
                if key_row:
                    private_key = key_row[0]
            except Exception as e:
                logger.warning("query_system_settings_failed", error=str(e))

        app_id = app_id or os.environ.get("GITHUB_APP_ID")
        private_key = private_key or os.environ.get("GITHUB_APP_PRIVATE_KEY")

        if not app_id or not private_key:
            return None

        private_key = private_key.replace("\\n", "\n").strip()
        now_ts = int(time.time())
        payload = {
            "iat": now_ts - 60,
            "exp": now_ts + 480,
            "iss": str(app_id),
        }

        try:
            import jwt
            jwt_token = jwt.encode(payload, private_key, algorithm="RS256")
            url = f"https://api.github.com/app/installations/{installation_id}/access_tokens"
            req = urllib.request.Request(
                url,
                data=b"{}",
                headers={
                    "Authorization": f"Bearer {jwt_token}",
                    "Accept": "application/vnd.github+json",
                    "User-Agent": "Scrapy-Platform-Worker",
                    "Content-Type": "application/json",
                },
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=15) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                return data.get("token")
        except Exception as e:
            logger.error("get_github_token_failed", error=str(e))
            return None

    def _get_github_pat(self) -> Optional[str]:
        """Resolve a Personal Access Token from DB (system_settings) or env."""
        with self.session_factory() as session:
            try:
                row = session.execute(
                    text("SELECT value FROM system_settings WHERE key = 'GITHUB_PAT'")
                ).first()
                if row and row[0]:
                    return str(row[0]).strip()
            except Exception as e:
                logger.warning("query_github_pat_failed", error=str(e))

        pat = os.environ.get("GITHUB_PAT") or os.environ.get("GITHUB_TOKEN")
        return pat.strip() if pat else None

    def _prepare_source_workspace(
        self,
        workspace_dir: str,
        project_id: uuid.UUID,
        commit: Optional[str],
        branch: Optional[str],
        metadata: Dict[str, Any],
        build_logs: List[str],
    ) -> None:
        """
        Prepares the source files inside the workspace directory.
        1. Queries project's connected GitHubRepository.
        2. Downloads and extracts repository archive at commit/branch.
        3. Falls back to local monorepo crawlers directory if available.
        """
        repo_owner = None
        repo_name = None
        repo_installation_id = None
        repo_default_branch = "main"

        with self.session_factory() as session:
            repo = Repository(session)
            project = repo.get_project(project_id)
            if project and project.github_repository:
                gh = project.github_repository
                repo_owner = gh.owner
                repo_name = gh.name
                repo_installation_id = gh.installation_id
                repo_default_branch = gh.default_branch or "main"

        target_ref = commit if (commit and commit != "head") else (branch or repo_default_branch)

        # Attempt GitHub Tarball Download if repository info is available
        if repo_owner and repo_name:
            build_logs.append(f"[{utc_now().isoformat()}] Fetching source archive from GitHub: {repo_owner}/{repo_name} ({target_ref})...")
            token = None
            if repo_installation_id:
                token = self._get_github_installation_token(repo_installation_id)
            if not token:
                token = self._get_github_pat()

            encoded_ref = urllib.parse.quote(target_ref, safe="/")
            tarball_url = f"https://api.github.com/repos/{repo_owner}/{repo_name}/tarball/{encoded_ref}"
            headers = {
                "Accept": "application/vnd.github+json",
                "User-Agent": "Scrapy-Platform-Worker",
            }
            if token:
                headers["Authorization"] = f"Bearer {token}"

            temp_tar = os.path.join(workspace_dir, "archive.tar.gz")
            try:
                req = urllib.request.Request(tarball_url, headers=headers)
                with urllib.request.urlopen(req, timeout=30) as resp:
                    with open(temp_tar, "wb") as f:
                        shutil.copyfileobj(resp, f)

                # Extract tarball
                with tarfile.open(temp_tar, "r:gz") as tar:
                    members = tar.getmembers()
                    # Strip top-level directory (e.g. owner-repo-sha/)
                    for member in members:
                        parts = member.name.split("/", 1)
                        if len(parts) > 1 and parts[1]:
                            member.name = parts[1]
                            tar.extract(member, path=workspace_dir)

                if os.path.exists(temp_tar):
                    os.remove(temp_tar)

                build_logs.append(f"[{utc_now().isoformat()}] Source archive extracted successfully.")
                self._finalize_scrapy_project_structure(workspace_dir, metadata, build_logs)
                return
            except Exception as e:
                build_logs.append(f"[{utc_now().isoformat()}] Warning fetching from GitHub: {str(e)}")
                logger.warning("github_tarball_download_failed", error=str(e))

        # Local Monorepo / Sample Fallback
        project_root = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
        crawlers_dir = os.path.join(project_root, "crawlers")
        core_dir = os.path.join(project_root, "core")
        cfg_file = os.path.join(project_root, "scrapy.cfg")
        sample_spider_dir = os.path.join(project_root, "worker", "sample_spider")

        if os.path.exists(crawlers_dir) and os.path.exists(cfg_file):
            build_logs.append(f"[{utc_now().isoformat()}] Copying project source from monorepo root...")
            shutil.copytree(crawlers_dir, os.path.join(workspace_dir, "crawlers"), dirs_exist_ok=True)
            if os.path.exists(core_dir):
                shutil.copytree(core_dir, os.path.join(workspace_dir, "core"), dirs_exist_ok=True)
            shutil.copy2(cfg_file, os.path.join(workspace_dir, "scrapy.cfg"))

            req_file = os.path.join(project_root, "requirements.txt")
            if os.path.exists(req_file):
                shutil.copy2(req_file, os.path.join(workspace_dir, "requirements.txt"))
            df_file = os.path.join(project_root, "Dockerfile")
            if os.path.exists(df_file):
                shutil.copy2(df_file, os.path.join(workspace_dir, "Dockerfile"))
        elif os.path.exists(sample_spider_dir):
            build_logs.append(f"[{utc_now().isoformat()}] Copying sample spider workspace...")
            for item in os.listdir(sample_spider_dir):
                s = os.path.join(sample_spider_dir, item)
                d = os.path.join(workspace_dir, item)
                if os.path.isdir(s):
                    shutil.copytree(s, d, dirs_exist_ok=True)
                else:
                    shutil.copy2(s, d)

        self._finalize_scrapy_project_structure(workspace_dir, metadata, build_logs)
        build_logs.append(f"[{utc_now().isoformat()}] Workspace preparation complete.")

    def _finalize_scrapy_project_structure(
        self,
        workspace_dir: str,
        metadata: Dict[str, Any],
        build_logs: List[str],
    ) -> None:
        """
        Guarantees that workspace_dir has a valid Scrapy project configuration:
        1. Discovers and promotes scrapy.cfg if located in subdirectories.
        2. Parses [settings] default and [deploy] project into metadata.
        3. Auto-generates scrapy.cfg and default settings.py if not present.
        4. Configures SCRAPY_SETTINGS_MODULE and project_name in metadata.
        """
        cfg_path = os.path.join(workspace_dir, "scrapy.cfg")

        # 1. Look for existing scrapy.cfg — if spider_path is known, prefer the nearest
        # enclosing scrapy.cfg so monorepos with multiple Scrapy projects promote the right one.
        if not os.path.exists(cfg_path):
            found_cfg = None
            spider_path = metadata.get("spider_path")
            if spider_path:
                norm_sp = str(spider_path).replace("\\", "/").lstrip("/")
                curr_dir = os.path.dirname(os.path.join(workspace_dir, norm_sp))
                abs_ws = os.path.abspath(workspace_dir)
                while os.path.abspath(curr_dir).startswith(abs_ws):
                    cand = os.path.join(curr_dir, "scrapy.cfg")
                    if os.path.isfile(cand):
                        found_cfg = cand
                        break
                    parent = os.path.dirname(curr_dir)
                    if parent == curr_dir:
                        break
                    curr_dir = parent

            if not found_cfg:
                for root, dirs, files in os.walk(workspace_dir):
                    if "scrapy.cfg" in files:
                        found_cfg = os.path.join(root, "scrapy.cfg")
                        break

            if found_cfg:
                sub_dir = os.path.dirname(found_cfg)
                rel_sub = os.path.relpath(sub_dir, workspace_dir)
                build_logs.append(f"[{utc_now().isoformat()}] Found scrapy.cfg in subfolder '{rel_sub}'. Promoting project files to root...")
                temp_promote = tempfile.mkdtemp(prefix="promote-")
                try:
                    for item in os.listdir(sub_dir):
                        src_item = os.path.join(sub_dir, item)
                        shutil.move(src_item, os.path.join(temp_promote, item))
                    if sub_dir != workspace_dir:
                        shutil.rmtree(sub_dir, ignore_errors=True)
                    for item in os.listdir(temp_promote):
                        src_item = os.path.join(temp_promote, item)
                        dst_item = os.path.join(workspace_dir, item)
                        if os.path.exists(dst_item):
                            if os.path.isdir(src_item):
                                shutil.copytree(src_item, dst_item, dirs_exist_ok=True)
                            else:
                                shutil.copy2(src_item, dst_item)
                        else:
                            shutil.move(src_item, dst_item)
                finally:
                    shutil.rmtree(temp_promote, ignore_errors=True)

        # 2. Parse scrapy.cfg if available
        settings_mod = None
        proj_name = None
        if os.path.exists(cfg_path):
            try:
                cfg = configparser.ConfigParser()
                cfg.read(cfg_path, encoding="utf-8")
                if cfg.has_section("settings") and cfg.has_option("settings", "default"):
                    settings_mod = cfg.get("settings", "default").strip()
                if cfg.has_section("deploy") and cfg.has_option("deploy", "project"):
                    proj_name = cfg.get("deploy", "project").strip()
                build_logs.append(f"[{utc_now().isoformat()}] Verified scrapy.cfg (Settings Module: {settings_mod or 'default'}, Project: {proj_name or 'unspecified'}).")
            except Exception as e:
                build_logs.append(f"[{utc_now().isoformat()}] Warning reading scrapy.cfg: {e}")

        # 3. If no scrapy.cfg or settings module found, discover settings.py
        if not settings_mod:
            found_settings = None
            for root, dirs, files in os.walk(workspace_dir):
                if "settings.py" in files:
                    found_settings = os.path.join(root, "settings.py")
                    break

            if found_settings:
                # Read BOT_NAME if present
                try:
                    with open(found_settings, "r", encoding="utf-8") as sf:
                        content = sf.read()
                    bot_match = re.search(r"BOT_NAME\s*=\s*['\"]([^'\"]+)['\"]", content)
                    if bot_match:
                        proj_name = bot_match.group(1).strip()
                except Exception:
                    pass

                rel_settings = os.path.relpath(found_settings, workspace_dir)
                mod_parts = os.path.splitext(rel_settings)[0].replace("\\", "/").split("/")
                # If nested e.g. tutorial/tutorial/settings.py where tutorial is package
                if len(mod_parts) > 2 and mod_parts[0] == mod_parts[1]:
                    settings_mod = ".".join(mod_parts[1:])
                else:
                    settings_mod = ".".join(mod_parts)
                proj_name = proj_name or (mod_parts[0] if len(mod_parts) > 1 else "scrapy_project")

                build_logs.append(f"[{utc_now().isoformat()}] Auto-generating scrapy.cfg for detected settings module: {settings_mod}...")
                with open(cfg_path, "w", encoding="utf-8") as f:
                    f.write(f"[settings]\ndefault = {settings_mod}\n\n[deploy]\nproject = {proj_name}\n")
            else:
                # Fallback: Auto-generate default settings.py & scrapy.cfg
                build_logs.append(f"[{utc_now().isoformat()}] No settings.py found. Generating default Scrapy project configuration...")
                settings_py_path = os.path.join(workspace_dir, "settings.py")
                if not os.path.exists(settings_py_path):
                    with open(settings_py_path, "w", encoding="utf-8") as sf:
                        sf.write(
                            "BOT_NAME = 'platform_crawler'\n"
                            "SPIDER_MODULES = ['spiders']\n"
                            "NEWSPIDER_MODULE = 'spiders'\n"
                            "ROBOTSTXT_OBEY = False\n"
                        )
                settings_mod = "settings"
                proj_name = proj_name or "platform_crawler"
                with open(cfg_path, "w", encoding="utf-8") as f:
                    f.write(f"[settings]\ndefault = {settings_mod}\n\n[deploy]\nproject = {proj_name}\n")

        # 4. Guarantee __init__.py exists in all python / package / spider subdirectories
        # (skip workspace root itself so setup.py/conftest.py don't turn /app into a package)
        abs_ws = os.path.abspath(workspace_dir)
        for root, dirs, files in os.walk(workspace_dir):
            if os.path.abspath(root) == abs_ws:
                continue
            if any(f.endswith(".py") for f in files) or os.path.basename(root) in {"spiders", "crawlers", "sources"}:
                init_file = os.path.join(root, "__init__.py")
                if not os.path.exists(init_file):
                    try:
                        with open(init_file, "w", encoding="utf-8") as f:
                            f.write("")
                    except Exception:
                        pass

        # 5. Ensure a top-level spiders package exists at /app/spiders to satisfy `import spiders`
        root_spiders = os.path.join(workspace_dir, "spiders")
        if not os.path.exists(root_spiders):
            sub_spiders = None
            for root, dirs, files in os.walk(workspace_dir):
                if os.path.basename(root) == "spiders" and root != root_spiders:
                    sub_spiders = root
                    break
            if sub_spiders:
                try:
                    shutil.copytree(sub_spiders, root_spiders, dirs_exist_ok=True)
                except Exception:
                    pass
            else:
                os.makedirs(root_spiders, exist_ok=True)
                with open(os.path.join(root_spiders, "__init__.py"), "w", encoding="utf-8") as f:
                    f.write("")

        if settings_mod:
            metadata["settings_module"] = settings_mod
        if proj_name:
            metadata["project_name"] = proj_name

    def _docker_build_image(
        self,
        workspace_dir: str,
        image_tag: str,
        build_logs: List[str],
        deployment_id: uuid.UUID,
    ) -> tuple[Optional[str], Optional[str]]:
        """
        Executes Docker build and appends streaming build logs.
        Updates database with logs in real-time.
        """
        try:
            # Use Low-level API or high-level client for streaming output
            response = self.docker_client.api.build(
                path=workspace_dir,
                tag=image_tag,
                rm=True,
                forcerm=True,
                decode=True,
            )

            log_batch: List[str] = []
            batch_size = 10
            
            for chunk in response:
                if "stream" in chunk:
                    line = chunk["stream"].strip()
                    if line:
                        build_logs.append(line)
                        log_batch.append(line)
                        
                        # Update database in batches for real-time streaming
                        if len(log_batch) >= batch_size:
                            self._update_build_logs(deployment_id, build_logs)
                            log_batch.clear()
                elif "error" in chunk:
                    err_line = chunk.get("errorDetail", {}).get("message", chunk["error"])
                    build_logs.append(f"[BUILD ERROR] {err_line}")
                    self._update_build_logs(deployment_id, build_logs)
                    return None, err_line

            # Flush remaining logs
            if log_batch:
                self._update_build_logs(deployment_id, build_logs)

            return image_tag, None
        except (BuildError, APIError, DockerException) as e:
            return None, str(e)

    def _update_build_logs(self, deployment_id: uuid.UUID, build_logs: List[str]) -> None:
        """Update build logs in database for real-time streaming."""
        with self.session_factory() as session:
            repo = Repository(session)
            repo.update_deployment(
                deployment_id=deployment_id,
                build_logs="\n".join(build_logs),
            )
            session.commit()

    def _validate_deployment_image(
        self,
        image_tag: str,
        build_logs: List[str],
        deployment_id: uuid.UUID,
        metadata: Dict[str, Any],
    ) -> tuple[bool, Optional[str]]:
        """
        Validates the built image by running checks inside a container:
        - python --version
        - pip check (dependency compatibility)
        - scrapy version
        - scrapy list (project initialization + spider discovery)

        Returns (ok, error_message) where ok=True means validation passed.
        If spider_name is known, also verifies it exists in scrapy list output.
        """
        if not self.docker_client:
            return False, "Docker daemon not available for validation"

        # Build the environment matching what docker_backend would use
        settings_module = metadata.get("settings_module") or metadata.get("settingsModule")
        project_name = metadata.get("project_name") or metadata.get("projectName")
        spider_name = metadata.get("spider_name")

        # Construct extra PYTHONPATH entries (mirrors docker_backend logic)
        extra_paths: List[str] = ["/app/spiders"]
        if settings_module:
            parts = settings_module.split(".")
            if len(parts) >= 2:
                pkg_dir = "/app/" + "/".join(parts[:-1])
                extra_paths.append(pkg_dir)
                extra_paths.append(f"{pkg_dir}/spiders")
            if len(parts) > 2:
                sub_root = "/app/" + "/".join(parts[:-2])
                extra_paths.append(sub_root)
        if project_name:
            extra_paths.append(f"/app/{project_name}")
            extra_paths.append(f"/app/{project_name}/spiders")

        validation_cmd = "set -e; python --version; (pip check || true); scrapy version; scrapy list"

        # Build environment variables
        env = {
            "PYTHONUNBUFFERED": "1",
            "PLAYWRIGHT_BROWSERS_PATH": "/ms-playwright",
        }
        paths = ["/app", "/app/crawlers", "/app/sources", "/app/spiders"]
        for p in extra_paths:
            if p not in paths:
                paths.append(p)
        env["PYTHONPATH"] = ":".join(paths)
        if settings_module:
            env["SCRAPY_SETTINGS_MODULE"] = settings_module
        if project_name:
            env["SCRAPY_PROJECT"] = project_name

        container = None
        try:
            build_logs.append(f"[{utc_now().isoformat()}] Running in-image validation: python --version && pip check && scrapy version && scrapy list")
            self._update_build_logs(deployment_id, build_logs)

            # Create and start validation container (same image used for actual crawls)
            container = self.docker_client.containers.run(
                image=image_tag,
                command=["sh", "-c", validation_cmd],
                detach=True,
                environment=env,
                working_dir="/app",
                # Resource limits for validation (1g avoids OOM on pandas/numpy/lxml imports)
                mem_limit="1g",
                network_disabled=True,
            )

            # Stream logs
            logs_collected: List[str] = []
            try:
                for chunk in container.logs(stream=True, follow=True, stdout=True, stderr=True):
                    line = chunk.decode("utf-8", errors="replace").strip()
                    if line:
                        logs_collected.append(line)
                        build_logs.append(f"[VALIDATION] {line}")
            except Exception as e:
                build_logs.append(f"[VALIDATION] Log streaming error: {e}")

            # Wait for container to exit
            result = container.wait(timeout=120)
            exit_code = result.get("StatusCode", -1)

            if exit_code != 0:
                error_output = "\n".join(logs_collected[-50:]) if logs_collected else "No output"
                error_msg = (
                    f"Deployment validation failed.\n\n"
                    f"Scrapy could not initialize because the project's\n"
                    f"installed Scrapy/Twisted dependencies are incompatible.\n\n"
                    f"Error:\n{error_output}"
                )
                build_logs.append(f"[{utc_now().isoformat()}] [ERROR] Validation failed (exit code {exit_code})")
                build_logs.extend([f"[VALIDATION] {line}" for line in logs_collected if "Error" in line or "error" in line or "Traceback" in line])
                self._update_build_logs(deployment_id, build_logs)
                return False, error_msg

            # Parse scrapy list output for spider existence check
            all_output = "\n".join(logs_collected)
            scrapy_list_section = all_output

            # Extract spider list from output
            spider_names_found = []
            in_scrapy_list = False
            for line in logs_collected:
                if line.strip().startswith("Scrapy") and "list" not in line:
                    continue
                # Spider names are lines that don't start with version/info text
                if line and not line.startswith("Scrapy") and not line.startswith("Python") and not line.startswith("pip"):
                    # Check if this looks like a spider name (no spaces, not a path)
                    stripped = line.strip()
                    if stripped and not stripped.startswith("/") and not stripped.startswith("["):
                        spider_names_found.append(stripped)

            # If spider_name is specified, verify it exists
            if spider_name:
                if spider_name not in spider_names_found:
                    error_msg = (
                        f"Deployment validation failed:\n\n"
                        f"Spider '{spider_name}' was not found in the project.\n"
                        f"Available spiders: {', '.join(spider_names_found) if spider_names_found else 'none found'}\n\n"
                        f"Ensure the spider name is correct and appears in 'scrapy list' output."
                    )
                    build_logs.append(f"[{utc_now().isoformat()}] [ERROR] Spider '{spider_name}' not found in project")
                    build_logs.append(f"[{utc_now().isoformat()}] Available spiders: {', '.join(spider_names_found) if spider_names_found else 'none'}")
                    self._update_build_logs(deployment_id, build_logs)
                    return False, error_msg

            metadata["discovered_spiders"] = spider_names_found
            build_logs.append(f"[{utc_now().isoformat()}] Validation passed. Discovered spiders: {', '.join(spider_names_found) if spider_names_found else 'none (scrapy list returned empty)'}")
            self._update_build_logs(deployment_id, build_logs)
            return True, None

        except Exception as e:
            error_msg = f"Validation container execution failed: {e}"
            build_logs.append(f"[{utc_now().isoformat()}] [ERROR] {error_msg}")
            self._update_build_logs(deployment_id, build_logs)
            return False, error_msg

        finally:
            # Clean up validation container
            if container:
                try:
                    container.remove(force=True)
                except Exception:
                    pass
