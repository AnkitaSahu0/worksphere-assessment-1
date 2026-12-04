"""Service-to-service authentication and tenant-scope verification."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import time
from dataclasses import dataclass

from fastapi import Header, Request, Security
from fastapi.security import APIKeyHeader, HTTPAuthorizationCredentials, HTTPBearer

from .config import AnalyticsSettings, load_settings
from .errors import AnalyticsApiError

api_key_scheme = APIKeyHeader(name="X-Service-Key", auto_error=False)
bearer_scheme = HTTPBearer(auto_error=False)


@dataclass(frozen=True)
class ServicePrincipal:
    auth_mode: str
    tenant_id: str | None


def _verify_hs256_jwt(token: str, secret: str) -> dict[str, object]:
    parts = token.split(".")
    if len(parts) != 3:
        raise AnalyticsApiError(401, "INVALID_TOKEN", "Malformed bearer token")

    signing_input = f"{parts[0]}.{parts[1]}".encode("ascii")
    expected_sig = hmac.new(secret.encode("utf-8"), signing_input, hashlib.sha256).digest()
    padding = "=" * (-len(parts[2]) % 4)
    try:
        provided_sig = base64.urlsafe_b64decode(parts[2] + padding)
        payload = json.loads(base64.urlsafe_b64decode(parts[1] + "=" * (-len(parts[1]) % 4)))
    except Exception as exc:
        raise AnalyticsApiError(401, "INVALID_TOKEN", "Malformed bearer token") from exc

    if not hmac.compare_digest(expected_sig, provided_sig):
        raise AnalyticsApiError(401, "INVALID_TOKEN", "Bearer token signature mismatch")

    exp = payload.get("exp")
    if isinstance(exp, (int, float)) and exp <= time.time():
        raise AnalyticsApiError(401, "TOKEN_EXPIRED", "Bearer token has expired")

    return payload


def require_service_auth(
    request: Request,
    x_service_key: str | None = Security(api_key_scheme),
    x_tenant_id: str | None = Header(default=None, alias="X-Tenant-Id"),
    bearer: HTTPAuthorizationCredentials | None = Security(bearer_scheme),
) -> ServicePrincipal:
    settings: AnalyticsSettings = getattr(request.app.state, "settings", None) or load_settings()

    if x_service_key is not None:
        if not x_service_key or not hmac.compare_digest(x_service_key, settings.service_api_key):
            raise AnalyticsApiError(401, "INVALID_SERVICE_KEY", "Invalid analytics service key")
        return ServicePrincipal(auth_mode="service_key", tenant_id=x_tenant_id)

    if bearer and bearer.credentials:
        claims = _verify_hs256_jwt(bearer.credentials, settings.jwt_secret)
        claim_org = claims.get("organizationId")
        org_str = str(claim_org) if isinstance(claim_org, str) and claim_org else x_tenant_id
        return ServicePrincipal(auth_mode="bearer_jwt", tenant_id=org_str)

    raise AnalyticsApiError(
        401,
        "ANALYTICS_AUTH_REQUIRED",
        "Service authentication credentials are required",
    )


def enforce_tenant_boundary(principal: ServicePrincipal, payload_org_id: str) -> None:
    """Reject cross-tenant analytics requests when caller principal binds a specific tenant."""
    if principal.tenant_id and principal.tenant_id != payload_org_id:
        raise AnalyticsApiError(
            403,
            "TENANT_MISMATCH",
            "Caller tenant scope does not match analytics payload organizationId",
        )
