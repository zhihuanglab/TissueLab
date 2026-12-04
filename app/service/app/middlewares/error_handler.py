import json
from typing import Any

from starlette.exceptions import HTTPException as StarletteHTTPException

from fastapi import Request
from fastapi.responses import JSONResponse

from app.core.errors import AppError, AppErrors
from app.core.logger import logger
from app.core.response import error_response, permission_denied_response


def _detail_to_message(detail: Any) -> str:
    """Normalize HTTPException.detail to a single string for AppResponse.message."""
    if detail is None:
        return "Unknown error"
    if isinstance(detail, str):
        return detail
    try:
        return json.dumps(detail, ensure_ascii=False)
    except (TypeError, ValueError):
        return str(detail)


def _log_handled(kind: str, status_code: int, what: str) -> None:
    """A 4xx is the caller's condition (a store not written yet, a bad path),
    answered as designed; only a 5xx is a fault worth an ERROR line."""
    log = logger.error if status_code >= 500 else logger.info
    log(f"Caught {kind}: {status_code} - {what}")


async def error_handler(request: Request, exc: Exception):
    path = request.url.path
    is_api = path.startswith("/api")

    if not is_api and isinstance(exc, StarletteHTTPException) and getattr(exc, "status_code", None) == 404:
        return JSONResponse(
            status_code=404,
            content={"detail": "Not Found"},
        )

    if isinstance(exc, AppError):
        _log_handled("AppError", exc.status_code, f"{exc.error_code} - {exc.message}")
        if is_api:
            if exc.status_code in (401, 403):
                return permission_denied_response(
                    access_mode="unauthenticated" if exc.status_code == 401 else "forbidden",
                    operation="access resource",
                    request_id=request.headers.get("X-Request-ID") or "",
                    error_code=str(exc.error_code or "ACCESS_DENIED"),
                )
            return error_response(
                message=exc.message,
                code=exc.status_code,
                request_id=request.headers.get("X-Request-ID") or "",
                error_code=str(exc.error_code or "APP_ERROR"),
                data=getattr(exc, "data", None) or {},
            )
        return JSONResponse(
            status_code=exc.status_code,
            content={
                "error": {
                    "code": exc.error_code,
                    "message": exc.message,
                },
            },
        )

    if isinstance(exc, StarletteHTTPException):
        _log_handled("HTTPException", exc.status_code, str(exc.detail))
        if is_api:
            if exc.status_code in (401, 403):
                return permission_denied_response(
                    access_mode="unauthenticated" if exc.status_code == 401 else "forbidden",
                    operation="access resource",
                    request_id=request.headers.get("X-Request-ID"),
                    error_code="AUTH_TOKEN_REQUIRED" if exc.status_code == 401 else "ACCESS_DENIED",
                )
            return error_response(
                message=_detail_to_message(exc.detail),
                code=exc.status_code,
                request_id=request.headers.get("X-Request-ID") or "",
                error_code="HTTP_%s" % exc.status_code,
            )
        return JSONResponse(
            status_code=exc.status_code,
            content={"detail": exc.detail},
        )

    logger.error(f"Caught unknown error: {exc}", exc_info=exc)
    error = AppErrors.SERVER_INTERNAL_ERROR()
    if is_api:
        return error_response(
            message=error.message,
            code=error.status_code,
            request_id=request.headers.get("X-Request-ID") or "",
            error_code=str(error.error_code or "SERVER_INTERNAL_ERROR"),
        )
    return JSONResponse(
        status_code=error.status_code,
        content={
            "error": {
                "code": error.error_code,
                "message": error.message,
            },
        },
    )
