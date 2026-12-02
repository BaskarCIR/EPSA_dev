import os

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from app.core.config import settings
from app.api.v1.api import api_router
from sqlalchemy.exc import SQLAlchemyError
from app.core.database import Base, engine
from app.core.rate_limit import GlobalRateLimitMiddleware
from app.services.geoserver_service import set_geoserver_user_token

# --- Sentry initialization (optional if DSN provided) ---
try:
    # Do not initialize Sentry during local development
    if settings.SENTRY_DSN and (settings.SENTRY_ENVIRONMENT or "").lower() != "development":
        import sentry_sdk
        from sentry_sdk.integrations.fastapi import FastApiIntegration
        from sentry_sdk.integrations.starlette import StarletteIntegration

        sentry_sdk.init(
            dsn=settings.SENTRY_DSN,
            integrations=[FastApiIntegration(), StarletteIntegration()],
            traces_sample_rate=settings.SENTRY_TRACES_SAMPLE_RATE,
            environment=settings.SENTRY_ENVIRONMENT,
        )
except Exception:
    # Never block app startup because of Sentry
    pass

# Disable docs/schema endpoints in live environments. Either variable saying
# production is enough, so a mislabelled Sentry environment cannot expose them.
_live_names = {"production", "prod", "live"}
is_live_environment = (
    (settings.SENTRY_ENVIRONMENT or "").lower() in _live_names
    or os.getenv("APP_ENV", "").lower() in _live_names
)

app = FastAPI(
    title="EPSA Backend",
    description="Backend API for EPSA",
    version="1.0.0",
    docs_url=None if is_live_environment else "/docs",
    redoc_url=None if is_live_environment else "/redoc",
    openapi_url=None if is_live_environment else "/openapi.json",
)

# CORS middleware configuration
origins = [
    "http://localhost:5173",  # Vite dev server
    "http://127.0.0.1:5173",  # Alternative local address
    "http://localhost",
    "https://epsa.app/"
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS", "PATCH"],
    allow_headers=["*"],
    expose_headers=["*"],
    max_age=600,  # Cache preflight requests for 10 minutes
)

if settings.RATE_LIMIT_ENABLED:
    app.add_middleware(
        GlobalRateLimitMiddleware,
        requests_per_window=settings.RATE_LIMIT_REQUESTS_PER_WINDOW,
        window_seconds=settings.RATE_LIMIT_WINDOW_SECONDS,
        path_prefix=settings.RATE_LIMIT_PATH_PREFIX,
        redis_host=settings.REDIS_HOST,
        redis_port=settings.REDIS_PORT,
        redis_db=settings.REDIS_DB,
        redis_password=settings.REDIS_PASSWORD,
        redis_use_ssl=settings.REDIS_USE_SSL,
    )



@app.middleware("http")
async def geoserver_user_token(request: Request, call_next):
    """GeoServer calls made while serving a request run as its caller (see geoserver_service)."""
    set_geoserver_user_token(request.headers.get("Authorization"))
    return await call_next(request)


# Include API router
app.include_router(api_router, prefix="/api/v1")



@app.on_event("startup")
def on_startup_create_tables():
    """Ensure required tables exist (idempotent)."""
    try:
        # Import models that define tables before create_all so metadata is aware
        from app.models import api_usage_log  # noqa: F401
        from app.models import report_job  # noqa: F401
        from app.models import report_export_job  # noqa: F401
        from app.models import user_push_subscription  # noqa: F401
        from app.models import report_builder_document  # noqa: F401
        Base.metadata.create_all(bind=engine)
    except SQLAlchemyError:
        # Do not block app startup if create_all fails; logs will surface elsewhere
        pass

@app.get("/")
async def root():
    return "Welcome to EPSA Backend! Your server is up and running smoothly 🚀"


