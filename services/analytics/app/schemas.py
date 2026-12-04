"""Pydantic v2 request/response schemas with strict validation."""

from __future__ import annotations

from datetime import date
from typing import Literal

from pydantic import BaseModel, Field

ProjectStatus = Literal["planning", "active", "at_risk", "completed"]
TaskStatus = Literal["todo", "in_progress", "in_review", "done"]
TaskPriority = Literal["low", "medium", "high", "urgent"]
HealthRating = Literal["on_track", "at_risk", "critical"]
WorkloadLevel = Literal["balanced", "high", "overloaded"]


class ProjectInput(BaseModel):
    id: str = Field(..., min_length=1, max_length=80)
    project_key: str = Field(..., min_length=1, max_length=24)
    name: str = Field(..., min_length=1, max_length=200)
    status: ProjectStatus
    target_date: date


class TaskInput(BaseModel):
    id: str = Field(..., min_length=1, max_length=80)
    project_id: str = Field(..., min_length=1, max_length=80)
    title: str = Field(..., min_length=1, max_length=240)
    status: TaskStatus
    priority: TaskPriority
    assignee_name: str | None = Field(default=None, max_length=120)
    due_date: date
    created_at: str = Field(..., min_length=10, max_length=40)
    updated_at: str = Field(..., min_length=10, max_length=40)


class AnalyticsPayload(BaseModel):
    organization_id: str = Field(..., min_length=1, max_length=80)
    as_of_date: date | None = None
    projects: list[ProjectInput] = Field(default_factory=list, max_length=500)
    tasks: list[TaskInput] = Field(default_factory=list, max_length=5000)


class ProjectHealthItem(BaseModel):
    project_id: str
    project_key: str
    name: str
    status: ProjectStatus
    total_tasks: int
    completed_tasks: int
    overdue_tasks: int
    urgent_open_tasks: int
    completion_pct: float
    health_rating: HealthRating
    risk_score: int


class WorkloadItem(BaseModel):
    assignee: str
    assigned_tasks: int
    open_tasks: int
    in_progress_tasks: int
    completed_tasks: int
    overdue_tasks: int
    urgent_or_high_open: int
    load_level: WorkloadLevel


class CycleTimeReport(BaseModel):
    completed_sample_size: int
    avg_cycle_hours: float
    median_cycle_hours: float
    p90_cycle_hours: float
    min_cycle_hours: float
    max_cycle_hours: float


class DeliveryVelocityReport(BaseModel):
    total_tasks: int
    completed_tasks: int
    open_tasks: int
    overdue_tasks: int
    completion_rate_pct: float
    overdue_ratio_pct: float
    status_breakdown: dict[str, int]
    priority_breakdown: dict[str, int]


class OverviewAnalyticsResponse(BaseModel):
    organization_id: str
    as_of_date: str
    project_health: list[ProjectHealthItem]
    workload: list[WorkloadItem]
    cycle_time: CycleTimeReport
    delivery: DeliveryVelocityReport
