import firebase_admin
from firebase_admin import storage
from datetime import timedelta
import os
from app.core.config import settings
from typing import Optional
import logging

logger = logging.getLogger(__name__)

# GCS signed URL maximum lifetime (7 days) — used only where long TTL is acceptable.
SIGNED_URL_MAX_SECONDS = 7 * 24 * 60 * 60  # 604800
# Confidential report PDF/DOCX downloads: short-lived signed URL at token redemption.
REPORT_DOWNLOAD_URL_SECONDS = 5 * 60
REPORT_VIEW_URL_SECONDS = 60 * 60  # 1 hour

class StorageService:
    _instance = None
    _bucket = None

    @classmethod
    def get_instance(cls):
        if cls._instance is None:
            cls._instance = cls()
        return cls._instance

    def __init__(self):
        if not self._bucket:
            if not settings.FIREBASE_STORAGE_BUCKET:
                raise ValueError("Firebase storage bucket name not configured")
            
            app = firebase_admin.get_app()
            self._bucket = storage.bucket(settings.FIREBASE_STORAGE_BUCKET, app=app)

    def upload_file(
        self,
        file_bytes: bytes,
        filename: str,
        content_type: str,
        *,
        user_id: str = "",
        organization_id: str = "",
    ) -> str:
        """
        Upload to reports/{filename}. Sets ownership metadata for Storage Rules.
        Does not create firebaseStorageDownloadTokens (those bypass rules).
        """
        blob = self._bucket.blob(f"reports/{filename}")
        metadata = {}
        if user_id:
            metadata["userId"] = user_id
        if organization_id:
            metadata["organizationId"] = organization_id
        if metadata:
            blob.metadata = metadata
        blob.upload_from_string(file_bytes, content_type=content_type)
        return filename

    def get_file(self, filename: str) -> bytes:
        """
        Get a file from Firebase Storage
        """
        blob = self._bucket.blob(f"reports/{filename}")
        return blob.download_as_bytes()

    def delete_file(self, filename: str) -> bool:
        """
        Delete a file from Firebase Storage
        """
        try:
            blob = self._bucket.blob(f"reports/{filename}")
            blob.delete()
            return True
        except Exception:
            return False

    # New generic path-based helpers for non-report assets (e.g., constraint maps)
    def upload_bytes_to_path(self, file_bytes: bytes, path: str, content_type: str) -> str:
        """
        Upload bytes to an exact storage path (no automatic prefixing).
        Access via backend signed URLs only — no public download tokens.
        """
        blob = self._bucket.blob(path)
        timeout_seconds = int(os.getenv("FIREBASE_UPLOAD_TIMEOUT_SECONDS", "600"))
        chunk_mb = int(os.getenv("FIREBASE_UPLOAD_CHUNK_MB", "8"))
        if len(file_bytes) > 5 * 1024 * 1024:
            blob.chunk_size = max(1, chunk_mb) * 1024 * 1024

        blob.upload_from_string(
            file_bytes,
            content_type=content_type,
            timeout=timeout_seconds,
        )
        return path

    def get_file_by_path(self, path: str) -> bytes:
        """
        Download bytes from an exact storage path.
        """
        blob = self._bucket.blob(path)
        return blob.download_as_bytes()

    def delete_file_by_path(self, path: str) -> bool:
        """
        Delete a file at an exact storage path.
        """
        try:
            blob = self._bucket.blob(path)
            blob.delete()
            return True
        except Exception:
            return False

    def get_signed_url(
        self,
        path: str,
        expiration_seconds: int = REPORT_VIEW_URL_SECONDS,
        response_disposition: Optional[str] = None,
    ) -> Optional[str]:
        """
        Generate a signed URL for a Firebase Storage file.
        
        Args:
            path: Storage path (e.g., "IPAC_images/Abronia macrocarpa.jpg")
            expiration_seconds: URL expiration time in seconds (default 1 hour)
        
        Returns:
            Signed URL string or None if file doesn't exist
        """
        try:
            blob = self._bucket.blob(path)
            # Check if blob exists
            if not blob.exists():
                return None
            
            # Generate signed URL
            kwargs = {
                "expiration": timedelta(seconds=expiration_seconds),
                "method": "GET",
            }
            if response_disposition:
                kwargs["response_disposition"] = response_disposition
            url = blob.generate_signed_url(**kwargs)
            return url
        except Exception as e:
            logger.error(f"Error generating signed URL for {path}: {str(e)}")
            return None

    def upload_report_json(self, project_id: str, job_id: str, json_bytes: bytes) -> str:
        """Upload report JSON to projects/{projectId}/reports/{jobId}/report.json. Returns path."""
        path = f"projects/{project_id}/reports/{job_id}/report.json"
        return self.upload_bytes_to_path(json_bytes, path, content_type="application/json")

    def upload_screenshot(
        self, project_id: str, job_id: str, section_id: str, image_bytes: bytes, fmt: str = "jpeg"
    ) -> str:
        """Upload screenshot to projects/{projectId}/reports/{jobId}/screenshots/{sectionId}.{ext}. Returns path."""
        ext = "jpg" if fmt == "jpeg" else "png"
        content_type = "image/jpeg" if fmt == "jpeg" else "image/png"
        path = f"projects/{project_id}/reports/{job_id}/screenshots/{section_id}.{ext}"
        return self.upload_bytes_to_path(image_bytes, path, content_type=content_type)

    def upload_export_file(self, project_id: str, job_id: str, format: str, file_bytes: bytes) -> str:
        """Upload export file to projects/{projectId}/reports/{jobId}/exports/report.{format}. Returns path."""
        ext = "pdf" if format == "pdf" else "docx"
        path = f"projects/{project_id}/reports/{job_id}/exports/report.{ext}"
        content_type = "application/pdf" if format == "pdf" else "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        return self.upload_bytes_to_path(file_bytes, path, content_type=content_type)

    @staticmethod
    def export_logo_path(project_id: str, report_job_id: str, export_job_id: str) -> str:
        """Deterministic path for a per-export company logo (base64) shared by API and worker."""
        return f"projects/{project_id}/reports/{report_job_id}/exports/{export_job_id}_company_logo.b64"

    def upload_export_logo(
        self, project_id: str, report_job_id: str, export_job_id: str, logo_base64: str
    ) -> str:
        """Persist the cover-page company logo (base64 string) for the export worker to consume."""
        path = self.export_logo_path(project_id, report_job_id, export_job_id)
        return self.upload_bytes_to_path(
            logo_base64.encode("utf-8"), path, content_type="text/plain; charset=utf-8"
        )

    def get_export_logo(self, project_id: str, report_job_id: str, export_job_id: str) -> Optional[str]:
        """Return the stored company logo base64 string, or None if none was uploaded."""
        path = self.export_logo_path(project_id, report_job_id, export_job_id)
        try:
            return self.get_file_by_path(path).decode("utf-8")
        except Exception:
            return None

    # --- Chunked report storage helpers ---

    def upload_report_manifest(self, project_id: str, job_id: str, manifest_bytes: bytes) -> str:
        """Upload manifest.json with aggressive cache headers (immutable once written)."""
        path = f"projects/{project_id}/reports/{job_id}/manifest.json"
        blob = self._bucket.blob(path)
        blob.cache_control = "public, max-age=86400"
        blob.upload_from_string(manifest_bytes, content_type="application/json")
        return path

    def upload_report_section(self, project_id: str, job_id: str, section_id: str, section_bytes: bytes) -> str:
        """Upload a single section chunk with CDN-friendly cache headers."""
        path = f"projects/{project_id}/reports/{job_id}/sections/{section_id}.json"
        blob = self._bucket.blob(path)
        blob.cache_control = "public, max-age=86400"
        blob.upload_from_string(section_bytes, content_type="application/json")
        return path

    def file_exists(self, path: str) -> bool:
        """Check whether a file exists at the given storage path."""
        blob = self._bucket.blob(path)
        return blob.exists()

    def get_signed_url_unchecked(
        self,
        path: str,
        expiration_seconds: int = REPORT_VIEW_URL_SECONDS,
    ) -> str:
        """Generate a signed URL without checking existence (caller guarantees it exists)."""
        blob = self._bucket.blob(path)
        return blob.generate_signed_url(
            expiration=timedelta(seconds=expiration_seconds),
            method="GET",
        )


# Initialize storage service
storage_service = StorageService.get_instance()