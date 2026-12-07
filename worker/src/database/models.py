from __future__ import annotations

import enum
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from sqlalchemy import (
    BigInteger,
    Boolean,
    DateTime,
    Enum,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.types import JSON
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class Base(DeclarativeBase):
    pass


class RunStatus(str, enum.Enum):
    QUEUED = "QUEUED"
    STARTING = "STARTING"
    RUNNING = "RUNNING"
    SUCCEEDED = "SUCCEEDED"
    FAILED = "FAILED"
    CANCELLED = "CANCELLED"
    TIMEOUT = "TIMEOUT"
    LOST = "LOST"
    STARTUP_FAILED = "STARTUP_FAILED"


VALID_STATE_TRANSITIONS: Dict[RunStatus, set[RunStatus]] = {
    RunStatus.QUEUED: {RunStatus.STARTING, RunStatus.CANCELLED},
    RunStatus.STARTING: {
        RunStatus.RUNNING,
        RunStatus.FAILED,
        RunStatus.STARTUP_FAILED,
        RunStatus.CANCELLED,
        RunStatus.LOST,
        RunStatus.QUEUED,
    },
    RunStatus.RUNNING: {
        RunStatus.SUCCEEDED,
        RunStatus.FAILED,
        RunStatus.STARTUP_FAILED,
        RunStatus.CANCELLED,
        RunStatus.TIMEOUT,
        RunStatus.LOST,
        RunStatus.QUEUED,
    },
    RunStatus.SUCCEEDED: set(),
    RunStatus.FAILED: set(),
    RunStatus.CANCELLED: set(),
    RunStatus.TIMEOUT: set(),
    RunStatus.LOST: set(),
    RunStatus.STARTUP_FAILED: set(),
}


class InvalidStateTransitionError(Exception):
    def __init__(self, current: RunStatus, target: RunStatus):
        super().__init__(f"Invalid state transition from {current} to {target}")
        self.current = current
        self.target = target


class SystemSetting(Base):
    __tablename__ = "system_settings"

    key: Mapped[str] = mapped_column(String(255), primary_key=True)
    value: Mapped[str] = mapped_column(Text, nullable=False)
    is_secret: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False
    )


class GitHubInstallation(Base):
    __tablename__ = "github_installations"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    installation_id: Mapped[int] = mapped_column(BigInteger, unique=True, nullable=False, index=True)
    account_login: Mapped[str] = mapped_column(String(255), nullable=False)
    account_type: Mapped[str] = mapped_column(String(64), nullable=False)
    account_avatar_url: Mapped[Optional[str]] = mapped_column(String(1024), nullable=True)
    repository_selection: Mapped[str] = mapped_column(String(64), default="selected", nullable=False)
    permissions: Mapped[Dict[str, Any]] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"), default=dict, nullable=False
    )
    events: Mapped[List[str]] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"), default=list, nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False
    )


class GitHubRepository(Base):
    __tablename__ = "github_repositories"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    github_id: Mapped[Optional[int]] = mapped_column(BigInteger, unique=True, nullable=True, index=True)
    installation_id: Mapped[Optional[int]] = mapped_column(BigInteger, nullable=True)
    owner: Mapped[str] = mapped_column(String(255), nullable=False)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    full_name: Mapped[str] = mapped_column(String(512), nullable=False)
    private: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    default_branch: Mapped[str] = mapped_column(String(128), default="main", nullable=False)
    html_url: Mapped[Optional[str]] = mapped_column(String(1024), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False
    )

    projects: Mapped[List[Project]] = relationship(
        "Project", back_populates="github_repository"
    )


class Storage(Base):
    __tablename__ = "storages"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    project_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True
    )
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    type: Mapped[str] = mapped_column(String(64), nullable=False)  # "postgres" | "filesystem" | "s3"
    config: Mapped[Dict[str, Any]] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"), default=dict, nullable=False
    )
    credentials: Mapped[Optional[Dict[str, Any]]] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"), nullable=True
    )
    enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    is_default: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False
    )

    project: Mapped[Project] = relationship("Project", foreign_keys=[project_id], back_populates="storages")
    crawl_runs: Mapped[List[CrawlRun]] = relationship("CrawlRun", back_populates="storage")


