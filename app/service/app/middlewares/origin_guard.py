"""Keep web pages other than the TissueLab renderer away from the service.

The service has no authentication and treats every caller as the local user,
who may read, write and run code anywhere their account can. So the browser
is the boundary: any page the user opens could otherwise call it, and with a
JSON body, a preflight or a WebSocket it could also read the answers.

Two checks, on HTTP and WebSocket alike, ahead of CORS:

* Origin. Browsers send it on every cross-origin request, every non-GET and
  every WebSocket handshake. Allowed are the renderer (a loopback host on a
  renderer port, see TL_RENDERER_PORTS), the service's own pages (same host
  and port as the request), origins listed in TL_ALLOWED_ORIGINS, and callers
  that send none (Electron's main process, task nodes, curl). "null" (sandboxed
  iframes, file pages in a browser) is refused.
* Host, while the service listens on loopback only. A DNS-rebound name
  (evil.example -> 127.0.0.1) makes the attacker's page same-origin, so it sends
  no Origin on GET, but its Host is still evil.example.

A plain GET with no Origin (an <img> or a link on another site) still gets
through; the browser does not let that page read the answer.
"""

from __future__ import annotations

import json
import os
from functools import lru_cache
from typing import Optional
from urllib.parse import urlparse

from starlette.middleware.cors import CORSMiddleware
from starlette.types import ASGIApp, Receive, Scope, Send

from app.core.logger import logger

LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1"}
# Electron serves the renderer on the first free port from 3000 (100 tries) and
# passes the one it got; `next dev` defaults to 3000. TL_RENDERER_PORTS
# ("3000-3099", "3000,4000", ...) changes the set.
DEFAULT_RENDERER_PORTS = "3000-3099"


def renderer_ports() -> frozenset:
    return _parse_ports(os.getenv("TL_RENDERER_PORTS") or DEFAULT_RENDERER_PORTS)


@lru_cache(maxsize=4)
def _parse_ports(spec: str) -> frozenset:
    ports = set()
    for part in spec.split(","):
        low, _, high = part.strip().partition("-")
        try:
            ports.update(range(int(low), int(high or low) + 1))
        except ValueError:
            continue
    return frozenset(ports)


def _extra_origins() -> set:
    raw = os.getenv("TL_ALLOWED_ORIGINS") or ""
    return {o.strip().rstrip("/").lower() for o in raw.split(",") if o.strip()}


def _split_host(value: str) -> tuple[Optional[str], Optional[int]]:
    """'localhost:5001' / '[::1]:5001' / '127.0.0.1' -> (host, port)."""
    try:
        parsed = urlparse(f"//{value}")
        return parsed.hostname, parsed.port
    except ValueError:
        return None, None


def origin_allowed(origin: Optional[str], host_header: Optional[str] = None) -> bool:
    if origin is None or origin.startswith("file://"):
        return True
    if origin.rstrip("/").lower() in _extra_origins():
        return True
    try:
        parsed = urlparse(origin)
        host, port = parsed.hostname, parsed.port
    except ValueError:
        return False
    if parsed.scheme not in ("http", "https") or host not in LOCAL_HOSTS:
        return False
    if port in renderer_ports():
        return True
    # The service's own pages (e.g. /api/v1/docs) call it same-origin.
    if host_header:
        own_host, own_port = _split_host(host_header)
        return own_host == host and own_port == port
    return False


def host_allowed(host_header: Optional[str]) -> bool:
    if not host_header:
        return True  # HTTP/1.0 clients; browsers always send Host
    host, _ = _split_host(host_header)
    return host in LOCAL_HOSTS


def _header(scope: Scope, name: bytes) -> Optional[str]:
    for key, value in scope.get("headers") or ():
        if key == name:
            return value.decode("latin-1")
    return None


class LocalOriginCORSMiddleware(CORSMiddleware):
    """CORS answers only for the origins OriginGuardMiddleware lets through."""

    def __init__(self, app: ASGIApp, **kwargs) -> None:
        kwargs.pop("allow_origins", None)
        kwargs.pop("allow_origin_regex", None)
        super().__init__(app, allow_origins=[], **kwargs)

    def is_allowed_origin(self, origin: str) -> bool:
        return origin_allowed(origin)


class OriginGuardMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    @staticmethod
    def _check_host() -> bool:
        # main.py sets TL_LOOPBACK_ONLY=0 when told to listen beyond loopback.
        return os.getenv("TL_LOOPBACK_ONLY", "1") != "0"

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] not in ("http", "websocket"):
            await self.app(scope, receive, send)
            return

        origin = _header(scope, b"origin")
        host = _header(scope, b"host")
        reason = None
        if self._check_host() and not host_allowed(host):
            reason = "host"
        elif not origin_allowed(origin, host):
            reason = "origin"

        if reason is None:
            await self.app(scope, receive, send)
            return

        logger.warning(
            "[origin-guard] refused %s %s: %s %r",
            scope["type"], scope.get("path"), reason, origin if reason == "origin" else host,
        )
        if scope["type"] == "websocket":
            # Closing before accept makes the server answer the handshake with 403.
            await send({"type": "websocket.close", "code": 1008})
            return
        body = json.dumps({
            "code": 403,
            "message": "This service only answers the TissueLab app.",
            "data": {"error_code": "ORIGIN_FORBIDDEN"},
        }).encode()
        await send({
            "type": "http.response.start",
            "status": 403,
            "headers": [
                (b"content-type", b"application/json"),
                (b"content-length", str(len(body)).encode()),
                (b"cache-control", b"no-store"),
            ],
        })
        await send({"type": "http.response.body", "body": body})

