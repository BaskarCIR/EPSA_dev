"""Reliable job queue for report and export jobs: Redis holds the in-flight state, Postgres the outcome.

Postgres (``epsa_report_jobs`` / ``epsa_report_export_jobs``) records only status transitions
(queued -> processing -> terminal). Everything that changes while a job runs lives in Redis:

- ``{queue}``             list of job ids waiting (the API pushes, a worker takes from the right);
- ``{queue}:processing``  list of job ids a worker has taken; an id leaves it only when the job is
                          finished, released or reaped, so a crash never loses a job;
- ``{queue}:lease:{id}``  owner of the job, with a TTL the worker's heartbeat keeps renewing;
- ``{queue}:job:{id}``    hash: attempts, owner, claimed_at, stage, cancel, failed sections, ...

If a worker dies its lease expires; the reaper (every worker runs it) then puts the job back in
the queue, or fails it once its attempts are spent. Each environment has its own Redis, so a
worker never sees another environment's jobs even when they share one Postgres.
"""

from __future__ import annotations

import json
import logging
import os
import socket
import time
import uuid
from typing import Any, Dict, List, Optional, Tuple

from app.services import report_job_status as js

logger = logging.getLogger(__name__)

REPORT = "report_jobs"
EXPORT = "report_export_jobs"
_QUEUES = (REPORT, EXPORT)

LEASE_SECONDS = int(os.getenv("REPORT_JOB_LEASE_SECONDS", "90"))
HEARTBEAT_SECONDS = int(os.getenv("REPORT_JOB_HEARTBEAT_SECONDS", "15"))
MAX_ATTEMPTS = int(os.getenv("REPORT_JOB_MAX_ATTEMPTS", "3"))
# An id seen in :processing without a lease is only reaped after this long (covers the moment
# between a worker taking it and writing its lease, and clock skew between workers).
ORPHAN_GRACE_SECONDS = int(os.getenv("REPORT_JOB_ORPHAN_GRACE_SECONDS", "30"))
JOB_STATE_TTL_SECONDS = 7 * 24 * 3600


class LeaseLost(Exception):
    """This worker no longer holds the job (its lease expired and the job was reaped or finished)."""


def new_worker_id(kind: str) -> str:
    return f"{kind}:{socket.gethostname()}:{os.getpid()}:{uuid.uuid4().hex[:6]}"


def _q(queue: str) -> str:
    if queue not in _QUEUES:
        raise ValueError(f"not a job queue: {queue}")
    return queue


def _keys(queue: str, job_id: str) -> Tuple[str, str]:
    return f"{_q(queue)}:lease:{job_id}", f"{queue}:job:{job_id}"


def _redis():
    from app.services.job_queue_service import _get_redis_client

    return _get_redis_client()


# Renew the lease only if we still own it; report a pending cancel.
_HEARTBEAT = """
if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 'lost' end
redis.call('EXPIRE', KEYS[1], tonumber(ARGV[2]))
redis.call('HSET', KEYS[2], 'heartbeat_at', ARGV[3])
if redis.call('HGET', KEYS[2], 'cancel') == '1' then return 'cancel' end
return 'ok'
"""

# Drop the lease if we own it and take the id off :processing. Returns 1 when we owned it.
_FINISH = """
if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end
redis.call('DEL', KEYS[1])
redis.call('LREM', KEYS[2], 0, ARGV[2])
redis.call('HSET', KEYS[3], 'finished_at', ARGV[3])
return 1
"""

# Put a job back at the front of the queue without spending an attempt (worker shutting down).
_RELEASE = """
if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end
redis.call('DEL', KEYS[1])
redis.call('LREM', KEYS[2], 0, ARGV[2])
redis.call('RPUSH', KEYS[3], ARGV[2])
redis.call('HINCRBY', KEYS[4], 'attempts', -1)
redis.call('HDEL', KEYS[4], 'owner')
return 1
"""

