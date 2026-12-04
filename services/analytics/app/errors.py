"""Safe error classes and exception handlers that never leak stack traces or secrets."""

from __future__ import annotations

from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse


class AnalyticsApiError(Exception):
    def __init__(
        self,
        status_code: int,
        code: str,
        message: str,
        *,
        details: dict[str, Any] | None = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.details = details


def register_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(AnalyticsApiError)
    async def handle_domain_error(_request: Request, exc: AnalyticsApiError) -> JSONResponse:
        error_body: dict[str, Any] = {"code": exc.code, "message": exc.message}
        if exc.details:
            error_body["details"] = exc.details
        return JSONResponse(status_code=exc.status_code, content={"error": error_body})

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(_request: Request, exc: RequestValidationError) -> JSONResponse:
        field_errors: dict[str, list[str]] = {}
        for err in exc.errors():
            loc = ".".join(str(part) for part in err.get("loc", []) if part != "body") or "payload"
            field_errors.setdefault(loc, []).append(str(err.get("msg", "Invalid value")))
        return JSONResponse(
            status_code=422,
            content={
                "error": {
                    "code": "VALIDATION_ERROR",
                    "message": "Invalid analytics request payload",
                    "details": field_errors,
                }
            },
        )

    @app.exception_handler(Exception)
    async def handle_unexpected_error(_request: Request, _exc: Exception) -> JSONResponse:
        return JSONResponse(
            status_code=500,
            content={
                "error": {
                    "code": "INTERNAL_ANALYTICS_ERROR",
                    "message": "An unexpected analytics error occurred.",
                }
            },
        )
