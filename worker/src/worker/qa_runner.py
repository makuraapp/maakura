"""
QA Runner — executes QA rules against completed crawl runs.

Runs asynchronously after crawl completion. Reads items from crawl_items
in batches, evaluates rules, and stores aggregate results.
"""

import re
import structlog
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Callable
from dataclasses import dataclass, field

from sqlalchemy import text
from sqlalchemy.orm import Session

log = structlog.get_logger(__name__)

MAX_FAILURE_SAMPLES = 10
MAX_REGEX_LENGTH = 500
REGEX_TIMEOUT_SECONDS = 1
BATCH_SIZE = 500


@dataclass
class QaFailureSample:
    item_id: int
    field_path: str = ""
    message: str = ""


@dataclass
class QaRuleResult:
    rule_id: str
    rule_name: str
    rule_operator: str
    rule_severity: str
    status: str  # PASSED | FAILED | ERROR
    checked_count: int = 0
    passed_count: int = 0
    failed_count: int = 0
    failure_samples: List[QaFailureSample] = field(default_factory=list)


def get_nested_value(obj: Dict[str, Any], path: str) -> Any:
    if not path:
        return None
    parts = path.split(".")
    current = obj
    for part in parts:
        if current is None or not isinstance(current, dict):
            return None
        current = current.get(part)
    return current


def value_exists(val: Any) -> bool:
    return val is not None


def value_empty(val: Any) -> bool:
    if val is None:
        return True
    if isinstance(val, str):
        return val.strip() == ""
    if isinstance(val, (list, dict)):
        return len(val) == 0
    return False


def to_number(val: Any) -> Optional[float]:
    if isinstance(val, (int, float)):
        return float(val)
    if isinstance(val, str):
        try:
            return float(val.strip())
        except (ValueError, TypeError):
            return None
    return None


def safe_regex_match(pattern: str, value: str) -> bool:
    if len(pattern) > MAX_REGEX_LENGTH:
        return False
    try:
        return bool(re.search(pattern, value, re.IGNORECASE))
    except re.error:
        return False


