"""Core analytics calculation functions for WorkSphere FastAPI service."""

from __future__ import annotations

from datetime import date, datetime, timezone
import math

from .schemas import (
    AnalyticsPayload,
    CycleTimeReport,
    DeliveryVelocityReport,
    HealthRating,
    OverviewAnalyticsResponse,
    ProjectHealthItem,
    WorkloadItem,
    WorkloadLevel,
)


def _parse_iso_dt(value: str) -> datetime | None:
    raw = value.strip()
    if raw.endswith("Z"):
        raw = raw[:-1] + "+00:00"
    try:
        parsed = datetime.fromisoformat(raw)
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=timezone.utc)
        return parsed
    except ValueError:
        return None


def compute_project_health(payload: AnalyticsPayload) -> list[ProjectHealthItem]:
    ref_date = payload.as_of_date or datetime.now(timezone.utc).date()
    by_project: dict[str, dict[str, int]] = {
        p.id: {"total": 0, "done": 0, "overdue": 0, "urgent_open": 0}
        for p in payload.projects
    }

    for task in payload.tasks:
        bucket = by_project.setdefault(
            task.project_id,
            {"total": 0, "done": 0, "overdue": 0, "urgent_open": 0},
        )
        bucket["total"] += 1
        if task.status == "done":
            bucket["done"] += 1
        else:
            if task.due_date < ref_date:
                bucket["overdue"] += 1
            if task.priority in ("urgent", "high"):
                bucket["urgent_open"] += 1

    results: list[ProjectHealthItem] = []
    for project in payload.projects:
        counts = by_project[project.id]
        total = counts["total"]
        done = counts["done"]
        overdue = counts["overdue"]
        urgent_open = counts["urgent_open"]
        completion_pct = round((done / total) * 100.0, 2) if total else 0.0

        risk_score = min(
            100,
            overdue * 22
            + urgent_open * 10
            + (25 if project.status == "at_risk" else 0)
            + (15 if project.status != "completed" and project.target_date < ref_date else 0),
        )

        rating: HealthRating
        if risk_score >= 55 or project.status == "at_risk" and overdue >= 2:
            rating = "critical"
        elif risk_score >= 25 or project.status == "at_risk" or overdue >= 1:
            rating = "at_risk"
        else:
            rating = "on_track"

        results.append(
            ProjectHealthItem(
                project_id=project.id,
                project_key=project.project_key,
                name=project.name,
                status=project.status,
                total_tasks=total,
                completed_tasks=done,
                overdue_tasks=overdue,
                urgent_open_tasks=urgent_open,
                completion_pct=completion_pct,
                health_rating=rating,
                risk_score=risk_score,
            )
        )

    return sorted(results, key=lambda item: (-item.risk_score, item.project_key))


def compute_workload(payload: AnalyticsPayload) -> list[WorkloadItem]:
    ref_date = payload.as_of_date or datetime.now(timezone.utc).date()
    grouped: dict[str, dict[str, int]] = {}

    for task in payload.tasks:
        assignee = (task.assignee_name or "").strip() or "Unassigned"
        stats = grouped.setdefault(
            assignee,
            {
                "assigned": 0,
                "open": 0,
                "in_progress": 0,
                "completed": 0,
                "overdue": 0,
                "urgent_high_open": 0,
            },
        )
        stats["assigned"] += 1
        if task.status == "done":
            stats["completed"] += 1
        else:
            stats["open"] += 1
            if task.status == "in_progress":
                stats["in_progress"] += 1
            if task.due_date < ref_date:
                stats["overdue"] += 1
            if task.priority in ("urgent", "high"):
                stats["urgent_high_open"] += 1

    items: list[WorkloadItem] = []
    for assignee, stats in grouped.items():
        level: WorkloadLevel
        if stats["open"] >= 5 or stats["overdue"] >= 2 or stats["urgent_high_open"] >= 3:
            level = "overloaded"
        elif stats["open"] >= 3 or stats["overdue"] >= 1:
            level = "high"
        else:
            level = "balanced"

        items.append(
            WorkloadItem(
                assignee=assignee,
                assigned_tasks=stats["assigned"],
                open_tasks=stats["open"],
                in_progress_tasks=stats["in_progress"],
                completed_tasks=stats["completed"],
                overdue_tasks=stats["overdue"],
                urgent_or_high_open=stats["urgent_high_open"],
                load_level=level,
            )
        )

    return sorted(items, key=lambda item: (-item.open_tasks, -item.overdue_tasks, item.assignee))


def compute_cycle_time(payload: AnalyticsPayload) -> CycleTimeReport:
    durations: list[float] = []
    for task in payload.tasks:
        if task.status != "done":
            continue
        start_dt = _parse_iso_dt(task.created_at)
        end_dt = _parse_iso_dt(task.updated_at)
        if start_dt and end_dt and end_dt >= start_dt:
            hours = round((end_dt - start_dt).total_seconds() / 3600.0, 2)
            durations.append(hours)

    if not durations:
        return CycleTimeReport(
            completed_sample_size=0,
            avg_cycle_hours=0.0,
            median_cycle_hours=0.0,
            p90_cycle_hours=0.0,
            min_cycle_hours=0.0,
            max_cycle_hours=0.0,
        )

    durations.sort()
    n = len(durations)
    mid = n // 2
    median = (
        durations[mid]
        if n % 2 == 1
        else round((durations[mid - 1] + durations[mid]) / 2.0, 2)
    )
    p90_idx = min(n - 1, max(0, math.ceil(0.9 * n) - 1))

    return CycleTimeReport(
        completed_sample_size=n,
        avg_cycle_hours=round(sum(durations) / n, 2),
        median_cycle_hours=median,
        p90_cycle_hours=durations[p90_idx],
        min_cycle_hours=durations[0],
        max_cycle_hours=durations[-1],
    )


def compute_delivery_velocity(payload: AnalyticsPayload) -> DeliveryVelocityReport:
    ref_date = payload.as_of_date or datetime.now(timezone.utc).date()
    total = len(payload.tasks)
    completed = 0
    overdue = 0
    statuses: dict[str, int] = {}
    priorities: dict[str, int] = {}

    for task in payload.tasks:
        statuses[task.status] = statuses.get(task.status, 0) + 1
        priorities[task.priority] = priorities.get(task.priority, 0) + 1
        if task.status == "done":
            completed += 1
        elif task.due_date < ref_date:
            overdue += 1

    open_tasks = total - completed
    completion_pct = round((completed / total) * 100.0, 2) if total else 0.0
    overdue_ratio = round((overdue / open_tasks) * 100.0, 2) if open_tasks else 0.0

    return DeliveryVelocityReport(
        total_tasks=total,
        completed_tasks=completed,
        open_tasks=open_tasks,
        overdue_tasks=overdue,
        completion_rate_pct=completion_pct,
        overdue_ratio_pct=overdue_ratio,
        status_breakdown=dict(sorted(statuses.items())),
        priority_breakdown=dict(sorted(priorities.items())),
    )


def compute_overview(payload: AnalyticsPayload) -> OverviewAnalyticsResponse:
    ref_date: date = payload.as_of_date or datetime.now(timezone.utc).date()
    return OverviewAnalyticsResponse(
        organization_id=payload.organization_id,
        as_of_date=ref_date.isoformat(),
        project_health=compute_project_health(payload),
        workload=compute_workload(payload),
        cycle_time=compute_cycle_time(payload),
        delivery=compute_delivery_velocity(payload),
    )