# Claim an orphan (in :processing, no lease, past the grace period). Only one reaper wins it.
_REAP = """
if redis.call('EXISTS', KEYS[1]) == 1 then return 0 end
local claimed = tonumber(redis.call('HGET', KEYS[3], 'claimed_at') or '0')
local seen = tonumber(redis.call('HGET', KEYS[3], 'orphan_seen_at') or '0')
local now = tonumber(ARGV[2])
local grace = tonumber(ARGV[3])
if now - claimed < grace then return 0 end
if seen == 0 then redis.call('HSET', KEYS[3], 'orphan_seen_at', ARGV[2]) return 0 end
if now - seen < grace then return 0 end
if redis.call('LREM', KEYS[2], 0, ARGV[1]) == 0 then return 0 end
redis.call('HDEL', KEYS[3], 'orphan_seen_at', 'owner')
return 1
"""


def push(queue: str, job_id: str) -> bool:
    """Queue a job (API side). Returns False when Redis is unavailable."""
    client = _redis()
    if not client:
        return False
    try:
        _, state = _keys(queue, job_id)
        pipe = client.pipeline()
        pipe.hsetnx(state, "attempts", 0)
        pipe.hsetnx(state, "max_attempts", MAX_ATTEMPTS)
        pipe.expire(state, JOB_STATE_TTL_SECONDS)
        pipe.lpush(queue, job_id)
        pipe.execute()
        return True
    except Exception as exc:
        logger.error("Could not queue %s %s: %s", queue, job_id, exc)
        return False


def claim(queue: str, worker_id: str, timeout: int = 5) -> Optional[Dict[str, Any]]:
    """Take the next job and lease it. Blocks up to ``timeout`` s. Returns the job state or None.

    The id moves atomically from the queue onto :processing, so it is never in neither list.
    """
    client = _redis()
    if not client:
        time.sleep(2)
        return None
    job_id = client.blmove(_q(queue), f"{queue}:processing", timeout, "RIGHT", "LEFT")
    if not job_id:
        return None
    lease, state = _keys(queue, job_id)
    now = time.time()
    pipe = client.pipeline()
    pipe.hset(state, mapping={"claimed_at": now, "heartbeat_at": now, "owner": worker_id})
    pipe.hdel(state, "orphan_seen_at")
    pipe.hsetnx(state, "max_attempts", MAX_ATTEMPTS)
    pipe.hincrby(state, "attempts", 1)
    pipe.expire(state, JOB_STATE_TTL_SECONDS)
    pipe.set(lease, worker_id, ex=LEASE_SECONDS)
    pipe.execute()
    info = job_state(queue, job_id)
    info["id"] = job_id
    return info


def heartbeat(queue: str, job_id: str, worker_id: str) -> str:
    """Renew the lease. Returns "ok", "cancel" (the user asked to stop) or "lost"."""
    client = _redis()
    if not client:
        return "ok"  # Redis blip: keep working; the lease TTL covers a few missed beats
    lease, state = _keys(queue, job_id)
    try:
        return client.eval(_HEARTBEAT, 2, lease, state, worker_id, LEASE_SECONDS, time.time())
    except Exception as exc:
        logger.warning("Heartbeat failed for %s %s: %s", queue, job_id, exc)
        return "ok"


def owns(queue: str, job_id: str, worker_id: str) -> bool:
    client = _redis()
    lease, _ = _keys(queue, job_id)
    return bool(client) and client.get(lease) == worker_id


def finish(queue: str, job_id: str, worker_id: str) -> bool:
    """Drop our lease and take the job off :processing. False when we no longer owned it."""
    client = _redis()
    if not client:
        return False
    lease, state = _keys(queue, job_id)
    return bool(client.eval(_FINISH, 3, lease, f"{queue}:processing", state, worker_id, job_id, time.time()))


