"""
Job Queue Service - Redis connection, job enqueueing and the notify fingerprint.

Workers claim jobs through report_job_lease (leased, crash-safe); this module only queues them.
"""

import logging
from typing import Optional

import redis
from app.core.config import settings

logger = logging.getLogger(__name__)

REPORT_JOBS_QUEUE = "report_jobs"
REPORT_EXPORT_JOBS_QUEUE = "report_export_jobs"

# Ephemeral: which browser/device started the job (FCM token fingerprint). Not stored on epsa_report_jobs.
REPORT_JOB_NOTIFY_FP_KEY = "report_job_notify_fp:{job_id}"
REPORT_JOB_NOTIFY_FP_TTL_SEC = 7 * 24 * 3600  # 7 days (job should finish sooner; TTL is cleanup)
# Ephemeral: the requesting user's Firebase JWT, for a worker outside Docker to call the public GeoServer.
REPORT_JOB_USER_TOKEN_KEY = "report_job_user_token:{job_id}"
REPORT_JOB_USER_TOKEN_TTL_SEC = 3600  # a Firebase ID token's lifetime; useless after that


def _get_redis_client() -> Optional[redis.Redis]:
    """Get Redis client for job queue."""
    try:
        redis_host = getattr(settings, "REDIS_HOST", "localhost")
        redis_port = getattr(settings, "REDIS_PORT", 6379)
        redis_db = getattr(settings, "REDIS_DB", 0)
        redis_password = getattr(settings, "REDIS_PASSWORD", None)
        redis_use_ssl = getattr(settings, "REDIS_USE_SSL", False)

        connection_params = {
            "host": redis_host,
            "port": redis_port,
            "db": redis_db,
            "decode_responses": True,
            "socket_connect_timeout": 5,
            "socket_timeout": 60,  # Longer than the blocking BLMOVE in report_job_lease.claim
        }
        if redis_password and str(redis_password).strip():
            connection_params["password"] = str(redis_password).strip()
        if redis_use_ssl:
            connection_params["ssl"] = True
            connection_params["ssl_cert_reqs"] = None

        client = redis.Redis(**connection_params)
        client.ping()
        return client
    except Exception as e:
        logger.error(f"Redis job queue connection failed: {e}")
        return None


def set_report_job_notify_fingerprint(job_id: str, fingerprint: Optional[str]) -> bool:
    """
    Store SHA-256 hex fingerprint for the device that requested report generation.
    Worker reads this to send FCM only to the matching token (see pop_report_job_notify_fingerprint).
    """
    fp = (fingerprint or "").strip().lower()
    if not fp:
        return True
    if len(fp) != 64 or any(c not in "0123456789abcdef" for c in fp):
        logger.warning("Ignoring invalid notify_fcm_fingerprint for job %s (expected 64 hex chars)", job_id)
        return True
    client = _get_redis_client()
    if not client:
        logger.warning("Redis unavailable; cannot store notify fingerprint for job %s", job_id)
        return False
    try:
        key = REPORT_JOB_NOTIFY_FP_KEY.format(job_id=str(job_id))
        client.set(key, fp, ex=REPORT_JOB_NOTIFY_FP_TTL_SEC)
        return True
    except Exception as e:
        logger.error("Failed to store notify fingerprint for job %s: %s", job_id, e)
        return False


def set_report_job_user_token(job_id: str, authorization: Optional[str]) -> None:
    """Store the request's JWT for the job (Redis only, never Postgres)."""
    token = (authorization or "").strip()
    if token.lower().startswith("bearer "):
        token = token[7:].strip()
    client = _get_redis_client() if token else None
    if not client:
        return
    try:
        client.set(REPORT_JOB_USER_TOKEN_KEY.format(job_id=str(job_id)), token, ex=REPORT_JOB_USER_TOKEN_TTL_SEC)
    except Exception as e:
        logger.error("Failed to store user token for job %s: %s", job_id, e)


def get_report_job_user_token(job_id: str) -> Optional[str]:
    client = _get_redis_client()
    if not client:
        return None
    try:
        return client.get(REPORT_JOB_USER_TOKEN_KEY.format(job_id=str(job_id))) or None
    except Exception as e:
        logger.error("Failed to read user token for job %s: %s", job_id, e)
        return None


def pop_report_job_notify_fingerprint(job_id: str) -> Optional[str]:
    """Return stored fingerprint and delete the key (one-shot). None if missing or Redis down."""
    client = _get_redis_client()
    if not client:
        return None
    key = REPORT_JOB_NOTIFY_FP_KEY.format(job_id=str(job_id))
    try:
        pipe = client.pipeline()
        pipe.get(key)
        pipe.delete(key)
        got, _ = pipe.execute()
        if isinstance(got, str) and got.strip():
            return got.strip().lower()
        return None
    except Exception as e:
        logger.error("Failed to pop notify fingerprint for job %s: %s", job_id, e)
        return None


def enqueue_report_job(job_id: str) -> bool:
    """Queue a report job for the workers. Returns True if successful."""
    from app.services import report_job_lease

    ok = report_job_lease.push(report_job_lease.REPORT, str(job_id))
    if ok:
        logger.info(f"Enqueued report job {job_id}")
    return ok


def enqueue_export_job(job_id: str) -> bool:
    """Queue an export job for the workers. Returns True if successful."""
    from app.services import report_job_lease

    ok = report_job_lease.push(report_job_lease.EXPORT, str(job_id))
    if ok:
        logger.info(f"Enqueued export job {job_id}")
    return ok