def evaluate_single(operator: str, config: Dict[str, Any], val: Any, item: Dict[str, Any]) -> bool:
    """Evaluate a single operator against a value."""
    try:
        if operator == "exists":
            return value_exists(val)
        elif operator == "not_exists":
            return not value_exists(val)
        elif operator == "empty":
            return value_empty(val)
        elif operator == "not_empty":
            return not value_empty(val)
        elif operator == "null":
            return val is None
        elif operator == "not_null":
            return val is not None

        elif operator == "is_string":
            return isinstance(val, str)
        elif operator == "is_number":
            return to_number(val) is not None
        elif operator == "is_integer":
            n = to_number(val)
            return n is not None and n == int(n)
        elif operator == "is_boolean":
            if isinstance(val, bool):
                return True
            if isinstance(val, str):
                return val.lower() in ("true", "false", "1", "0", "yes", "no")
            return False
        elif operator == "is_date":
            if isinstance(val, str):
                try:
                    datetime.fromisoformat(val.replace("Z", "+00:00"))
                    return True
                except (ValueError, TypeError):
                    return False
            return False
        elif operator == "is_url":
            if isinstance(val, str):
                return val.startswith("http://") or val.startswith("https://")
            return False
        elif operator == "is_email":
            if isinstance(val, str):
                return bool(re.match(r"^[^\s@]+@[^\s@]+\.[^\s@]+$", val))
            return False
        elif operator == "is_array":
            return isinstance(val, list)
        elif operator == "is_object":
            return isinstance(val, dict)

        elif operator in ("eq", "neq", "gt", "gte", "lt", "lte", "between"):
            n = to_number(val)
            if n is None:
                return False
            target = to_number(config.get("min"))
            if target is None:
                return False
            if operator == "eq":
                return n == target
            elif operator == "neq":
                return n != target
            elif operator == "gt":
                return n > target
            elif operator == "gte":
                return n >= target
            elif operator == "lt":
                return n < target
            elif operator == "lte":
                return n <= target
            elif operator == "between":
                max_val = to_number(config.get("max"))
                if max_val is None:
                    return False
                return target <= n <= max_val

        elif operator == "equals":
            return str(val) == str(config.get("values", [""])[0]) if config.get("values") else False
        elif operator == "contains":
            return str(config.get("values", [""])[0]) in str(val) if config.get("values") and isinstance(val, str) else False
        elif operator == "starts_with":
            return str(val).startswith(str(config.get("values", [""])[0])) if isinstance(val, str) and config.get("values") else False
        elif operator == "ends_with":
            return str(val).endswith(str(config.get("values", [""])[0])) if isinstance(val, str) and config.get("values") else False
        elif operator == "min_length":
            return isinstance(val, str) and len(val) >= int(config.get("length", 0))
        elif operator == "max_length":
            return isinstance(val, str) and len(val) <= int(config.get("length", 0))
        elif operator == "matches_regex":
            return isinstance(val, str) and safe_regex_match(config.get("regex", ""), val)
        elif operator == "not_matches_regex":
            return not (isinstance(val, str) and safe_regex_match(config.get("regex", ""), val))

        elif operator == "valid_email":
            return isinstance(val, str) and bool(re.match(r"^[^\s@]+@[^\s@]+\.[^\s@]+$", val))
        elif operator == "valid_url":
            if isinstance(val, str):
                return val.startswith("http://") or val.startswith("https://")
            return False
        elif operator == "valid_uuid":
            if isinstance(val, str):
                try:
                    uuid.UUID(val)
                    return True
                except ValueError:
                    return False
            return False
        elif operator == "valid_ip":
            if isinstance(val, str):
                return bool(re.match(r"^(\d{1,3}\.){3}\d{1,3}$", val)) or ":" in val
            return False
        elif operator == "valid_date":
            if isinstance(val, str):
                try:
                    datetime.fromisoformat(val.replace("Z", "+00:00"))
                    return True
                except (ValueError, TypeError):
                    return False
            return False
        elif operator == "valid_json":
            if isinstance(val, str):
                try:
                    import json
                    json.loads(val)
                    return True
                except (json.JSONDecodeError, TypeError):
                    return False
            return False

        elif operator == "one_of":
            values = config.get("values", [])
            return str(val) in [str(v) for v in values]
        elif operator == "not_one_of":
            values = config.get("values", [])
            return str(val) not in [str(v) for v in values]

        elif operator == "field_compare":
            other_val = get_nested_value(item, config.get("compareField", ""))
            a = to_number(val)
            b = to_number(other_val)
            if a is None or b is None:
                return False
            cmp = config.get("compareOperator", "eq")
            if cmp == "eq":
                return a == b
            elif cmp == "neq":
                return a != b
            elif cmp == "gt":
                return a > b
            elif cmp == "gte":
                return a >= b
            elif cmp == "lt":
                return a < b
            elif cmp == "lte":
                return a <= b
            return False

        elif operator == "conditional":
            cond_val = get_nested_value(item, config.get("conditionField", ""))
            cond_op = config.get("conditionOperator", "eq")
            cond_expected = config.get("conditionValue", "")
            cond_met = False
            if cond_op == "eq":
                cond_met = str(cond_val) == cond_expected
            elif cond_op == "neq":
                cond_met = str(cond_val) != cond_expected
            elif cond_op == "exists":
                cond_met = value_exists(cond_val)
            elif cond_op == "not_exists":
                cond_met = not value_exists(cond_val)
            elif cond_op == "empty":
                cond_met = value_empty(cond_val)
            elif cond_op == "not_empty":
                cond_met = not value_empty(cond_val)
            if not cond_met:
                return True
            then_val = get_nested_value(item, config.get("thenField", ""))
            then_op = config.get("thenOperator", "exists")
            return evaluate_single(then_op, {}, then_val, item)

        return True

    except Exception as e:
        log.warning("qa_rule_eval_error", operator=operator, error=str(e))
        return False


def evaluate_rule_batch(
    operator: str,
    config: Dict[str, Any],
    field_path: str,
    items: List[Dict[str, Any]],
) -> QaRuleResult:
    """Evaluate a rule against a batch of items."""
    result = QaRuleResult(
        rule_id="",
        rule_name="",
        rule_operator=operator,
        rule_severity="error",
        status="PASSED",
    )

    for item in items:
        item_id = item.get("_id") or item.get("id") or result.checked_count
        val = get_nested_value(item, field_path) if field_path else None
        passed = evaluate_single(operator, config, val, item)
        result.checked_count += 1
        if passed:
            result.passed_count += 1
        else:
            result.failed_count += 1
            if len(result.failure_samples) < MAX_FAILURE_SAMPLES:
                result.failure_samples.append(
                    QaFailureSample(
                        item_id=item_id,
                        field_path=field_path,
                        message=f"Failed: {operator}",
                    )
                )

    if result.failed_count > 0:
        result.status = "FAILED"

    return result