def release(queue: str, job_id: str, worker_id: str) -> bool:
    """Give a job back to the front of the queue without spending an attempt."""
    client = _redis()
    if not client:
        return False
    lease, state = _keys(queue, job_id)
    return bool(client.eval(_RELEASE, 4, lease, f"{queue}:processing", queue, state, worker_id, job_id))


def reap(queue: str) -> List[Tuple[str, str]]:
    """Recover jobs whose worker died: back to the queue, or "failed" when attempts are spent.

    Returns (job_id, outcome) for each job it took; outcome is "queued" or "failed". The caller
    writes the failed outcome to Postgres (and refunds). Safe to run from every worker at once.
    """
    client = _redis()
    if not client:
        return []
    out: List[Tuple[str, str]] = []
    now = time.time()
    for job_id in client.lrange(f"{_q(queue)}:processing", 0, -1):
        lease, state = _keys(queue, job_id)
        if not client.eval(_REAP, 3, lease, f"{queue}:processing", state, job_id, now, ORPHAN_GRACE_SECONDS):
            continue
        info = job_state(queue, job_id)
        if info["attempts"] < info["max_attempts"]:
            client.rpush(queue, job_id)  # front of the queue: it has waited long enough
            out.append((job_id, js.QUEUED))
        else:
            out.append((job_id, js.FAILED))
        logger.warning("Reaper: %s %s worker stopped (attempt %s/%s) -> %s",
                       queue, job_id, info["attempts"], info["max_attempts"], out[-1][1])
    return out


def job_state(queue: str, job_id: str) -> Dict[str, Any]:
    """In-flight state of a job: attempts, stage, cancel, failed sections, last heartbeat."""
    client = _redis()
    raw: Dict[str, str] = {}
    if client:
        try:
            raw = client.hgetall(_keys(queue, job_id)[1]) or {}
        except Exception:
            raw = {}
    failed = raw.get("failed_sections")
    return {
        "attempts": int(raw.get("attempts") or 0),
        "max_attempts": int(raw.get("max_attempts") or MAX_ATTEMPTS),
        "stage": raw.get("stage") or None,
        "cancel": raw.get("cancel") == "1",
        "heartbeat_at": float(raw["heartbeat_at"]) if raw.get("heartbeat_at") else None,
        "failed_sections": json.loads(failed) if failed else [],
        "error_code": raw.get("error_code") or None,
        "refunded": raw.get("refunded") == "1",
    }


def set_state(queue: str, job_id: str, **fields: Any) -> None:
    """Record in-flight details (stage, failed sections, error code, ...). Best effort."""
    client = _redis()
    if not client or not fields:
        return
    mapping = {k: (json.dumps(v) if isinstance(v, (list, dict)) else ("1" if v is True else "0" if v is False else v))
               for k, v in fields.items() if v is not None}
    try:
        if mapping:
            client.hset(_keys(queue, job_id)[1], mapping=mapping)
    except Exception as exc:
        logger.warning("Could not record state for %s %s: %s", queue, job_id, exc)


def request_cancel(queue: str, job_id: str) -> str:
    """Ask a job to stop. Returns "dequeued" when it had not started (removed from the queue),
    "requested" when a worker holds it (it stops at its next heartbeat), or "unknown"."""
    client = _redis()
    if not client:
        return "unknown"
    if client.lrem(_q(queue), 0, job_id):
        return "dequeued"
    set_state(queue, job_id, cancel=True)
    return "requested" if client.exists(_keys(queue, job_id)[0]) else "unknown"


def is_tracked(queue: str, job_id: str) -> bool:
    """True when Redis still knows this job is waiting or running."""
    client = _redis()
    if not client:
        return True  # cannot tell; never treat a job as lost because Redis is down
    lease, _ = _keys(queue, job_id)
    return bool(client.exists(lease)) or job_id in client.lrange(queue, 0, -1) \
        or job_id in client.lrange(f"{queue}:processing", 0, -1)
