from pydantic_settings import BaseSettings
from typing import Optional
import os
from dotenv import load_dotenv
import json

load_dotenv()

class Settings(BaseSettings):
    # Database settings
    POSTGRES_USER: str = os.getenv("POSTGRES_USER", "")
    POSTGRES_PASSWORD: str = os.getenv("POSTGRES_PASSWORD", "")
    POSTGRES_HOST: str = os.getenv("POSTGRES_HOST", "")
    POSTGRES_PORT: str = os.getenv("POSTGRES_PORT", "5432")
    POSTGRES_DB: str = os.getenv("POSTGRES_DB", "")
    
    @property
    def DATABASE_URL(self) -> str:
        # SQLAlchemy 2.1 treats a bare postgresql:// URL as psycopg v3.
        # The app installs psycopg2-binary, so name that driver explicitly.
        return (
            f"postgresql+psycopg2://{self.POSTGRES_USER}:{self.POSTGRES_PASSWORD}"
            f"@{self.POSTGRES_HOST}:{self.POSTGRES_PORT}/{self.POSTGRES_DB}"
        )

    # Firebase configuration
    FIREBASE_CREDENTIALS_PATH: str = os.getenv("FIREBASE_CREDENTIALS_PATH", "")
    FIREBASE_PROJECT_ID: str = os.getenv("FIREBASE_PROJECT_ID", "")
    FIREBASE_STORAGE_BUCKET: str = os.getenv("FIREBASE_STORAGE_BUCKET", "")  # Allow override via env var
    
    def __init__(self, **kwargs):
        super().__init__(**kwargs)
        # Load Firebase storage bucket from credentials file if not set in env
        if not self.FIREBASE_STORAGE_BUCKET and self.FIREBASE_CREDENTIALS_PATH:
            if not os.path.exists(self.FIREBASE_CREDENTIALS_PATH):
                raise ValueError(f"Firebase credentials file not found at {self.FIREBASE_CREDENTIALS_PATH}")
            try:
                with open(self.FIREBASE_CREDENTIALS_PATH) as f:
                    creds = json.load(f)
                    self.FIREBASE_STORAGE_BUCKET = creds.get('storageBucket', '')
                    if not self.FIREBASE_STORAGE_BUCKET:
                        raise ValueError("Storage bucket name not found in Firebase credentials")
            except json.JSONDecodeError:
                raise ValueError(f"Invalid JSON in Firebase credentials file at {self.FIREBASE_CREDENTIALS_PATH}")
            except Exception as e:
                raise ValueError(f"Error reading Firebase credentials: {str(e)}")
        self._validate_security_settings()

    def _validate_security_settings(self) -> None:
        environment = os.getenv("APP_ENV", os.getenv("NODE_ENV", "development")).lower()
        is_production = environment in {"production", "prod"}
        if is_production and (not self.SECRET_KEY or self.SECRET_KEY == "your-secret-key"):
            raise ValueError("JWT_SECRET_KEY must be set to a strong secret in production")

    # ReportAll settings
    REPORTALL_CLIENT_KEY: str = os.getenv("REPORTALL_CLIENT_KEY", "")

    # ReportAll API limits - simplified approach
    REPORTALL_MAX_POLYGONS_PER_PROJECT: int = int(os.getenv("REPORTALL_MAX_POLYGONS_PER_PROJECT", "15"))
    REPORTALL_MAX_PARCELS_PER_POLYGON: int = int(os.getenv("REPORTALL_MAX_PARCELS_PER_POLYGON", "10"))
    REPORTALL_ENABLE_LIMITS: bool = os.getenv("REPORTALL_ENABLE_LIMITS", "true").lower() == "true"
    REPORTALL_ENABLE_FALLBACK_SEARCH: bool = os.getenv("REPORTALL_ENABLE_FALLBACK_SEARCH", "true").lower() == "true"
    # Minimum fraction of parcel area that must fall inside a drawn/uploaded AOI (0.25 = 25%)
    PARCEL_MIN_OVERLAP_RATIO: float = float(os.getenv("PARCEL_MIN_OVERLAP_RATIO", "0.25"))

    # Twilio settings
    TWILIO_ACCOUNT_SID: str = os.getenv("TWILIO_ACCOUNT_SID", "")
    TWILIO_AUTH_TOKEN: str = os.getenv("TWILIO_AUTH_TOKEN", "")
    TWILIO_PHONE_NUMBER: str = os.getenv("TWILIO_PHONE_NUMBER", "")
    TWILIO_VERIFY_SERVICE_ID: str = os.getenv("TWILIO_VERIFY_SERVICE_ID", "")

    # JWT settings
    SECRET_KEY: str = os.getenv("JWT_SECRET_KEY", "")
    ALGORITHM: str = os.getenv("JWT_ALGORITHM", "HS256")
    ACCESS_TOKEN_EXPIRE_MINUTES: int = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "30"))

    # Base URL for PVWatts.
    #
    # NREL retired the nrel.gov domain and moved to nlr.gov; developer.nrel.gov
    # stopped resolving entirely on 29 May 2026, which is why every call was
    # failing with "getaddrinfo failed". The API key is unchanged - only the
    # domain moved. Verified against the new host: PVWatts v8.5.0, HTTP 200, no
    # errors. Still overridable for a proxy or mirror.
    PVWATTS_BASE_URL: str = os.getenv(
        "PVWATTS_BASE_URL", "https://developer.nlr.gov/api/pvwatts/v8.json"
    )

    # NREL settings. Set from the environment only; a key in code is a leaked key.
    NREL_API_KEY: str = os.getenv("NREL_API_KEY", "")

    # Mapbox settings
    MAPBOX_ACCESS_TOKEN: str = os.getenv("MAPBOX_ACCESS_TOKEN", "")
    MAPBOX_STYLE_URL: str = os.getenv("MAPBOX_STYLE_URL", "mapbox://styles/mapbox/satellite-v9")
    GOOGLE_MAPS_API_KEY: str = os.getenv("GOOGLE_MAPS_API_KEY", "")

    # Claude: report text (Executive Summary project overview, Observations & Recommendations).
    # Without a key the report keeps its template text.
    CLAUDE_API_KEY: Optional[str] = os.getenv("CLAUDE_API_KEY") or None
    CLAUDE_MODEL: str = os.getenv("CLAUDE_MODEL", "claude-haiku-5-5")


    
    # Redis settings
    REDIS_HOST: str = os.getenv("REDIS_HOST", "localhost")
    REDIS_PORT: int = int(os.getenv("REDIS_PORT", "6379"))
    REDIS_DB: int = int(os.getenv("REDIS_DB", "0"))
    REDIS_PASSWORD: Optional[str] = os.getenv("REDIS_PASSWORD", None)
    REDIS_USE_SSL: bool = os.getenv("REDIS_USE_SSL", "false").lower() == "true"

    # API rate limiting settings
    RATE_LIMIT_ENABLED: bool = os.getenv("RATE_LIMIT_ENABLED", "true").lower() == "true"
    RATE_LIMIT_REQUESTS_PER_WINDOW: int = int(os.getenv("RATE_LIMIT_REQUESTS_PER_WINDOW", "120"))
    RATE_LIMIT_WINDOW_SECONDS: int = int(os.getenv("RATE_LIMIT_WINDOW_SECONDS", "60"))
    RATE_LIMIT_PATH_PREFIX: str = os.getenv("RATE_LIMIT_PATH_PREFIX", "/")

    # Phone OTP send throttle (each send can cost a Twilio SMS)
    PHONE_OTP_SEND_LIMIT_PER_PHONE: int = int(os.getenv("PHONE_OTP_SEND_LIMIT_PER_PHONE", "5"))
    PHONE_OTP_SEND_LIMIT_PER_IP: int = int(os.getenv("PHONE_OTP_SEND_LIMIT_PER_IP", "20"))
    PHONE_OTP_SEND_WINDOW_SECONDS: int = int(os.getenv("PHONE_OTP_SEND_WINDOW_SECONDS", "3600"))

    # Email settings (Hostinger/SMTP by default; override via envs)
    SMTP_SERVER: str = os.getenv("SMTP_SERVER", "smtp.hostinger.com")
    SMTP_PORT: int = int(os.getenv("SMTP_PORT", "465"))
    EMAIL_USER: str = os.getenv("EMAIL_USER", "")  # SMTP auth user (e.g., support@epsa.app)
    EMAIL_PASS: str = os.getenv("EMAIL_PASS", "")  # SMTP auth password
    FROM_NAME: str = os.getenv("FROM_NAME", "EPSA Platform")
    FROM_EMAIL: str = os.getenv("FROM_EMAIL", "")  # Optional: different visible From (e.g., updates@epsa.app)
    ADMIN_EMAIL: str = os.getenv("ADMIN_EMAIL", "")
    # Public web app origin used for links in emails (no trailing slash).
    APP_URL: str = os.getenv("APP_URL", "https://epsa.app")

    # Internal tools (Report Builder) are limited to this organization.
    CIR_ORGANIZATION_ID: str = os.getenv("CIR_ORGANIZATION_ID", "IjodGY4SLGS8oDbRclfR")

    # Error alerting settings
    ERROR_ALERTS_ENABLED: bool = os.getenv("ERROR_ALERTS_ENABLED", "false").lower() == "true"
    ERROR_ALERT_EMAILS: str = os.getenv("ERROR_ALERT_EMAILS", "")  # comma-separated list; fallback to ADMIN_EMAIL if empty
    ERROR_ALERT_MIN_INTERVAL_SEC: int = int(os.getenv("ERROR_ALERT_MIN_INTERVAL_SEC", "300"))  # throttle duplicate alerts (default 5 min)

    # Sentry settings
    SENTRY_DSN: str = os.getenv("SENTRY_DSN", "")
    SENTRY_TRACES_SAMPLE_RATE: float = float(os.getenv("SENTRY_TRACES_SAMPLE_RATE", "0.1"))
    SENTRY_ENVIRONMENT: str = os.getenv("SENTRY_ENVIRONMENT", os.getenv("NODE_ENV", "development"))

    # Stripe Environment
    STRIPE_ENVIRONMENT: str = os.getenv("STRIPE_ENVIRONMENT", "sandbox")  # 'sandbox' or 'live'
    
    # Stripe settings - Sandbox (Test mode)
    STRIPE_SECRET_KEY: str = os.getenv("STRIPE_SECRET_KEY", "")
    STRIPE_PUBLISHABLE_KEY: str = os.getenv("STRIPE_PUBLISHABLE_KEY", "")
    STRIPE_WEBHOOK_SECRET: str = os.getenv("STRIPE_WEBHOOK_SECRET", "")
    
    # Stripe settings - Live (Production)
    STRIPE_SECRET_KEY_LIVE: str = os.getenv("STRIPE_SECRET_KEY_LIVE", "")
    STRIPE_PUBLISHABLE_KEY_LIVE: str = os.getenv("STRIPE_PUBLISHABLE_KEY_LIVE", "")
    STRIPE_WEBHOOK_SECRET_LIVE: str = os.getenv("STRIPE_WEBHOOK_SECRET_LIVE", "")
    
    # Stripe Price IDs - Sandbox (Test mode)
    STRIPE_PRO_PRICE_ID_SANDBOX: str = os.getenv("STRIPE_PRO_PRICE_ID_SANDBOX", "")
    STRIPE_PREMIUM_PRICE_ID_SANDBOX: str = os.getenv("STRIPE_PREMIUM_PRICE_ID_SANDBOX", "")
    STRIPE_REPORT_PRICE_ID_SANDBOX: str = os.getenv("STRIPE_REPORT_PRICE_ID_SANDBOX", "")
    STRIPE_CREDIT_PRICE_ID_SANDBOX: str = os.getenv("STRIPE_CREDIT_PRICE_ID_SANDBOX", "")
    
    # Stripe Price IDs - Live (Production)
    STRIPE_PRO_PRICE_ID_LIVE: str = os.getenv("STRIPE_PRO_PRICE_ID_LIVE", "")
    STRIPE_PREMIUM_PRICE_ID_LIVE: str = os.getenv("STRIPE_PREMIUM_PRICE_ID_LIVE", "")
    STRIPE_REPORT_PRICE_ID_LIVE: str = os.getenv("STRIPE_REPORT_PRICE_ID_LIVE", "")
    STRIPE_CREDIT_PRICE_ID_LIVE: str = os.getenv("STRIPE_CREDIT_PRICE_ID_LIVE", "")
    
    # Stripe Price IDs - Basic-plan layer packs.
    # Three packs x three billing options; see backend/docs/STRIPE_LAYER_PACKS_SETUP.md.
    # MONTHLY = monthly on a 12-month commitment, ANNUAL = paid upfront for 12 months,
    # FLEX = one month only, no commitment.
    STRIPE_PACK_EXPLORER_MONTHLY_PRICE_ID_SANDBOX: str = os.getenv("STRIPE_PACK_EXPLORER_MONTHLY_PRICE_ID_SANDBOX", "")
    STRIPE_PACK_EXPLORER_ANNUAL_PRICE_ID_SANDBOX: str = os.getenv("STRIPE_PACK_EXPLORER_ANNUAL_PRICE_ID_SANDBOX", "")
    STRIPE_PACK_EXPLORER_FLEX_PRICE_ID_SANDBOX: str = os.getenv("STRIPE_PACK_EXPLORER_FLEX_PRICE_ID_SANDBOX", "")
    STRIPE_PACK_INFRASTRUCTURE_MONTHLY_PRICE_ID_SANDBOX: str = os.getenv("STRIPE_PACK_INFRASTRUCTURE_MONTHLY_PRICE_ID_SANDBOX", "")
    STRIPE_PACK_INFRASTRUCTURE_ANNUAL_PRICE_ID_SANDBOX: str = os.getenv("STRIPE_PACK_INFRASTRUCTURE_ANNUAL_PRICE_ID_SANDBOX", "")
    STRIPE_PACK_INFRASTRUCTURE_FLEX_PRICE_ID_SANDBOX: str = os.getenv("STRIPE_PACK_INFRASTRUCTURE_FLEX_PRICE_ID_SANDBOX", "")
    STRIPE_PACK_MARKET_INTELLIGENCE_MONTHLY_PRICE_ID_SANDBOX: str = os.getenv("STRIPE_PACK_MARKET_INTELLIGENCE_MONTHLY_PRICE_ID_SANDBOX", "")
    STRIPE_PACK_MARKET_INTELLIGENCE_ANNUAL_PRICE_ID_SANDBOX: str = os.getenv("STRIPE_PACK_MARKET_INTELLIGENCE_ANNUAL_PRICE_ID_SANDBOX", "")
    STRIPE_PACK_MARKET_INTELLIGENCE_FLEX_PRICE_ID_SANDBOX: str = os.getenv("STRIPE_PACK_MARKET_INTELLIGENCE_FLEX_PRICE_ID_SANDBOX", "")

    STRIPE_PACK_EXPLORER_MONTHLY_PRICE_ID_LIVE: str = os.getenv("STRIPE_PACK_EXPLORER_MONTHLY_PRICE_ID_LIVE", "")
    STRIPE_PACK_EXPLORER_ANNUAL_PRICE_ID_LIVE: str = os.getenv("STRIPE_PACK_EXPLORER_ANNUAL_PRICE_ID_LIVE", "")
    STRIPE_PACK_EXPLORER_FLEX_PRICE_ID_LIVE: str = os.getenv("STRIPE_PACK_EXPLORER_FLEX_PRICE_ID_LIVE", "")
    STRIPE_PACK_INFRASTRUCTURE_MONTHLY_PRICE_ID_LIVE: str = os.getenv("STRIPE_PACK_INFRASTRUCTURE_MONTHLY_PRICE_ID_LIVE", "")
    STRIPE_PACK_INFRASTRUCTURE_ANNUAL_PRICE_ID_LIVE: str = os.getenv("STRIPE_PACK_INFRASTRUCTURE_ANNUAL_PRICE_ID_LIVE", "")
    STRIPE_PACK_INFRASTRUCTURE_FLEX_PRICE_ID_LIVE: str = os.getenv("STRIPE_PACK_INFRASTRUCTURE_FLEX_PRICE_ID_LIVE", "")
    STRIPE_PACK_MARKET_INTELLIGENCE_MONTHLY_PRICE_ID_LIVE: str = os.getenv("STRIPE_PACK_MARKET_INTELLIGENCE_MONTHLY_PRICE_ID_LIVE", "")
    STRIPE_PACK_MARKET_INTELLIGENCE_ANNUAL_PRICE_ID_LIVE: str = os.getenv("STRIPE_PACK_MARKET_INTELLIGENCE_ANNUAL_PRICE_ID_LIVE", "")
    STRIPE_PACK_MARKET_INTELLIGENCE_FLEX_PRICE_ID_LIVE: str = os.getenv("STRIPE_PACK_MARKET_INTELLIGENCE_FLEX_PRICE_ID_LIVE", "")

    # Legacy/fallback Price IDs (for backward compatibility)
    STRIPE_PRO_PRICE_ID: str = os.getenv("STRIPE_PRO_PRICE_ID", "")
    STRIPE_PREMIUM_PRICE_ID: str = os.getenv("STRIPE_PREMIUM_PRICE_ID", "")
    STRIPE_REPORT_PRICE_ID: str = os.getenv("STRIPE_REPORT_PRICE_ID", "")
    STRIPE_CREDIT_PRICE_ID: str = os.getenv("STRIPE_CREDIT_PRICE_ID", "")
    # Optional launch coupon (e.g. 25% off Pro/Premium). Applied server-side on checkout.
    STRIPE_LAUNCH_COUPON_ID: str = os.getenv("STRIPE_LAUNCH_COUPON_ID", "")

    class Config:
        case_sensitive = True

settings = Settings()

# Before any raster work: a PostGIS PROJ_LIB on the machine would break rasterio CRS lookups.
from app.core.proj_env import ensure_compatible_proj_data  # noqa: E402

ensure_compatible_proj_data()
 