def compute_overall_status(rule_results: List[QaRuleResult]) -> str:
    has_error = False
    has_warning = False
    for r in rule_results:
        if r.status in ("FAILED", "ERROR"):
            if r.rule_severity == "error":
                has_error = True
            elif r.rule_severity == "warning":
                has_warning = True
        if r.status == "ERROR":
            has_error = True
    if has_error:
        return "FAILED"
    if has_warning:
        return "PASSED_WITH_WARNINGS"
    return "PASSED"


class QaRunner:
    """Executes QA rules against completed crawl runs."""

    def __init__(self, session_factory: Callable):
        self.session_factory = session_factory

    def run_qa(self, run_id: str) -> Optional[str]:
        """
        Run QA for a completed crawl run.
        Returns the QA status (PASSED/PASSED_WITH_WARNINGS/FAILED/ERROR) or None if no config.
        """
        try:
            with self.session_factory() as session:
                # 1. Find spider for this run
                run_row = session.execute(
                    text("SELECT spider_name, project_id FROM crawl_runs WHERE id = :run_id"),
                    {"run_id": run_id},
                ).fetchone()

                if not run_row:
                    log.warning("qa_run_not_found", run_id=run_id)
                    return None

                spider_name = run_row[0]
                project_id = run_row[1]

                # 2. Find crawler and QA config
                crawler_row = session.execute(
                    text("SELECT id FROM crawlers WHERE project_id = :pid AND spider_name = :sn"),
                    {"pid": project_id, "sn": spider_name},
                ).fetchone()

                if not crawler_row:
                    log.info("qa_no_crawler_found", spider_name=spider_name)
                    return None

                spider_id = crawler_row[0]

                config_row = session.execute(
                    text("SELECT id, version FROM qa_configs WHERE spider_id = :sid AND enabled = true ORDER BY version DESC LIMIT 1"),
                    {"sid": spider_id},
                ).fetchone()

                if not config_row:
                    log.info("qa_no_config", spider_id=spider_id)
                    return None

                config_id = str(config_row[0])
                config_version = config_row[1]

                # 3. Fetch rules
                rule_rows = session.execute(
                    text("SELECT id, name, scope, field_path, operator, configuration, severity FROM qa_rules WHERE config_id = :cid AND enabled = true ORDER BY sort_order ASC"),
                    {"cid": config_id},
                ).fetchall()

                if not rule_rows:
                    log.info("qa_no_rules", config_id=config_id)
                    return None

                # 4. Create QA run
                qa_run_id = str(uuid.uuid4())
                session.execute(
                    text("""
                        INSERT INTO qa_runs (id, run_id, config_id, config_version, status, started_at)
                        VALUES (:id, :run_id, :config_id, :config_version, 'RUNNING', NOW())
                    """),
                    {
                        "id": qa_run_id,
                        "run_id": run_id,
                        "config_id": config_id,
                        "config_version": config_version,
                    },
                )
                session.commit()

                # 5. Evaluate rules in batches
                all_rule_results: List[QaRuleResult] = []
                total_checked = 0
                total_passed = 0
                total_failed = 0
                total_warnings = 0
                total_info = 0
                all_samples: List[Dict] = []

                for rule_row in rule_rows:
                    rule_id = str(rule_row[0])
                    rule_name = rule_row[1]
                    scope = rule_row[2]
                    field_path = rule_row[3] or ""
                    operator = rule_row[4]
                    config = rule_row[5] if isinstance(rule_row[5], dict) else {}
                    severity = rule_row[6]

                    if scope == "dataset":
                        continue

                    # Stream items in batches
                    offset = 0
                    rule_result = QaRuleResult(
                        rule_id=rule_id,
                        rule_name=rule_name,
                        rule_operator=operator,
                        rule_severity=severity,
                        status="PASSED",
                    )

                    while True:
                        item_rows = session.execute(
                            text("SELECT id, item FROM crawl_items WHERE run_id = :run_id ORDER BY id ASC OFFSET :offset LIMIT :limit"),
                            {"run_id": run_id, "offset": offset, "limit": BATCH_SIZE},
                        ).fetchall()

                        if not item_rows:
                            break

                        batch = []
                        for row in item_rows:
                            item_data = row[1] if isinstance(row[1], dict) else {}
                            item_data["_id"] = row[0]
                            batch.append(item_data)

                        batch_result = evaluate_rule_batch(operator, config, field_path, batch)
                        rule_result.checked_count += batch_result.checked_count
                        rule_result.passed_count += batch_result.passed_count
                        rule_result.failed_count += batch_result.failed_count
                        rule_result.failure_samples.extend(batch_result.failure_samples)

                        if batch_result.status == "FAILED":
                            rule_result.status = "FAILED"

                        offset += BATCH_SIZE
                        if len(item_rows) < BATCH_SIZE:
                            break

                    all_rule_results.append(rule_result)

                    # Store individual rule result
                    samples_json = [{"item_id": s.item_id, "field_path": s.field_path, "message": s.message} for s in rule_result.failure_samples]
                    session.execute(
                        text("""
                            INSERT INTO qa_rule_results (id, qa_run_id, rule_id, rule_name, rule_operator, rule_severity, status, checked_count, passed_count, failed_count, failure_samples)
                            VALUES (:id, :qa_run_id, :rule_id, :rule_name, :rule_operator, :rule_severity, :status, :checked, :passed, :failed, :samples)
                        """),
                        {
                            "id": str(uuid.uuid4()),
                            "qa_run_id": qa_run_id,
                            "rule_id": rule_id,
                            "rule_name": rule_name,
                            "rule_operator": operator,
                            "rule_severity": severity,
                            "status": rule_result.status,
                            "checked": rule_result.checked_count,
                            "passed": rule_result.passed_count,
                            "failed": rule_result.failed_count,
                            "samples": json_dumps(samples_json),
                        },
                    )

                    total_checked += rule_result.checked_count
                    total_passed += rule_result.passed_count
                    total_failed += rule_result.failed_count
                    if rule_result.status == "FAILED":
                        if severity == "warning":
                            total_warnings += rule_result.failed_count
                        elif severity == "info":
                            total_info += rule_result.failed_count
                    all_samples.extend(samples_json)

                # 6. Compute overall status
                overall_status = compute_overall_status(all_rule_results)
                failure_rate = (total_failed / total_checked * 100) if total_checked > 0 else 0

                # 7. Update QA run
                session.execute(
                    text("""
                        UPDATE qa_runs SET
                            status = :status,
                            checked_count = :checked,
                            passed_count = :passed,
                            failed_count = :failed,
                            warning_count = :warnings,
                            info_count = :info,
                            failure_rate = :rate,
                            failure_samples = :samples,
                            finished_at = NOW()
                        WHERE id = :id
                    """),
                    {
                        "status": overall_status,
                        "checked": total_checked,
                        "passed": total_passed,
                        "failed": total_failed,
                        "warnings": total_warnings,
                        "info": total_info,
                        "rate": failure_rate,
                        "samples": json_dumps(all_samples[:MAX_FAILURE_SAMPLES]),
                        "id": qa_run_id,
                    },
                )

                # 8. Update crawl_runs qa_status
                session.execute(
                    text("UPDATE crawl_runs SET qa_status = :qa_status, updated_at = NOW() WHERE id = :run_id"),
                    {"qa_status": overall_status, "run_id": run_id},
                )

                session.commit()
                log.info("qa_completed", run_id=run_id, status=overall_status, checked=total_checked, failed=total_failed)
                return overall_status

        except Exception as e:
            log.error("qa_runner_error", run_id=run_id, error=str(e))
            try:
                with self.session_factory() as session:
                    session.execute(
                        text("UPDATE qa_runs SET status = 'ERROR', error_message = :err, finished_at = NOW() WHERE run_id = :run_id AND status = 'RUNNING'"),
                        {"err": str(e), "run_id": run_id},
                    )
                    session.execute(
                        text("UPDATE crawl_runs SET qa_status = 'ERROR', updated_at = NOW() WHERE id = :run_id"),
                        {"run_id": run_id},
                    )
                    session.commit()
            except Exception:
                log.error("qa_runner_error_cleanup_failed", run_id=run_id)
            return "ERROR"


def json_dumps(obj: Any) -> str:
    import json
    return json.dumps(obj, default=str)