class CrawlSchedule(Base):
    __tablename__ = "crawl_schedules"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    project_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True
    )
    spider_name: Mapped[str] = mapped_column(String(255), nullable=False)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    cron: Mapped[str] = mapped_column(String(128), nullable=False)
    timezone: Mapped[str] = mapped_column(String(64), default="UTC", nullable=False)
    spider_args: Mapped[Dict[str, Any]] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"), default=dict, nullable=False
    )
    max_retries: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    timeout_seconds: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    misfire_policy: Mapped[str] = mapped_column(String(32), default="RUN_ONCE", nullable=False)
    enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    proxy_profile_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        ForeignKey("proxy_profiles.id", ondelete="SET NULL"), nullable=True
    )
    compute_target_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        ForeignKey("compute_targets.id", ondelete="SET NULL"), nullable=True
    )
    last_run_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    next_run_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False
    )

    project: Mapped[Project] = relationship("Project", back_populates="schedules")
    runs: Mapped[List[CrawlRun]] = relationship("CrawlRun", back_populates="schedule")

    __table_args__ = (
        Index("idx_crawl_schedules_due", "enabled", "next_run_at"),
    )


class Project(Base):
    __tablename__ = "projects"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    name: Mapped[str] = mapped_column(String(255), nullable=False, unique=True, index=True)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    github_repository_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        ForeignKey("github_repositories.id", ondelete="SET NULL"), nullable=True, index=True
    )
    provider: Mapped[str] = mapped_column(String(64), default="github", nullable=False)
    zyte_project_id: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    branch: Mapped[str] = mapped_column(String(128), default="main", nullable=False)
    auto_deploy: Mapped[bool] = mapped_column(default=True, nullable=False)
    default_storage_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        ForeignKey("storages.id", ondelete="SET NULL"), nullable=True
    )
    repository_url: Mapped[Optional[str]] = mapped_column(String(1024), nullable=True)
    repository_provider: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    repository_owner: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    repository_name: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    deploy_token_hash: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    deploy_token_prefix: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    deploy_token_created_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False
    )

    github_repository: Mapped[Optional[GitHubRepository]] = relationship(
        "GitHubRepository", back_populates="projects"
    )
    crawlers: Mapped[List[Crawler]] = relationship(
        "Crawler", back_populates="project", cascade="all, delete-orphan"
    )
    deployments: Mapped[List[Deployment]] = relationship(
        "Deployment", back_populates="project", cascade="all, delete-orphan"
    )
    storages: Mapped[List[Storage]] = relationship(
        "Storage", foreign_keys=[Storage.project_id], back_populates="project", cascade="all, delete-orphan"
    )
    schedules: Mapped[List[CrawlSchedule]] = relationship(
        "CrawlSchedule", back_populates="project", cascade="all, delete-orphan"
    )
    runs: Mapped[List[CrawlRun]] = relationship(
        "CrawlRun", back_populates="project", cascade="all, delete-orphan"
    )


class Crawler(Base):
    __tablename__ = "crawlers"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    project_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True
    )
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    spider_name: Mapped[str] = mapped_column(String(255), nullable=False)
    path: Mapped[str] = mapped_column(String(1024), nullable=False)
    enabled: Mapped[bool] = mapped_column(default=True, nullable=False)
    spider_args: Mapped[Dict[str, Any]] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"), default=dict, nullable=False
    )
    telemetry_config: Mapped[Dict[str, Any]] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"), default=dict, nullable=False
    )
    default_proxy_profile_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        ForeignKey("proxy_profiles.id", ondelete="SET NULL"), nullable=True
    )
    default_compute_target_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        ForeignKey("compute_targets.id", ondelete="SET NULL"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False
    )

    project: Mapped[Project] = relationship("Project", back_populates="crawlers")
    deployments: Mapped[List[Deployment]] = relationship(
        "Deployment", back_populates="crawler"
    )


class ProxyProfile(Base):
    __tablename__ = "proxy_profiles"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    name: Mapped[str] = mapped_column(String(255), nullable=False, unique=True)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    proxies: Mapped[List[Any]] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"), default=list, nullable=False
    )
    rotation_strategy: Mapped[str] = mapped_column(String(32), default="round_robin", nullable=False)
    bypass_domains: Mapped[List[str]] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"), default=list, nullable=False
    )
    rotate_on_status: Mapped[List[int]] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"), default=lambda: [403, 429, 503], nullable=False
    )
    enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    is_default: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False
    )


