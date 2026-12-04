"""Independently deployable FastAPI analytics service entry point."""

from __future__ import annotations

from datetime import datetime, timezone

from fastapi import Depends, FastAPI

from .analytics import (
    compute_cycle_time,
    compute_overview,
    compute_project_health,
    compute_workload,
)
from .config import AnalyticsSettings, load_settings
from .errors import register_exception_handlers
from .schemas import AnalyticsPayload
from .security import ServicePrincipal, enforce_tenant_boundary, require_service_auth


def create_app(settings: AnalyticsSettings | None = None) -> FastAPI:
    active_settings = settings or load_settings()
    app = FastAPI(
        title="WorkSphere Analytics Service",
        version=active_settings.version,
        description="Assessment 06 FastAPI microservice for project health, workload, cycle-time, and delivery analytics.",
    )
    app.state.settings = active_settings
    register_exception_handlers(app)

    @app.get("/health")
    def health() -> dict[str, str]:
        return {
            "status": "ok",
            "service": active_settings.service_name,
            "version": active_settings.version,
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }

    @app.get("/ready")
    def ready() -> dict[str, str]:
        return {
            "status": "ready",
            "service": active_settings.service_name,
            "authMode": "service-key-or-jwt",
        }

    @app.post("/api/v1/analytics/overview")
    def analytics_overview(
        payload: AnalyticsPayload,
        principal: ServicePrincipal = Depends(require_service_auth),
    ):
        enforce_tenant_boundary(principal, payload.organization_id)
        return {"data": compute_overview(payload).model_dump()}

    @app.post("/api/v1/analytics/project-health")
    def analytics_project_health(
        payload: AnalyticsPayload,
        principal: ServicePrincipal = Depends(require_service_auth),
    ):
        enforce_tenant_boundary(principal, payload.organization_id)
        return {"data": [item.model_dump() for item in compute_project_health(payload)]}

    @app.post("/api/v1/analytics/workload")
    def analytics_workload(
        payload: AnalyticsPayload,
        principal: ServicePrincipal = Depends(require_service_auth),
    ):
        enforce_tenant_boundary(principal, payload.organization_id)
        return {"data": [item.model_dump() for item in compute_workload(payload)]}

    @app.post("/api/v1/analytics/cycle-time")
    def analytics_cycle_time(
        payload: AnalyticsPayload,
        principal: ServicePrincipal = Depends(require_service_auth),
    ):
        enforce_tenant_boundary(principal, payload.organization_id)
        return {"data": compute_cycle_time(payload).model_dump()}

    return app


app = create_app()
