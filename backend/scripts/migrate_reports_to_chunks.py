"""
Batch migration script: split existing monolithic report.json files into
per-section chunks with a manifest for fast frontend loading.

Usage:
    python -m scripts.migrate_reports_to_chunks [--dry-run] [--limit N]

Safe to re-run (idempotent) — skips reports that already have a manifest.json.
"""

import argparse
import json
import logging
import sys
import os

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.core.database import SessionLocal
from app.models.report_job import ReportJob
from app.services.storage_service import storage_service
from sqlalchemy import select

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
logger = logging.getLogger(__name__)


def migrate_job(job: ReportJob, dry_run: bool = False) -> bool:
    """Migrate a single report job to chunked format. Returns True if migrated."""
    project_id = job.project_id
    job_id = str(job.id)
    manifest_path = f"projects/{project_id}/reports/{job_id}/manifest.json"

    if storage_service.file_exists(manifest_path):
        return False  # Already migrated

    if not job.report_json_path:
        logger.warning(f"  Job {job_id}: no report_json_path, skipping")
        return False

    try:
        file_bytes = storage_service.get_file_by_path(job.report_json_path)
        data = json.loads(file_bytes.decode("utf-8"))
    except Exception as e:
        logger.error(f"  Job {job_id}: failed to download report.json: {e}")
        return False

    sections = data.get("sections") or {}
    screenshots = data.get("screenshots") or {}

    if not sections:
        logger.warning(f"  Job {job_id}: no sections found in report.json, skipping")
        return False

    if dry_run:
        logger.info(f"  [DRY RUN] Would migrate job {job_id}: {len(sections)} sections")
        return True

    for sec_id, sec_value in sections.items():
        sec_bytes = json.dumps(sec_value, default=str).encode("utf-8")
        storage_service.upload_report_section(project_id, job_id, sec_id, sec_bytes)

    manifest = {
        "project_id": data.get("project_id", project_id),
        "project_type": data.get("project_type"),
        "sections_available": list(sections.keys()),
        "screenshots": screenshots,
    }
    manifest_bytes = json.dumps(manifest, default=str).encode("utf-8")
    storage_service.upload_report_manifest(project_id, job_id, manifest_bytes)

    logger.info(f"  Job {job_id}: migrated {len(sections)} sections")
    return True


def main():
    parser = argparse.ArgumentParser(description="Migrate report jobs to chunked storage format")
    parser.add_argument("--dry-run", action="store_true", help="Log what would be migrated without uploading")
    parser.add_argument("--limit", type=int, default=0, help="Max number of jobs to process (0 = all)")
    args = parser.parse_args()

    db = SessionLocal()
    try:
        stmt = (
            select(ReportJob)
            .where(ReportJob.status == "completed")
            .where(ReportJob.report_json_path.isnot(None))
            .order_by(ReportJob.completed_at.desc())
        )
        if args.limit > 0:
            stmt = stmt.limit(args.limit)

        jobs = db.execute(stmt).scalars().all()
        logger.info(f"Found {len(jobs)} completed report jobs to check")

        migrated = 0
        skipped = 0
        failed = 0

        for job in jobs:
            try:
                if migrate_job(job, dry_run=args.dry_run):
                    migrated += 1
                else:
                    skipped += 1
            except Exception as e:
                logger.error(f"  Job {job.id}: unexpected error: {e}")
                failed += 1

        logger.info(
            f"Done. Migrated: {migrated}, Already done/skipped: {skipped}, Failed: {failed}"
        )
    finally:
        db.close()


if __name__ == "__main__":
    main()