class ComputeTarget(Base):
    __tablename__ = "compute_targets"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    name: Mapped[str] = mapped_column(String(255), nullable=False, unique=True)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    type: Mapped[str] = mapped_column(String(32), nullable=False)  # aws_ecs | gcp_cloud_run
    config: Mapped[Dict[str, Any]] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"), default=dict, nullable=False
    )
    credentials: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False
    )


class ProjectNotification(Base):
    __tablename__ = "project_notifications"

    project_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), primary_key=True
    )
    enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    channels: Mapped[List[str]] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"), default=list, nullable=False
    )
    events: Mapped[List[str]] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"), default=list, nullable=False
    )
    spiders: Mapped[List[str]] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"), default=list, nullable=False
    )
    email_recipients: Mapped[List[str]] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"), default=list, nullable=False
    )
    telegram_chat_ids: Mapped[List[str]] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"), default=list, nullable=False
    )
    spider_events: Mapped[Dict[str, Any]] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"), default=dict, nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False
    )

    project: Mapped[Project] = relationship("Project")


class DeploymentStatus(str, enum.Enum):
    QUEUED = "QUEUED"
    CLONING = "CLONING"
    BUILDING = "BUILDING"
    STORING = "STORING"
    VALIDATING = "VALIDATING"
    READY = "READY"
    FAILED = "FAILED"
    VALIDATION_FAILED = "VALIDATION_FAILED"
    CANCELLED = "CANCELLED"


class Deployment(Base):
    __tablename__ = "deployments"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    project_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True
    )
    crawler_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        ForeignKey("crawlers.id", ondelete="SET NULL"), nullable=True, index=True
    )
    image: Mapped[str] = mapped_column(String(1024), nullable=False)
    image_digest: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    git_commit: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    git_branch: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    version: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    status: Mapped[str] = mapped_column(String(64), default=DeploymentStatus.READY.value, nullable=False, index=True)
    build_logs: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    error: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    metadata_: Mapped[Dict[str, Any]] = mapped_column(
        "metadata", JSON().with_variant(JSONB, "postgresql"), default=dict, nullable=False
    )
    build_started_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    build_finished_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False
    )

    project: Mapped[Project] = relationship("Project", back_populates="deployments")
    crawler: Mapped[Optional[Crawler]] = relationship("Crawler", back_populates="deployments")
    runs: Mapped[List[CrawlRun]] = relationship(
        "CrawlRun", back_populates="deployment", cascade="all, delete-orphan"
    )


class CrawlRun(Base):
    __tablename__ = "crawl_runs"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    project_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True
    )
    deployment_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        ForeignKey("deployments.id", ondelete="CASCADE"), nullable=True, index=True
    )
    storage_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        ForeignKey("storages.id", ondelete="SET NULL"), nullable=True, index=True
    )
    schedule_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        ForeignKey("crawl_schedules.id", ondelete="SET NULL"), nullable=True, index=True
    )
    trigger_type: Mapped[str] = mapped_column(String(32), default="MANUAL", nullable=False)
    provider: Mapped[str] = mapped_column(String(64), default="docker", nullable=False)
    external_job_id: Mapped[Optional[str]] = mapped_column(String(255), nullable=True, index=True)
    spider_name: Mapped[str] = mapped_column(String(255), nullable=False)

    status: Mapped[RunStatus] = mapped_column(
        Enum(RunStatus, name="crawl_run_status_enum", native_enum=False),
        default=RunStatus.QUEUED,
        nullable=False,
        index=True,
    )
    container_id: Mapped[Optional[str]] = mapped_column(String(128), nullable=True, index=True)
    worker_id: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)

    started_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    finished_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)

    exit_code: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    error: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    retry_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    max_retries: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    timeout_seconds: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)

    # Output Metadata
    output_format: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    output_location: Mapped[Optional[str]] = mapped_column(String(1024), nullable=True)
    output_size_bytes: Mapped[Optional[int]] = mapped_column(BigInteger, nullable=True)
    item_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)

    # JSON configurations (Postgres JSONB compatible or SQLite JSON compatible)
    resource_limits: Mapped[Dict[str, Any]] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"), default=dict, nullable=False
    )
    proxy_profile_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        ForeignKey("proxy_profiles.id", ondelete="SET NULL"), nullable=True
    )
    compute_target_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        ForeignKey("compute_targets.id", ondelete="SET NULL"), nullable=True
    )
    proxy_config: Mapped[Optional[Dict[str, Any]]] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"), nullable=True
    )
    spider_args: Mapped[Dict[str, Any]] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"), default=dict, nullable=False
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False, index=True
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False
    )
    notified_events: Mapped[Optional[str]] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"), nullable=True, default="[]"
    )

    project: Mapped[Project] = relationship("Project", back_populates="runs")
    deployment: Mapped[Optional[Deployment]] = relationship("Deployment", back_populates="runs")
    storage: Mapped[Optional[Storage]] = relationship("Storage", back_populates="crawl_runs")
    schedule: Mapped[Optional[CrawlSchedule]] = relationship("CrawlSchedule", back_populates="runs")
    items: Mapped[List[CrawlItem]] = relationship(
        "CrawlItem", back_populates="run", cascade="all, delete-orphan"
    )
    stats: Mapped[Optional[CrawlStat]] = relationship(
        "CrawlStat", back_populates="run", uselist=False, cascade="all, delete-orphan"
    )
    logs: Mapped[List[CrawlLog]] = relationship(
        "CrawlLog", back_populates="run", cascade="all, delete-orphan"
    )
    requests: Mapped[List[CrawlRequest]] = relationship(
        "CrawlRequest", back_populates="run", cascade="all, delete-orphan"
    )

    def transition_to(self, target: RunStatus) -> None:
        allowed = VALID_STATE_TRANSITIONS.get(self.status, set())
        if target not in allowed and target != self.status:
            raise InvalidStateTransitionError(self.status, target)
        self.status = target


