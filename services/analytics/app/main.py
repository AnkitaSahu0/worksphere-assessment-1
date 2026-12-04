"""Independently deployable FastAPI analytics service entry point."""

from __future__ import annotations

from datetime import datetime, timezone

from fastapi import Depends, FastAPI, Request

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

ANALYTICS_RESPONSES = {
    401: {
        "description": "Missing or invalid X-Service-Key or Bearer JWT",
        "content": {
            "application/json": {
                "example": {
                    "error": {
                        "code": "ANALYTICS_AUTH_REQUIRED",
                        "message": "Service authentication credentials are required",
                    }
                }
            }
        },
    },
    403: {
        "description": "Cross-tenant mismatch between caller X-Tenant-Id/JWT claim and payload organization_id",
        "content": {
            "application/json": {
                "example": {
                    "error": {
                        "code": "TENANT_MISMATCH",
                        "message": "Caller tenant scope does not match analytics payload organizationId",
                    }
                }
            }
        },
    },
    422: {
        "description": "Pydantic payload validation failed",
        "content": {
            "application/json": {
                "example": {
                    "error": {
                        "code": "VALIDATION_ERROR",
                        "message": "Invalid analytics request payload",
                        "details": {"tasks.0.status": ["Input should be 'todo', 'in_progress', 'in_review' or 'done'"]},
                    }
                }
            }
        },
    },
}


def create_app(settings: AnalyticsSettings | None = None) -> FastAPI:
    active_settings = settings or load_settings()
    app = FastAPI(
        title="WorkSphere Analytics Service",
        version=active_settings.version,
        description=(
            "Assessment 06 & 13 FastAPI microservice for project health, workload, "
            "cycle-time percentiles, and delivery velocity analytics. "
            "Requires `X-Service-Key` or Bearer HS256 JWT plus matching tenant scope."
        ),
        openapi_tags=[
            {"name": "Probes", "description": "Service liveness and readiness probes"},
            {"name": "Analytics v1", "description": "Authenticated multi-tenant delivery analytics"},
        ],
    )
    app.state.settings = active_settings
    register_exception_handlers(app)

    @app.middleware("http")
    async def add_version_header(request: Request, call_next):
        response = await call_next(request)
        response.headers["X-API-Version"] = "v1"
        return response

    @app.get("/health", tags=["Probes"])
    def health() -> dict[str, str]:
        return {
            "status": "ok",
            "service": active_settings.service_name,
            "version": active_settings.version,
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }

    @app.get("/ready", tags=["Probes"])
    def ready() -> dict[str, str]:
        return {
            "status": "ready",
            "service": active_settings.service_name,
            "authMode": "service-key-or-jwt",
        }

    @app.post(
        "/api/v1/analytics/overview",
        tags=["Analytics v1"],
        responses=ANALYTICS_RESPONSES,
    )
    def analytics_overview(
        payload: AnalyticsPayload,
        principal: ServicePrincipal = Depends(require_service_auth),
    ):
        enforce_tenant_boundary(principal, payload.organization_id)
        return {"data": compute_overview(payload).model_dump()}

    @app.post(
        "/api/v1/analytics/project-health",
        tags=["Analytics v1"],
        responses=ANALYTICS_RESPONSES,
    )
    def analytics_project_health(
        payload: AnalyticsPayload,
        principal: ServicePrincipal = Depends(require_service_auth),
    ):
        enforce_tenant_boundary(principal, payload.organization_id)
        return {"data": [item.model_dump() for item in compute_project_health(payload)]}

    @app.post(
        "/api/v1/analytics/workload",
        tags=["Analytics v1"],
        responses=ANALYTICS_RESPONSES,
    )
    def analytics_workload(
        payload: AnalyticsPayload,
        principal: ServicePrincipal = Depends(require_service_auth),
    ):
        enforce_tenant_boundary(principal, payload.organization_id)
        return {"data": [item.model_dump() for item in compute_workload(payload)]}

    @app.post(
        "/api/v1/analytics/cycle-time",
        tags=["Analytics v1"],
        responses=ANALYTICS_RESPONSES,
    )
    def analytics_cycle_time(
        payload: AnalyticsPayload,
        principal: ServicePrincipal = Depends(require_service_auth),
    ):
        enforce_tenant_boundary(principal, payload.organization_id)
        return {"data": compute_cycle_time(payload).model_dump()}

    return app


app = create_app()
