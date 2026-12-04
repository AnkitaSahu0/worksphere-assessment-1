"""Domain models and safe error types for streaming task-activity processing."""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from datetime import date, datetime
from typing import Any

VALID_STATUSES = frozenset({"todo", "in_progress", "in_review", "done"})
VALID_PRIORITIES = frozenset({"low", "medium", "high", "urgent"})
VALID_EVENT_TYPES = frozenset({"task_created", "task_updated", "task_completed", "comment_added"})


class ProcessingError(Exception):
    """Base domain error surfaced without internal stack traces or sensitive data."""

    def __init__(self, code: str, message: str, *, details: dict[str, Any] | None = None) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.details = details or {}

    def to_dict(self) -> dict[str, Any]:
        payload: dict[str, Any] = {"code": self.code, "message": self.message}
        if self.details:
            payload["details"] = self.details
        return payload


class InputValidationError(ProcessingError):
    """Raised when an input export row or argument fails schema/business validation."""

    def __init__(
        self,
        message: str,
        *,
        row_number: int | None = None,
        field_name: str | None = None,
    ) -> None:
        details: dict[str, Any] = {}
        if row_number is not None:
            details["row"] = row_number
        if field_name:
            details["field"] = field_name
        super().__init__("VALIDATION_ERROR", message, details=details)


def parse_iso_date(value: str, *, field_name: str, row_number: int | None = None) -> date:
    raw = (value or "").strip()
    if not raw:
        raise InputValidationError(
            f"Missing required date for '{field_name}'",
            row_number=row_number,
            field_name=field_name,
        )
    # Accept YYYY-MM-DD or full ISO timestamp
    date_part = raw[:10]
    try:
        return date.fromisoformat(date_part)
    except ValueError as exc:
        raise InputValidationError(
            f"Invalid ISO date for '{field_name}'",
            row_number=row_number,
            field_name=field_name,
        ) from exc


def parse_iso_datetime(value: str, *, field_name: str, row_number: int | None = None) -> datetime:
    raw = (value or "").strip()
    if not raw:
        raise InputValidationError(
            f"Missing required timestamp for '{field_name}'",
            row_number=row_number,
            field_name=field_name,
        )
    normalized = raw[:-1] + "+00:00" if raw.endswith("Z") else raw
    try:
        return datetime.fromisoformat(normalized)
    except ValueError as exc:
        raise InputValidationError(
            f"Invalid ISO timestamp for '{field_name}'",
            row_number=row_number,
            field_name=field_name,
        ) from exc


@dataclass(frozen=True, slots=True)
class TaskActivityEvent:
    organization_id: str
    project_key: str
    task_id: str
    title: str
    assignee_email: str
    status: str
    priority: str
    event_type: str
    due_date: date
    occurred_at: datetime
    cycle_hours: float | None = None

    @classmethod
    def from_raw(cls, raw: dict[str, Any], *, row_number: int) -> "TaskActivityEvent":
        if not isinstance(raw, dict):
            raise InputValidationError("Expected object record", row_number=row_number)

        def req_str(key: str, max_len: int = 200) -> str:
            val = raw.get(key)
            if val is None or not str(val).strip():
                raise InputValidationError(
                    f"Missing required field '{key}'",
                    row_number=row_number,
                    field_name=key,
                )
            text = str(val).strip()
            if len(text) > max_len:
                raise InputValidationError(
                    f"Field '{key}' exceeds max length ({max_len})",
                    row_number=row_number,
                    field_name=key,
                )
            return text

        org_id = req_str("organization_id", 80)
        project_key = req_str("project_key", 32).upper()
        task_id = req_str("task_id", 80)
        title = req_str("title", 240)
        assignee_email = str(raw.get("assignee_email") or "unassigned").strip().lower()
        status = req_str("status", 32).lower()
        priority = req_str("priority", 32).lower()
        event_type = req_str("event_type", 40).lower()

        if status not in VALID_STATUSES:
            raise InputValidationError(
                f"Unsupported status '{status}'",
                row_number=row_number,
                field_name="status",
            )
        if priority not in VALID_PRIORITIES:
            raise InputValidationError(
                f"Unsupported priority '{priority}'",
                row_number=row_number,
                field_name="priority",
            )
        if event_type not in VALID_EVENT_TYPES:
            raise InputValidationError(
                f"Unsupported event_type '{event_type}'",
                row_number=row_number,
                field_name="event_type",
            )

        due = parse_iso_date(str(raw.get("due_date") or ""), field_name="due_date", row_number=row_number)
        occurred = parse_iso_datetime(
            str(raw.get("occurred_at") or ""),
            field_name="occurred_at",
            row_number=row_number,
        )

        cycle_raw = raw.get("cycle_hours")
        cycle_hours: float | None = None
        if cycle_raw not in (None, ""):
            try:
                parsed = float(cycle_raw)
            except (TypeError, ValueError) as exc:
                raise InputValidationError(
                    "cycle_hours must be numeric",
                    row_number=row_number,
                    field_name="cycle_hours",
                ) from exc
            if parsed < 0 or parsed > 100000:
                raise InputValidationError(
                    "cycle_hours must be between 0 and 100000",
                    row_number=row_number,
                    field_name="cycle_hours",
                )
            cycle_hours = round(parsed, 2)

        return cls(
            organization_id=org_id,
            project_key=project_key,
            task_id=task_id,
            title=title,
            assignee_email=assignee_email,
            status=status,
            priority=priority,
            event_type=event_type,
            due_date=due,
            occurred_at=occurred,
            cycle_hours=cycle_hours,
        )


