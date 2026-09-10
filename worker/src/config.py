import uuid
from pathlib import Path
from typing import Dict, Optional
from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        env_nested_delimiter="__",
    )

    # Worker Identity
    worker_id: str = Field(default_factory=lambda: f"worker-{uuid.uuid4().hex[:8]}")

    # Database
    database_url: str = Field(
        default="postgresql+psycopg://postgres:postgres@localhost:5432/scrapy_platform"
    )

    # Filesystem Storage
    data_dir: Path = Field(default=Path("./data"))
    artifact_storage_path: str = Field(default="./data/artifacts")
    crawl_data_dir: str = Field(default="./data/crawls")

    # Concurrency & Scheduling
    max_concurrent_runs: int = Field(default=2, ge=1)
    poll_interval_seconds: float = Field(default=2.0, ge=0.1)
    reconcile_interval_seconds: float = Field(default=30.0, ge=5.0)
    reconciler_grace_period_seconds: int = Field(default=600, ge=60)

    # Execution & Limits Defaults
    default_run_timeout_seconds: int = Field(default=3600, ge=1)
    default_stop_timeout_seconds: int = Field(default=15, ge=1)
    default_cpu_limit: Optional[float] = None
    default_memory_limit: Optional[str] = None  # e.g., "1g", "512m"
    default_pids_limit: Optional[int] = 512

    # Docker API
    docker_host: Optional[str] = None
    docker_tls_verify: bool = False
    docker_cert_path: Optional[str] = None

    # Registry Authentication: Dict mapping registry domain to {username, password, email}
    # e.g. {"ghcr.io": {"username": "...", "password": "..."}}
    registry_credentials: Dict[str, Dict[str, str]] = Field(default_factory=dict)

    # Log Level
    log_level: str = "INFO"

    @property
    def runs_dir(self) -> Path:
        p = self.data_dir / "runs"
        p.mkdir(parents=True, exist_ok=True)
        return p


settings = Settings()
