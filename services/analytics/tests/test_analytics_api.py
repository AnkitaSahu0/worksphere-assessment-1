from __future__ import annotations

import base64
import hashlib
import hmac
import json
import time

from fastapi import APIRouter
from fastapi.testclient import TestClient

from app.config import AnalyticsSettings
from app.main import create_app


def _make_settings() -> AnalyticsSettings:
    return AnalyticsSettings(
        service_name="worksphere-analytics",
        version="1.0.0",
        service_api_key="test-analytics-key-2026",
        jwt_secret="test-jwt-secret-2026",
        port=8001,
        env="test",
    )


def _sign_jwt(claims: dict[str, object], secret: str) -> str:
    header = base64.urlsafe_b64encode(json.dumps({"alg": "HS256", "typ": "JWT"}).encode()).rstrip(b"=")
    body = base64.urlsafe_b64encode(json.dumps(claims).encode()).rstrip(b"=")
    sig_input = header + b"." + body
    sig = base64.urlsafe_b64encode(hmac.new(secret.encode(), sig_input, hashlib.sha256).digest()).rstrip(b"=")
    return f"{header.decode()}.{body.decode()}.{sig.decode()}"


SAMPLE_PAYLOAD = {
    "organization_id": "org-bharat-001",
    "as_of_date": "2026-12-04",
    "projects": [
        {
            "id": "prj-1",
            "project_key": "WEB",
            "name": "Customer Portal Redesign",
            "status": "active",
            "target_date": "2026-12-28",
        },
        {
            "id": "prj-2",
            "project_key": "CLOUD",
            "name": "Cloud Migration",
            "status": "at_risk",
            "target_date": "2026-12-15",
        },
    ],
    "tasks": [
        {
            "id": "tsk-1",
            "project_id": "prj-1",
            "title": "Build SSO login header",
            "status": "done",
            "priority": "high",
            "assignee_name": "Priya Nair",
            "due_date": "2026-12-02",
            "created_at": "2026-12-01T09:00:00Z",
            "updated_at": "2026-12-02T09:00:00Z",
        },
        {
            "id": "tsk-2",
            "project_id": "prj-2",
            "title": "Zero-downtime queue drain",
            "status": "in_progress",
            "priority": "urgent",
            "assignee_name": "Vikram Deshmukh",
            "due_date": "2026-12-01",
            "created_at": "2026-11-30T10:00:00Z",
            "updated_at": "2026-12-03T10:00:00Z",
        },
        {
            "id": "tsk-3",
            "project_id": "prj-1",
            "title": "Checklist docs",
            "status": "todo",
            "priority": "low",
            "assignee_name": "Priya Nair",
            "due_date": "2026-12-10",
            "created_at": "2026-12-02T10:00:00Z",
            "updated_at": "2026-12-02T10:00:00Z",
        },
    ],
}


def test_health_and_readiness_endpoints() -> None:
    client = TestClient(create_app(_make_settings()))
    assert client.get("/health").status_code == 200
    ready = client.get("/ready")
    assert ready.status_code == 200
    assert ready.json()["status"] == "ready"


def test_main_success_path_with_service_key_and_bearer_jwt() -> None:
    settings = _make_settings()
    client = TestClient(create_app(settings))

    res = client.post(
        "/api/v1/analytics/overview",
        json=SAMPLE_PAYLOAD,
        headers={"X-Service-Key": settings.service_api_key, "X-Tenant-Id": "org-bharat-001"},
    )
    assert res.status_code == 200
    data = res.json()["data"]
    assert data["delivery"]["total_tasks"] == 3
    assert data["delivery"]["completed_tasks"] == 1
    assert data["delivery"]["overdue_tasks"] == 1
    assert data["cycle_time"]["avg_cycle_hours"] == 24.0
    assert data["project_health"][0]["project_key"] == "CLOUD"
    assert data["project_health"][0]["health_rating"] in ("at_risk", "critical")

    jwt_token = _sign_jwt(
        {"sub": "usr-1", "organizationId": "org-bharat-001", "exp": int(time.time()) + 300},
        settings.jwt_secret,
    )
    workload_res = client.post(
        "/api/v1/analytics/workload",
        json=SAMPLE_PAYLOAD,
        headers={"Authorization": f"Bearer {jwt_token}"},
    )
    assert workload_res.status_code == 200
    assert len(workload_res.json()["data"]) == 2


