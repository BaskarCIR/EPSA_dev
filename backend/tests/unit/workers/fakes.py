"""Recording fakes for the job lease (Redis) and job status store (Postgres) used by the workers."""

from __future__ import annotations

from typing import Any, Dict, List, Optional


class FakeLease:
    REPORT = "report_jobs"
    EXPORT = "report_export_jobs"
    HEARTBEAT_SECONDS = 0.02

    def __init__(self, heartbeat: str = "ok", owns: bool = True):
        self.heartbeat_result = heartbeat
        self.owner = owns
        self.calls: List[tuple] = []
        self.state: Dict[str, Any] = {}

    def heartbeat(self, queue, job_id, worker_id):
        self.calls.append(("heartbeat", job_id))
        return self.heartbeat_result

    def owns(self, queue, job_id, worker_id):
        return self.owner

    def finish(self, queue, job_id, worker_id):
        self.calls.append(("finish", job_id))
        return True

    def release(self, queue, job_id, worker_id):
        self.calls.append(("release", job_id))
        return True

    def set_state(self, queue, job_id, **fields):
        self.state.update(fields)

    def job_state(self, queue, job_id):
        return {"cancel": bool(self.state.get("cancel")), "attempts": 1, "max_attempts": 3}

    def named(self, name):
        return [c for c in self.calls if c[0] == name]


class FakeJobs:
    """Stands in for report_job_service: records every status write."""

    def __init__(self, report=None):
        self.report = report
        self.writes: List[Dict[str, Any]] = []
        self.ended: List[Dict[str, Any]] = []

    def get_report(self, job_id):
        return self.report

    def mark_report(self, job_id, **fields):
        self.writes.append(fields)
        return True

    def mark_export(self, job_id, **fields):
        self.writes.append(fields)
        return True

    async def end_report(self, job_id, status, *, error_code: Optional[str] = None,
                         message: Optional[str] = None, **fields):
        self.ended.append({"status": status, "error_code": error_code, "message": message, **fields})
        return True

    @property
    def final(self) -> Dict[str, Any]:
        return self.ended[-1] if self.ended else {}

    def last(self, key):
        for write in reversed(self.writes):
            if key in write:
                return write[key]
        return None
