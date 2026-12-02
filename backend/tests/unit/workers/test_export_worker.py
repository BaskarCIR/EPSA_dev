"""Unit tests for export_worker (mocked I/O, faked lease and job store).

The export worker is an assembler: it reads the stored report and lays it out, without calling
Firestore or downloading images for reports that stored them at generation.
"""

import json
import uuid
from contextlib import ExitStack
from unittest.mock import AsyncMock, MagicMock, patch

from app.services import report_assembly
from app.workers import export_worker
from tests.unit.workers.conftest_workers import make_export_job, make_report_job, mock_db_session
from tests.unit.workers.fakes import FakeJobs, FakeLease

MANIFEST = {
    "sections_available": ["executive_summary"],
    "screenshots": {},
    "project_type": "solar",
    "assets": {"https://iso.example/map.png": "projects/p/reports/r/assets/abc"},
    "project": {"name": "Stored Name", "location": "Stored County, TX", "project_type": "solar"},
}


def _storage(files):
    storage = MagicMock()
    storage.get_file_by_path.side_effect = lambda path: files[path]
    storage.get_export_logo.return_value = None
    storage.upload_export_file.return_value = "projects/p/exports/out.pdf"
    return storage


def _run(session, storage, *, lease=None, pdf=None, docx=None, firestore=None):
    jobs, lease = FakeJobs(), lease or FakeLease()
    pdf = pdf or MagicMock(return_value=b"%PDF")
    docx = docx or MagicMock(return_value=b"DOCX")
    firestore = firestore or AsyncMock(return_value={"projectName": "Live", "projectLocation": "Austin, TX"})
    seen_images = {}

    def build(report_json, name, location, fmt, company_logo=None):
        seen_images["during_build"] = dict(report_assembly._assets.get())
        return MagicMock(project_name=name, location=location)

    def render(req):
        seen_images["during_render"] = report_assembly.image_bytes("https://iso.example/map.png")
        return pdf(req)

    ew = "app.workers.export_worker"
    with ExitStack() as stack:
        for target, value in [
            (f"{ew}.SessionLocal", MagicMock(return_value=session)),
            (f"{ew}.storage_service", storage),
            (f"{ew}.jobs", jobs),
            (f"{ew}.lease", lease),
            (f"{ew}.build_report_request", MagicMock(side_effect=build)),
            (f"{ew}.DatabaseService.get_document", firestore),
            ("app.services.storage_service.storage_service", storage),
            ("app.api.v1.endpoints.reports.create_pdf_report", MagicMock(side_effect=render)),
            ("app.api.v1.endpoints.reports.create_word_report", docx),
        ]:
            stack.enter_context(patch(target, value))
        ok = export_worker._process_export_job(str(session.export_id))
    return ok, jobs, lease, seen_images, firestore


def _session(export_job, report_job):
    session = mock_db_session(export_job, report_job)
    session.export_id = export_job.id if export_job else uuid.uuid4()
    return session


def test_missing_export_job_is_dropped():
    ok, jobs, lease, _, _ = _run(_session(None, None), _storage({}))
    assert ok is False and jobs.writes == [] and lease.named("finish")


def test_missing_report_data_fails():
    export_job = make_export_job(uuid.uuid4())
    ok, jobs, lease, _, _ = _run(_session(export_job, None), _storage({}))
    assert ok is False and jobs.last("status") == "failed"
    assert jobs.last("error_message") == "Report data not found" and lease.named("finish")


def test_pdf_is_assembled_from_stored_report_only():
    report_id = uuid.uuid4()
    export_job = make_export_job(report_id, format="pdf")
    report_job = make_report_job(id=report_id, report_json_path="projects/p/reports/r/manifest.json")
    prefix = f"projects/{report_job.project_id}/reports/{report_id}"
    storage = _storage({
        f"{prefix}/manifest.json": json.dumps(MANIFEST).encode(),
        f"{prefix}/sections/executive_summary.json": b'{"data": {}}',
        "projects/p/reports/r/assets/abc": b"PNGBYTES",
    })
    ok, jobs, lease, seen, firestore = _run(_session(export_job, report_job), storage)
    assert ok is True and jobs.last("status") == "completed"
    assert jobs.last("file_path") == "projects/p/exports/out.pdf" and lease.named("finish")
    firestore.assert_not_called()  # project details came from the manifest
    assert seen["during_render"] == b"PNGBYTES"  # the stored copy, not a download
    assert report_assembly._assets.get() == {}  # cleared after the export


def test_older_report_reads_project_from_firestore():
    report_id = uuid.uuid4()
    export_job = make_export_job(report_id, format="docx")
    report_job = make_report_job(id=report_id, report_json_path="projects/p/reports/r.json")
    storage = _storage({"projects/p/reports/r.json": b'{"sections": {}, "screenshots": {}}'})
    docx = MagicMock(return_value=b"DOCX")
    ok, jobs, _, _, firestore = _run(_session(export_job, report_job), storage, docx=docx)
    assert ok is True and docx.called
    firestore.assert_called_once()


def test_lost_lease_does_not_publish_the_file():
    report_id = uuid.uuid4()
    export_job = make_export_job(report_id)
    report_job = make_report_job(id=report_id, report_json_path="projects/p/reports/r.json")
    storage = _storage({"projects/p/reports/r.json": b'{"sections": {}, "screenshots": {}}'})
    ok, jobs, _, _, _ = _run(_session(export_job, report_job), storage, lease=FakeLease(owns=False))
    assert ok is False and storage.upload_export_file.call_count == 0
    assert jobs.last("status") == "processing"  # left to the worker that owns it now


def test_exception_marks_failed():
    report_id = uuid.uuid4()
    export_job = make_export_job(report_id)
    report_job = make_report_job(id=report_id, report_json_path="projects/p/reports/r.json")
    storage = _storage({})
    storage.get_file_by_path.side_effect = RuntimeError("storage down")
    ok, jobs, lease, _, _ = _run(_session(export_job, report_job), storage)
    assert ok is False and jobs.last("status") == "failed"
    assert "storage down" in jobs.last("error_message") and lease.named("finish")
