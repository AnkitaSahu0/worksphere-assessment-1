"""Environment configuration for the WorkSphere FastAPI analytics service."""

from __future__ import annotations

import os
from dataclasses import dataclass


@dataclass(frozen=True)
class AnalyticsSettings:
    service_name: str
    version: str
    service_api_key: str
    jwt_secret: str
    port: int
    env: str


def load_settings() -> AnalyticsSettings:
    return AnalyticsSettings(
        service_name="worksphere-analytics",
        version=os.getenv("ANALYTICS_VERSION", "1.0.0"),
        service_api_key=os.getenv("ANALYTICS_SERVICE_KEY", "dev-analytics-service-key-2026"),
        jwt_secret=os.getenv("JWT_ACCESS_SECRET", "dev-only-worksphere-access-secret-key-2026"),
        port=int(os.getenv("ANALYTICS_PORT", "8001")),
        env=os.getenv("NODE_ENV", os.getenv("APP_ENV", "development")),
    )
