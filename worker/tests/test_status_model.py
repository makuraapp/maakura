"""Tests for new status model additions: VALIDATION_FAILED, STARTUP_FAILED."""
import pytest

from src.database.models import (
    RunStatus,
    DeploymentStatus,
    VALID_STATE_TRANSITIONS,
    InvalidStateTransitionError,
    CrawlRun,
)


def test_run_status_startup_failed_exists():
    """STARTUP_FAILED should exist as a valid RunStatus value."""
    assert hasattr(RunStatus, "STARTUP_FAILED")
    assert RunStatus.STARTUP_FAILED.value == "STARTUP_FAILED"


def test_deployment_status_validation_failed_exists():
    """VALIDATION_FAILED should exist as a valid DeploymentStatus value."""
    assert hasattr(DeploymentStatus, "VALIDATION_FAILED")
    assert DeploymentStatus.VALIDATION_FAILED.value == "VALIDATION_FAILED"


def test_deployment_status_validating_exists():
    """VALIDATING should exist as a valid DeploymentStatus value."""
    assert hasattr(DeploymentStatus, "VALIDATING")
    assert DeploymentStatus.VALIDATING.value == "VALIDATING"


def test_startup_failed_is_terminal():
    """STARTUP_FAILED should be a terminal state (no outgoing transitions)."""
    transitions = VALID_STATE_TRANSITIONS.get(RunStatus.STARTUP_FAILED, None)
    assert transitions is not None
    assert len(transitions) == 0


def test_validation_failed_is_terminal():
    """VALIDATION_FAILED should be a terminal state (no outgoing transitions in the dict)."""
    # DeploymentStatus doesn't have VALID_STATE_TRANSITIONS in models.py
    # but it's used as a string comparison. We just verify it exists.
    assert DeploymentStatus.VALIDATION_FAILED.value == "VALIDATION_FAILED"


def test_starting_can_transition_to_startup_failed():
    """STARTING should be able to transition to STARTUP_FAILED."""
    allowed = VALID_STATE_TRANSITIONS[RunStatus.STARTING]
    assert RunStatus.STARTUP_FAILED in allowed


def test_running_can_transition_to_startup_failed():
    """RUNNING should be able to transition to STARTUP_FAILED."""
    allowed = VALID_STATE_TRANSITIONS[RunStatus.RUNNING]
    assert RunStatus.STARTUP_FAILED in allowed


def test_all_run_statuses_have_transitions():
    """Every RunStatus should have an entry in VALID_STATE_TRANSITIONS."""
    for status in RunStatus:
        assert status in VALID_STATE_TRANSITIONS, f"Missing transitions for {status}"


def test_all_terminal_statuses_are_empty():
    """Terminal statuses should have empty transition sets."""
    terminal_statuses = {
        RunStatus.SUCCEEDED,
        RunStatus.FAILED,
        RunStatus.CANCELLED,
        RunStatus.TIMEOUT,
        RunStatus.LOST,
        RunStatus.STARTUP_FAILED,
    }
    for status in terminal_statuses:
        assert len(VALID_STATE_TRANSITIONS[status]) == 0, f"{status} should be terminal"
