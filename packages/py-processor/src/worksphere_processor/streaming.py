"""Constant-memory streaming readers and incremental productivity aggregators."""

from __future__ import annotations

import csv
import json
import time
from collections.abc import Callable, Iterable, Iterator
from contextlib import nullcontext
from datetime import date, timezone, datetime
from pathlib import Path
from typing import TextIO

from .models import (
    InputValidationError,
    MemberMetrics,
    OverdueTaskRecord,
    ProcessingError,
    ProcessingReport,
    ProjectMetrics,
    TaskActivityEvent,
)

REQUIRED_COLUMNS = (
    "organization_id",
    "project_key",
    "task_id",
    "title",
    "status",
    "priority",
    "event_type",
    "due_date",
    "occurred_at",
)

OVERDUE_CSV_HEADERS = (
    "organization_id",
    "project_key",
    "task_id",
    "title",
    "assignee_email",
    "status",
    "priority",
    "due_date",
    "days_overdue",
)


def _validate_readable_file(file_path: Path) -> Path:
    if not file_path.exists():
        raise ProcessingError(
            "FILE_NOT_FOUND",
            f"Input file '{file_path.name}' does not exist",
        )
    if not file_path.is_file():
        raise ProcessingError(
            "INVALID_FILE_PATH",
            f"Input path '{file_path.name}' is not a regular file",
        )
    return file_path


def stream_csv_events(
    file_path: str | Path,
    *,
    strict: bool = True,
    on_quarantine: Callable[[int, InputValidationError], None] | None = None,
) -> Iterator[TaskActivityEvent]:
    """Yield TaskActivityEvent records row-by-row from a CSV file with O(1) read buffering."""
    path = _validate_readable_file(Path(file_path))

    try:
        with path.open("r", encoding="utf-8-sig", newline="") as handle:
            reader = csv.DictReader(handle)
            if not reader.fieldnames:
                raise InputValidationError("CSV export is empty or missing header row", row_number=1)

            header_set = {col.strip() for col in reader.fieldnames if col}
            missing = [col for col in REQUIRED_COLUMNS if col not in header_set]
            if missing:
                raise InputValidationError(
                    f"CSV missing required columns: {', '.join(missing)}",
                    row_number=1,
                    field_name=missing[0],
                )

            for row_idx, raw_row in enumerate(reader, start=2):
                # Skip completely blank lines safely
                if not any(str(v or "").strip() for v in raw_row.values()):
                    continue
                try:
                    yield TaskActivityEvent.from_raw(raw_row, row_number=row_idx)
                except InputValidationError as err:
                    if strict:
                        raise
                    if on_quarantine:
                        on_quarantine(row_idx, err)
    except OSError as exc:
        raise ProcessingError("FILE_READ_ERROR", f"Unable to read CSV export: {path.name}") from exc


def stream_ndjson_events(
    file_path: str | Path,
    *,
    strict: bool = True,
    on_quarantine: Callable[[int, InputValidationError], None] | None = None,
) -> Iterator[TaskActivityEvent]:
    """Yield TaskActivityEvent records line-by-line from an NDJSON/JSONL export."""
    path = _validate_readable_file(Path(file_path))

    try:
        with path.open("r", encoding="utf-8") as handle:
            has_content = False
            for line_idx, line in enumerate(handle, start=1):
                stripped = line.strip()
                if not stripped:
                    continue
                has_content = True
                try:
                    parsed = json.loads(stripped)
                    yield TaskActivityEvent.from_raw(parsed, row_number=line_idx)
                except json.JSONDecodeError as exc:
                    err = InputValidationError("Malformed JSON object on NDJSON line", row_number=line_idx)
                    if strict:
                        raise err from exc
                    if on_quarantine:
                        on_quarantine(line_idx, err)
                except InputValidationError as err:
                    if strict:
                        raise
                    if on_quarantine:
                        on_quarantine(line_idx, err)
            if not has_content:
                raise InputValidationError("NDJSON export is empty", row_number=1)
    except OSError as exc:
        raise ProcessingError("FILE_READ_ERROR", f"Unable to read NDJSON export: {path.name}") from exc


def stream_events_auto(
    file_path: str | Path,
    *,
    strict: bool = True,
    on_quarantine: Callable[[int, InputValidationError], None] | None = None,
) -> Iterator[TaskActivityEvent]:
    path = Path(file_path)
    suffix = path.suffix.lower()
    if suffix == ".csv":
        return stream_csv_events(path, strict=strict, on_quarantine=on_quarantine)
    if suffix in (".ndjson", ".jsonl"):
        return stream_ndjson_events(path, strict=strict, on_quarantine=on_quarantine)
    raise ProcessingError(
        "UNSUPPORTED_FORMAT",
        f"Unsupported export format '{suffix or 'unknown'}'. Expected .csv, .ndjson, or .jsonl.",
    )


def _open_overdue_writer(path: Path | None) -> tuple[TextIO | None, csv.writer | None]:
    if path is None:
        return None, None
    path.parent.mkdir(parents=True, exist_ok=True)
    handle = path.open("w", encoding="utf-8", newline="")
    writer = csv.writer(handle)
    writer.writerow(OVERDUE_CSV_HEADERS)
    return handle, writer