def test_invalid_payload_returns_structured_422_validation_error() -> None:
    settings = _make_settings()
    client = TestClient(create_app(settings))
    bad_payload = {
        "organization_id": "",
        "projects": [],
        "tasks": [
            {
                "id": "tsk-bad",
                "project_id": "prj-1",
                "title": "Bad",
                "status": "invalid_state",
                "priority": "urgent",
                "due_date": "not-a-date",
                "created_at": "2026-12-01T00:00:00Z",
                "updated_at": "2026-12-01T00:00:00Z",
            }
        ],
    }

    res = client.post(
        "/api/v1/analytics/overview",
        json=bad_payload,
        headers={"X-Service-Key": settings.service_api_key},
    )
    assert res.status_code == 422
    body = res.json()
    assert body["error"]["code"] == "VALIDATION_ERROR"
    assert "details" in body["error"]


def test_auth_and_tenant_boundary_enforcement() -> None:
    settings = _make_settings()
    client = TestClient(create_app(settings))

    # Missing credentials -> 401
    unauth = client.post("/api/v1/analytics/overview", json=SAMPLE_PAYLOAD)
    assert unauth.status_code == 401
    assert unauth.json()["error"]["code"] == "ANALYTICS_AUTH_REQUIRED"

    # Wrong key -> 401
    bad_key = client.post(
        "/api/v1/analytics/overview",
        json=SAMPLE_PAYLOAD,
        headers={"X-Service-Key": "wrong-key"},
    )
    assert bad_key.status_code == 401
    assert "test-analytics-key-2026" not in bad_key.text

    # Cross-tenant mismatch -> 403
    mismatch = client.post(
        "/api/v1/analytics/overview",
        json=SAMPLE_PAYLOAD,
        headers={"X-Service-Key": settings.service_api_key, "X-Tenant-Id": "org-nakshatra-002"},
    )
    assert mismatch.status_code == 403
    assert mismatch.json()["error"]["code"] == "TENANT_MISMATCH"


def test_failure_path_unexpected_exception_hides_stack_trace() -> None:
    settings = _make_settings()
    app = create_app(settings)

    boom_router = APIRouter()

    @boom_router.get("/api/v1/analytics/boom-test")
    def trigger_boom():
        raise RuntimeError("sensitive internal db connection string secret")

    app.include_router(boom_router)
    client = TestClient(app, raise_server_exceptions=False)

    res = client.get("/api/v1/analytics/boom-test")
    assert res.status_code == 500
    body = res.json()
    assert body["error"]["code"] == "INTERNAL_ANALYTICS_ERROR"
    assert "Traceback" not in res.text
    assert "sensitive internal" not in res.text


def test_openapi_swagger_documentation_and_version_header() -> None:
    client = TestClient(create_app(_make_settings()))

    spec_res = client.get("/openapi.json")
    assert spec_res.status_code == 200
    assert spec_res.headers.get("X-API-Version") == "v1"
    spec = spec_res.json()
    schemes = spec["components"]["securitySchemes"]
    assert "APIKeyHeader" in schemes
    assert "HTTPBearer" in schemes
    responses = spec["paths"]["/api/v1/analytics/overview"]["post"]["responses"]
    assert "401" in responses
    assert "403" in responses
    assert "422" in responses

    docs_res = client.get("/docs")
    assert docs_res.status_code == 200
    assert "SwaggerUIBundle" in docs_res.text