@dataclass(slots=True)
class ProjectMetrics:
    project_key: str
    organization_id: str
    events_processed: int = 0
    completed_events: int = 0
    overdue_events: int = 0
    urgent_or_high_events: int = 0
    cycle_hours_sum: float = 0.0
    cycle_hours_count: int = 0

    @property
    def avg_cycle_hours(self) -> float | None:
        if self.cycle_hours_count == 0:
            return None
        return round(self.cycle_hours_sum / self.cycle_hours_count, 2)

    @property
    def completion_rate_pct(self) -> float:
        if self.events_processed == 0:
            return 0.0
        return round((self.completed_events / self.events_processed) * 100.0, 2)

    def to_dict(self) -> dict[str, Any]:
        return {
            "project_key": self.project_key,
            "organization_id": self.organization_id,
            "events_processed": self.events_processed,
            "completed_events": self.completed_events,
            "overdue_events": self.overdue_events,
            "urgent_or_high_events": self.urgent_or_high_events,
            "completion_rate_pct": self.completion_rate_pct,
            "avg_cycle_hours": self.avg_cycle_hours,
        }


@dataclass(slots=True)
class MemberMetrics:
    assignee_email: str
    events_processed: int = 0
    completed_events: int = 0
    overdue_events: int = 0
    cycle_hours_sum: float = 0.0
    cycle_hours_count: int = 0

    @property
    def avg_cycle_hours(self) -> float | None:
        if self.cycle_hours_count == 0:
            return None
        return round(self.cycle_hours_sum / self.cycle_hours_count, 2)

    def to_dict(self) -> dict[str, Any]:
        return {
            "assignee_email": self.assignee_email,
            "events_processed": self.events_processed,
            "completed_events": self.completed_events,
            "overdue_events": self.overdue_events,
            "avg_cycle_hours": self.avg_cycle_hours,
        }


@dataclass(frozen=True, slots=True)
class OverdueTaskRecord:
    organization_id: str
    project_key: str
    task_id: str
    title: str
    assignee_email: str
    status: str
    priority: str
    due_date: str
    days_overdue: int

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass(slots=True)
class ProcessingReport:
    as_of_date: str
    total_rows_read: int = 0
    valid_events: int = 0
    quarantined_rows: int = 0
    completed_events: int = 0
    overdue_count: int = 0
    status_breakdown: dict[str, int] = field(default_factory=dict)
    priority_breakdown: dict[str, int] = field(default_factory=dict)
    projects: list[ProjectMetrics] = field(default_factory=list)
    members: list[MemberMetrics] = field(default_factory=list)
    overdue_sample: list[OverdueTaskRecord] = field(default_factory=list)
    duration_ms: float = 0.0

    def to_dict(self) -> dict[str, Any]:
        return {
            "as_of_date": self.as_of_date,
            "total_rows_read": self.total_rows_read,
            "valid_events": self.valid_events,
            "quarantined_rows": self.quarantined_rows,
            "completed_events": self.completed_events,
            "overdue_count": self.overdue_count,
            "completion_rate_pct": round(
                (self.completed_events / self.valid_events) * 100.0, 2
            )
            if self.valid_events
            else 0.0,
            "status_breakdown": self.status_breakdown,
            "priority_breakdown": self.priority_breakdown,
            "projects": [p.to_dict() for p in self.projects],
            "members": [m.to_dict() for m in self.members],
            "overdue_sample": [o.to_dict() for o in self.overdue_sample],
            "duration_ms": round(self.duration_ms, 2),
        }
