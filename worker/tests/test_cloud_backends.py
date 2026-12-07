from __future__ import annotations

import json
import types
import uuid
from unittest.mock import MagicMock, patch

from src.execution.aws_ecs_backend import AwsEcsExecutionBackend
from src.execution.gcp_cloud_run_backend import GcpCloudRunExecutionBackend
from src.execution.remote_bootstrap import (
    build_remote_execution_spec,
    generate_ingest_token,
)


def _make_run_and_deployment():
    run = types.SimpleNamespace(
        id=uuid.uuid4(),
        spider_name="quotes",
        spider_args={"category": "humor"},
        proxy_config={
            "enabled": True,
            "proxies": ["http://u:p@proxy1:8080", "http://u:p@proxy2:8080"],
            "rotationStrategy": "round_robin",
            "bypassDomains": ["localhost"],
        },
        timeout_seconds=600,
        container_id=None,
    )
    deployment = types.SimpleNamespace(
        image="123456789012.dkr.ecr.us-east-1.amazonaws.com/quotes:latest",
        metadata_={"settings_module": "quotes.settings", "project_name": "quotes"},
    )
    return run, deployment


def test_remote_bootstrap_builds_proxy_and_ingest_env():
    run, dep = _make_run_and_deployment()
    cmd, env = build_remote_execution_spec(
        run=run,
        deployment=dep,
        ingest_base_url="https://maakura.example.com",
    )

    assert cmd[0] == "python3"
    assert cmd[1] == "-c"
    assert env["PLATFORM_INGEST_URL"] == f"https://maakura.example.com/api/runs/{run.id}/ingest"
    assert env["PLATFORM_INGEST_TOKEN"] == generate_ingest_token(run.id)
    assert env["HTTP_PROXY"] == "http://u:p@proxy1:8080"
    assert env["NO_PROXY"] == "localhost"
    assert "PLATFORM_PROXY_MODULE_B64" in env
    scrapy_cmd = json.loads(env["PLATFORM_SCRAPY_CMD_JSON"])
    assert scrapy_cmd[:3] == ["scrapy", "crawl", "quotes"]
    assert any("PlatformProxyMiddleware" in arg for arg in scrapy_cmd)


def test_aws_ecs_backend_runs_and_completes():
    run, dep = _make_run_and_deployment()
    target = types.SimpleNamespace(
        id=uuid.uuid4(),
        name="AWS US-East",
        type="aws_ecs",
        config={
            "region": "us-east-1",
            "cluster": "maakura-cluster",
            "taskDefinition": "maakura-crawler:1",
            "containerName": "crawler",
            "subnets": ["subnet-111"],
            "securityGroups": ["sg-222"],
            "assignPublicIp": True,
            "launchType": "FARGATE",
            "ingestBaseUrl": "https://maakura.example.com",
        },
        credentials=None,
    )

    mock_ecs = MagicMock()
    mock_ecs.run_task.return_value = {
        "tasks": [{"taskArn": "arn:aws:ecs:us-east-1:123:task/maakura/abc"}],
        "failures": [],
    }
    mock_ecs.describe_tasks.return_value = {
        "tasks": [
            {
                "lastStatus": "STOPPED",
                "stoppedReason": "Essential container in task exited",
                "containers": [{"name": "crawler", "exitCode": 0}],
            }
        ]
    }

    backend = AwsEcsExecutionBackend(target)
    with patch.object(backend, "_ecs_client", return_value=mock_ecs):
        result = backend.execute_run(run, dep)

    assert result.exit_code == 0
    assert result.error is None
    assert run.container_id == "arn:aws:ecs:us-east-1:123:task/maakura/abc"
    mock_ecs.run_task.assert_called_once()


def test_gcp_cloud_run_backend_runs_and_completes():
    run, dep = _make_run_and_deployment()
    target = types.SimpleNamespace(
        id=uuid.uuid4(),
        name="GCP US-Central",
        type="gcp_cloud_run",
        config={
            "projectId": "my-gcp-proj",
            "region": "us-central1",
            "jobName": "maakura-job",
            "containerName": "crawler",
            "ingestBaseUrl": "https://maakura.example.com",
        },
        credentials=None,
    )

    backend = GcpCloudRunExecutionBackend(target)
    with (
        patch("src.execution.gcp_cloud_run_backend.mint_gcp_access_token", return_value="fake-token"),
        patch.object(
            backend,
            "_request_json",
            side_effect=[
                {"metadata": {"name": "projects/my-gcp-proj/locations/us-central1/jobs/maakura-job/executions/exec-1"}},
                {"completionTime": "2026-12-07T00:00:00Z", "succeededCount": 1, "failedCount": 0},
            ],
        ) as mock_req,
    ):
        result = backend.execute_run(run, dep)

    assert result.exit_code == 0
    assert result.error is None
    assert run.container_id == "projects/my-gcp-proj/locations/us-central1/jobs/maakura-job/executions/exec-1"
    assert mock_req.call_count == 2
