"""CSV and JSON report writers for WorkSphere task-activity processing."""

from __future__ import annotations

import csv
import json
from pathlib import Path

from .models import ProcessingReport


def write_json_report(report: ProcessingReport, output_path: str | Path) -> Path:
    path = Path(output_path)
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8") as handle:
        json.dump(report.to_dict(), handle, indent=2)
    return path


def write_csv_summary_report(report: ProcessingReport, output_path: str | Path) -> Path:
    """Write per-project productivity summary metrics to a CSV report."""
    path = Path(output_path)
    path.parent.mkdir(parents=True, exist_ok=True)
    fieldnames = [
        "organization_id",
        "project_key",
        "events_processed",
        "completed_events",
        "overdue_events",
        "urgent_or_high_events",
        "completion_rate_pct",
        "avg_cycle_hours",
    ]
    with path.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=fieldnames)
        writer.writeheader()
        for project in report.projects:
            writer.writerow(project.to_dict())
    return path