def process_event_stream(
    events: Iterable[TaskActivityEvent],
    *,
    as_of: date | None = None,
    overdue_csv_path: str | Path | None = None,
    max_overdue_in_memory: int = 250,
    quarantined_rows: int = 0,
) -> ProcessingReport:
    """Aggregate productivity and overdue metrics in a single streaming pass with bounded memory."""
    started = time.perf_counter()
    reference_date = as_of or datetime.now(timezone.utc).date()

    status_counts: dict[str, int] = {}
    priority_counts: dict[str, int] = {}
    project_map: dict[tuple[str, str], ProjectMetrics] = {}
    member_map: dict[str, MemberMetrics] = {}
    overdue_sample: list[OverdueTaskRecord] = []

    report = ProcessingReport(
        as_of_date=reference_date.isoformat(),
        quarantined_rows=quarantined_rows,
    )

    out_path = Path(overdue_csv_path) if overdue_csv_path else None
    handle_cm = out_path.open("w", encoding="utf-8", newline="") if out_path else nullcontext(None)
    if out_path:
        out_path.parent.mkdir(parents=True, exist_ok=True)

    with handle_cm as handle:
        overdue_writer = csv.writer(handle) if handle is not None else None
        if overdue_writer is not None:
            overdue_writer.writerow(OVERDUE_CSV_HEADERS)

        for event in events:
            report.valid_events += 1
            report.total_rows_read += 1

            status_counts[event.status] = status_counts.get(event.status, 0) + 1
            priority_counts[event.priority] = priority_counts.get(event.priority, 0) + 1

            is_completed = event.status == "done" or event.event_type == "task_completed"
            is_overdue = event.status != "done" and event.due_date < reference_date

            if is_completed:
                report.completed_events += 1

            proj_key = (event.organization_id, event.project_key)
            proj = project_map.get(proj_key)
            if proj is None:
                proj = ProjectMetrics(
                    project_key=event.project_key,
                    organization_id=event.organization_id,
                )
                project_map[proj_key] = proj

            proj.events_processed += 1
            if is_completed:
                proj.completed_events += 1
            if is_overdue:
                proj.overdue_events += 1
            if event.priority in ("high", "urgent"):
                proj.urgent_or_high_events += 1
            if event.cycle_hours is not None:
                proj.cycle_hours_sum += event.cycle_hours
                proj.cycle_hours_count += 1

            member = member_map.get(event.assignee_email)
            if member is None:
                member = MemberMetrics(assignee_email=event.assignee_email)
                member_map[event.assignee_email] = member

            member.events_processed += 1
            if is_completed:
                member.completed_events += 1
            if is_overdue:
                member.overdue_events += 1
            if event.cycle_hours is not None:
                member.cycle_hours_sum += event.cycle_hours
                member.cycle_hours_count += 1

            if is_overdue:
                report.overdue_count += 1
                days_overdue = (reference_date - event.due_date).days
                if overdue_writer is not None:
                    overdue_writer.writerow(
                        (
                            event.organization_id,
                            event.project_key,
                            event.task_id,
                            event.title,
                            event.assignee_email,
                            event.status,
                            event.priority,
                            event.due_date.isoformat(),
                            days_overdue,
                        )
                    )
                if len(overdue_sample) < max_overdue_in_memory:
                    overdue_sample.append(
                        OverdueTaskRecord(
                            organization_id=event.organization_id,
                            project_key=event.project_key,
                            task_id=event.task_id,
                            title=event.title,
                            assignee_email=event.assignee_email,
                            status=event.status,
                            priority=event.priority,
                            due_date=event.due_date.isoformat(),
                            days_overdue=days_overdue,
                        )
                    )

    report.total_rows_read += report.quarantined_rows
    report.status_breakdown = dict(sorted(status_counts.items()))
    report.priority_breakdown = dict(sorted(priority_counts.items()))
    report.projects = sorted(project_map.values(), key=lambda p: (p.organization_id, p.project_key))
    report.members = sorted(member_map.values(), key=lambda m: (-m.events_processed, m.assignee_email))
    report.overdue_sample = overdue_sample
    report.duration_ms = (time.perf_counter() - started) * 1000.0
    return report


def process_export_file(
    file_path: str | Path,
    *,
    as_of: date | None = None,
    strict: bool = True,
    overdue_csv_path: str | Path | None = None,
    max_overdue_in_memory: int = 250,
) -> ProcessingReport:
    """Stream an input CSV or NDJSON task-activity file into a ProcessingReport."""
    quarantine_count = 0

    def _on_quarantine(_row: int, _err: InputValidationError) -> None:
        nonlocal quarantine_count
        quarantine_count += 1

    stream = stream_events_auto(file_path, strict=strict, on_quarantine=_on_quarantine)
    report = process_event_stream(
        stream,
        as_of=as_of,
        overdue_csv_path=overdue_csv_path,
        max_overdue_in_memory=max_overdue_in_memory,
    )
    if quarantine_count:
        report.quarantined_rows = quarantine_count
        report.total_rows_read = report.valid_events + quarantine_count
    return report
