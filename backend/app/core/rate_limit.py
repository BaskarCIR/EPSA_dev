import time
from typing import Set

import redis
from fastapi import Request
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import JSONResponse, Response


class GlobalRateLimitMiddleware(BaseHTTPMiddleware):
    def __init__(
        self,
        app,
        requests_per_window: int,
        window_seconds: int,
        path_prefix: str = "/",
        redis_host: str = "localhost",
        redis_port: int = 6379,
        redis_db: int = 0,
        redis_password: str | None = None,
        redis_use_ssl: bool = False,
        exempt_paths: Set[str] | None = None,
    ) -> None:
        super().__init__(app)
        self.requests_per_window = max(1, int(requests_per_window))
        self.window_seconds = max(1, int(window_seconds))
        self.path_prefix = self._normalize_path_prefix(path_prefix)
        self.exempt_paths = exempt_paths or set()
        self.redis_client = self._build_redis_client(
            redis_host=redis_host,
            redis_port=redis_port,
            redis_db=redis_db,
            redis_password=redis_password,
            redis_use_ssl=redis_use_ssl,
        )

    async def dispatch(self, request: Request, call_next) -> Response:
        request_path = request.url.path
        if not request_path.startswith(self.path_prefix):
            return await call_next(request)

        if request_path in self.exempt_paths or request.method == "OPTIONS":
            return await call_next(request)

        client_key = self._get_client_key(request)
        now_seconds = int(time.time())
        window_bucket = now_seconds // self.window_seconds
        redis_key = f"rate_limit:{window_bucket}:{client_key}"
        retry_after = self.window_seconds - (now_seconds % self.window_seconds)

        try:
            current_count = int(self.redis_client.incr(redis_key))
            if current_count == 1:
                self.redis_client.expire(redis_key, self.window_seconds + 1)
        except Exception:
            # Fail open if Redis has a transient issue.
            return await call_next(request)

        if current_count > self.requests_per_window:
            return JSONResponse(
                status_code=429,
                content={"detail": "Rate limit exceeded. Please try again shortly."},
                headers={
                    "Retry-After": str(max(1, retry_after)),
                    "X-RateLimit-Limit": str(self.requests_per_window),
                    "X-RateLimit-Remaining": "0",
                },
            )

        remaining = max(0, self.requests_per_window - current_count)
        response = await call_next(request)
        response.headers["X-RateLimit-Limit"] = str(self.requests_per_window)
        response.headers["X-RateLimit-Remaining"] = str(remaining)
        return response

    @staticmethod
    def _get_client_key(request: Request) -> str:
        forwarded_for = request.headers.get("x-forwarded-for", "")
        if forwarded_for:
            return forwarded_for.split(",")[0].strip()

        if request.client and request.client.host:
            return request.client.host

        return "unknown"

    @staticmethod
    def _normalize_path_prefix(path_prefix: str) -> str:
        raw = (path_prefix or "/").strip()
        if raw.lower() == "root":
            return "/"
        if not raw.startswith("/"):
            raw = f"/{raw}"
        if len(raw) > 1 and raw.endswith("/"):
            raw = raw.rstrip("/")
        return raw or "/"

    @staticmethod
    def _build_redis_client(
        redis_host: str,
        redis_port: int,
        redis_db: int,
        redis_password: str | None,
        redis_use_ssl: bool,
    ) -> redis.Redis:
        connection_params = {
            "host": redis_host,
            "port": redis_port,
            "db": redis_db,
            "decode_responses": True,
            "socket_connect_timeout": 5,
            "socket_timeout": 5,
            "retry_on_timeout": True,
            "health_check_interval": 30,
        }

        if redis_password and str(redis_password).strip():
            connection_params["password"] = str(redis_password).strip()
        if redis_use_ssl:
            connection_params["ssl"] = True
            connection_params["ssl_cert_reqs"] = None

        return redis.Redis(**connection_params)
