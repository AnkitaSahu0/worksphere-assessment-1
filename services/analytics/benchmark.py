"""Micro-benchmark for the FastAPI analytics endpoints."""

from __future__ import annotations

import json
import time

from fastapi.testclient import TestClient

from app.config import load_settings
from app.main import create_app


def run_benchmark(num_tasks: int = 1000) -> dict[str, float | int]:
    settings = load_settings()
    client = TestClient(create_app(settings))
    payload = {
        "organization_id": "org-bharat-001",
        "as_of_date": "2026-12-04",
        "projects": [
            {
                "id": f"prj-{i}",
                "project_key": f"PRJ{i}",
                "name": f"Project {i}",
                "status": "at_risk" if i % 4 == 0 else "active",
                "target_date": "2026-12-20",
            }
            for i in range(10)
        ],
        "tasks": [
            {
                "id": f"tsk-{i}",
                "project_id": f"prj-{i % 10}",
                "title": f"Task {i}",
                "status": ("todo", "in_progress", "in_review", "done")[i % 4],
                "priority": ("low", "medium", "high", "urgent")[i % 4],
                "assignee_name": f"Member {i % 8}",
                "due_date": "2026-12-01" if i % 5 == 0 else "2026-12-18",
                "created_at": "2026-12-01T08:00:00Z",
                "updated_at": "2026-12-02T14:30:00Z",
            }
            for i in range(num_tasks)
        ],
    }

    started = time.perf_counter()
    res = client.post(
        "/api/v1/analytics/overview",
        json=payload,
        headers={
            "X-Service-Key": settings.service_api_key,
            "X-Tenant-Id": "org-bharat-001",
        },
    )
    elapsed_ms = (time.perf_counter() - started) * 1000.0
    assert res.status_code == 200
    return {
        "tasks_evaluated": num_tasks,
        "status_code": res.status_code,
        "duration_ms": round(elapsed_ms, 2),
        "completion_rate_pct": res.json()["data"]["delivery"]["completion_rate_pct"],
    }


if __name__ == "__main__":
    print(json.dumps(run_benchmark(), indent=2))
