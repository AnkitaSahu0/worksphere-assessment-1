from __future__ import annotations

import csv
import json
import tracemalloc
from datetime import date
from pathlib import Path

import pytest

from worksphere_processor import (
    InputValidationError,
    ProcessingError,
    process_export_file,
    write_csv_summary_report,
    write_json_report,
)
from worksphere_processor.cli import main as cli_main

SAMPLES_DIR = Path(__file__).resolve().parents[1] / "samples"


def test_csv_main_success_and_overdue_boundary(tmp_path: Path) -> None:
    overdue_out = tmp_path / "overdue.csv"
    json_out = tmp_path / "report.json"
    csv_out = tmp_path / "summary.csv"

    # Reference date 2026-12-03: tsk-101 is done (not overdue), tsk-102 (due 12-02) & tsk-201 (due 12-01) overdue,
    # tsk-103 (due 12-03 == as_of) boundary is NOT overdue yet.
    report = process_export_file(
        SAMPLES_DIR / "sample_task_activity.csv",
        as_of=date(2026, 12, 3),
        overdue_csv_path=overdue_out,
    )

    assert report.valid_events == 5
    assert report.completed_events == 2
    assert report.overdue_count == 2
    overdue_ids = {item.task_id for item in report.overdue_sample}
    assert overdue_ids == {"tsk-102", "tsk-201"}

    write_json_report(report, json_out)
    write_csv_summary_report(report, csv_out)

    parsed_json = json.loads(json_out.read_text(encoding="utf-8"))
    assert parsed_json["completion_rate_pct"] == 40.0
    assert overdue_out.exists()
    with overdue_out.open("r", encoding="utf-8") as handle:
        rows = list(csv.DictReader(handle))
    assert len(rows) == 2
    assert csv_out.exists()


def test_ndjson_streaming_processing() -> None:
    report = process_export_file(
        SAMPLES_DIR / "sample_task_activity.ndjson",
        as_of=date(2026, 12, 4),
    )
    assert report.valid_events == 3
    assert report.completed_events == 1
    assert report.overdue_count == 2
    assert len(report.projects) == 2


def test_strict_validation_rejects_invalid_status_and_non_strict_quarantines(tmp_path: Path) -> None:
    bad_csv = tmp_path / "bad.csv"
    bad_csv.write_text(
        "\n".join(
            [
                "organization_id,project_key,task_id,title,assignee_email,status,priority,event_type,due_date,occurred_at,cycle_hours",
                "org-1,WEB,tsk-1,Valid task,a@b.in,todo,high,task_created,2026-12-05,2026-12-01T10:00:00Z,",
                "org-1,WEB,tsk-2,Corrupt row,a@b.in,unknown_status,high,task_created,2026-12-05,2026-12-01T10:00:00Z,",
            ]
        ),
        encoding="utf-8",
    )

    with pytest.raises(InputValidationError) as exc_info:
        process_export_file(bad_csv, as_of=date(2026, 12, 4), strict=True)
    assert exc_info.value.code == "VALIDATION_ERROR"
    assert exc_info.value.details.get("row") == 3

    quarantined = process_export_file(bad_csv, as_of=date(2026, 12, 4), strict=False)
    assert quarantined.valid_events == 1
    assert quarantined.quarantined_rows == 1
    assert quarantined.total_rows_read == 2


def test_failure_path_missing_file_and_cli_error_without_traceback(tmp_path: Path, capsys) -> None:
    missing = tmp_path / "does_not_exist.csv"
    with pytest.raises(ProcessingError) as exc_info:
        process_export_file(missing)
    assert exc_info.value.code == "FILE_NOT_FOUND"

    exit_code = cli_main(["--input", str(missing)])
    assert exit_code == 2
    captured = capsys.readouterr()
    payload = json.loads(captured.err)
    assert payload["error"]["code"] == "FILE_NOT_FOUND"
    assert "Traceback" not in captured.err


def test_streaming_constant_memory_under_load(tmp_path: Path) -> None:
    large_ndjson = tmp_path / "stream_10k.ndjson"
    with large_ndjson.open("w", encoding="utf-8") as handle:
        for i in range(10000):
            handle.write(
                json.dumps(
                    {
                        "organization_id": "org-bharat-001",
                        "project_key": f"PRJ{i % 3}",
                        "task_id": f"tsk-{i}",
                        "title": f"Task {i}",
                        "assignee_email": f"u{i % 5}@bharatcloud.in",
                        "status": "done" if i % 2 == 0 else "in_progress",
                        "priority": "high",
                        "event_type": "task_completed" if i % 2 == 0 else "task_updated",
                        "due_date": "2026-12-01",
                        "occurred_at": "2026-12-03T10:00:00Z",
                        "cycle_hours": 10.0,
                    }
                )
                + "\n"
            )

    tracemalloc.start()
    report = process_export_file(
        large_ndjson,
        as_of=date(2026, 12, 4),
        overdue_csv_path=tmp_path / "overdue_10k.csv",
        max_overdue_in_memory=50,
    )
    _, peak = tracemalloc.get_traced_memory()
    tracemalloc.stop()

    assert report.valid_events == 10000
    assert report.overdue_count == 5000
    assert len(report.overdue_sample) == 50
    # Peak Python heap during 10k-row streaming must remain bounded (< 3 MB)
    assert peak < 3 * 1024 * 1024
