import os
from pathlib import Path
import tempfile
import uuid
import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker, Session
from unittest.mock import MagicMock

from src.database.models import Base, Project, Deployment, CrawlRun, RunStatus
from src.database.repository import Repository
from src.queue.postgres_queue import PostgresJobQueue
from src.storage.local import LocalStorageProvider


@pytest.fixture
def temp_data_dir(tmp_path: Path) -> Path:
    runs_dir = tmp_path / "runs"
    runs_dir.mkdir(parents=True, exist_ok=True)
    return tmp_path


@pytest.fixture
def storage_provider(temp_data_dir: Path) -> LocalStorageProvider:
    return LocalStorageProvider(base_dir=temp_data_dir / "runs")


@pytest.fixture
def db_session_factory():
    """SQLite in-memory test database."""
    engine = create_engine("sqlite:///:memory:", echo=False)
    Base.metadata.create_all(bind=engine)
    factory = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
    return factory


@pytest.fixture
def db_session(db_session_factory) -> Session:
    session = db_session_factory()
    try:
        yield session
    finally:
        session.close()


@pytest.fixture
def sample_project(db_session: Session) -> Project:
    repo = Repository(db_session)
    project = repo.create_project(name="test-project", description="Test project for unit tests")
    db_session.commit()
    return project


@pytest.fixture
def sample_deployment(db_session: Session, sample_project: Project) -> Deployment:
    repo = Repository(db_session)
    deployment = repo.create_deployment(
        project_id=sample_project.id,
        image="test-crawler:latest",
        git_commit="abc1234",
    )
    db_session.commit()
    return deployment


@pytest.fixture
def sample_run(db_session: Session, sample_project: Project, sample_deployment: Deployment) -> CrawlRun:
    repo = Repository(db_session)
    run = repo.create_run(
        project_id=sample_project.id,
        deployment_id=sample_deployment.id,
        spider_name="quotes",
        resource_limits={"cpu": 1.0, "memory": "512m"},
    )
    db_session.commit()
    return run


@pytest.fixture
def mock_docker_client():
    client = MagicMock()
    # Mock containers
    mock_container = MagicMock()
    mock_container.id = "mock_container_id_1234567890"
    mock_container.name = "crawler-run-mock"
    mock_container.status = "exited"
    mock_container.attrs = {"State": {"ExitCode": 0, "Error": None}}
    mock_container.labels = {"platform.managed": "true"}
    mock_container.logs.return_value = [b"Mock Scrapy log line 1\n", b"Mock Scrapy log line 2\n"]

    client.containers.create.return_value = mock_container
    client.containers.get.return_value = mock_container
    client.containers.list.return_value = [mock_container]

    # Mock images
    mock_image = MagicMock()
    mock_image.id = "sha256:mockimage123"
    mock_image.attrs = {"RepoDigests": ["test-crawler@sha256:mockimage123"]}
    client.images.get.return_value = mock_image
    client.images.pull.return_value = mock_image

    return client
