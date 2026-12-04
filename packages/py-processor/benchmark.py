"""Streaming memory and throughput benchmark for worksphere_processor."""

from __future__ import annotations

import csv
import tempfile
import tracemalloc
from datetime import date
from pathlib import Path

from worksphere_processor import process_export_file


def run_benchmark(row_count: int = 25000) -> dict[str, float | int]:
    with tempfile.TemporaryDirectory() as tmp:
        input_csv = Path(tmp) / "large_export.csv"
        overdue_csv = Path(tmp) / "overdue.csv"

        with input_csv.open("w", encoding="utf-8", newline="") as handle:
            writer = csv.writer(handle)
            writer.writerow(
                [
                    "organization_id",
                    "project_key",
                    "task_id",
                    "title",
                    "assignee_email",
                    "status",
                    "priority",
                    "event_type",
                    "due_date",
                    "occurred_at",
                    "cycle_hours",
                ]
            )
            statuses = ("todo", "in_progress", "in_review", "done")
            priorities = ("low", "medium", "high", "urgent")
            projects = ("WEB", "CLOUD", "DATA", "MOBILE")
            for idx in range(row_count):
                status = statuses[idx % 4]
                writer.writerow(
                    [
                        "org-bharat-001" if idx % 2 == 0 else "org-nakshatra-002",
                        projects[idx % 4],
                        f"tsk-{idx}",
                        f"Benchmark task {idx}",
                        f"member{idx % 12}@bharatcloud.in",
                        status,
                        priorities[idx % 4],
                        "task_completed" if status == "done" else "task_updated",
                        "2026-12-01" if idx % 5 == 0 else "2026-12-20",
                        "2026-12-03T10:00:00Z",
                        "12.5" if status == "done" else "",
                    ]
                )

        file_size_mb = input_csv.stat().st_size / (1024 * 1024)
        tracemalloc.start()
        report = process_export_file(
            input_csv,
            as_of=date(2026, 12, 4),
            overdue_csv_path=overdue_csv,
            max_overdue_in_memory=100,
        )
        _current, peak_bytes = tracemalloc.get_traced_memory()
        tracemalloc.stop()

        return {
            "rows": report.valid_events,
            "input_file_mb": round(file_size_mb, 3),
            "peak_heap_mb": round(peak_bytes / (1024 * 1024), 3),
            "duration_ms": round(report.duration_ms, 2),
            "overdue_count": report.overdue_count,
        }


if __name__ == "__main__":
    import json

    print(json.dumps(run_benchmark(), indent=2))