class CrawlItem(Base):
    __tablename__ = "crawl_items"

    id: Mapped[int] = mapped_column(
        BigInteger().with_variant(Integer, "sqlite"), primary_key=True, autoincrement=True
    )
    run_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("crawl_runs.id", ondelete="CASCADE"), nullable=False, index=True
    )
    item: Mapped[Dict[str, Any]] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"), nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )

    run: Mapped[CrawlRun] = relationship("CrawlRun", back_populates="items")

    __table_args__ = (
        Index("idx_crawl_items_run_id_id", "run_id", "id"),
    )


class CrawlStat(Base):
    __tablename__ = "crawl_stats"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    run_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("crawl_runs.id", ondelete="CASCADE"), nullable=False, unique=True, index=True
    )
    stats: Mapped[Dict[str, Any]] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"), default=dict, nullable=False
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False
    )

    run: Mapped[CrawlRun] = relationship("CrawlRun", back_populates="stats")


class CrawlLog(Base):
    __tablename__ = "crawl_logs"

    id: Mapped[int] = mapped_column(
        BigInteger().with_variant(Integer, "sqlite"), primary_key=True, autoincrement=True
    )
    run_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("crawl_runs.id", ondelete="CASCADE"), nullable=False, index=True
    )
    stream: Mapped[str] = mapped_column(String(32), default="stdout", nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    timestamp: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )

    run: Mapped[CrawlRun] = relationship("CrawlRun", back_populates="logs")


class CrawlRequest(Base):
    __tablename__ = "crawl_requests"

    id: Mapped[int] = mapped_column(
        BigInteger().with_variant(Integer, "sqlite"), primary_key=True, autoincrement=True
    )
    run_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("crawl_runs.id", ondelete="CASCADE"), nullable=False, index=True
    )
    url: Mapped[str] = mapped_column(Text, nullable=False)
    method: Mapped[str] = mapped_column(String(16), default="GET", nullable=False)
    status: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    status_text: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    duration_ms: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    request_headers: Mapped[Optional[Dict[str, Any]]] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"), nullable=True
    )
    request_params: Mapped[Optional[Dict[str, Any]]] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"), nullable=True
    )
    request_payload: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    request_cookies: Mapped[Optional[Dict[str, Any]]] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"), nullable=True
    )
    response_headers: Mapped[Optional[Dict[str, Any]]] = mapped_column(
        JSON().with_variant(JSONB, "postgresql"), nullable=True
    )
    response_size: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    response_preview: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    error: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utc_now, nullable=False
    )

    run: Mapped[CrawlRun] = relationship("CrawlRun", back_populates="requests")

    __table_args__ = (
        Index("idx_crawl_requests_run_id_id", "run_id", "id"),
    )

