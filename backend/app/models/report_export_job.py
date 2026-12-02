from datetime import datetime, timezone
from typing import Optional
import uuid

from sqlalchemy import Column, String, DateTime, Text
from sqlalchemy.dialects.postgresql import UUID

from app.core.database import Base


class ReportExportJob(Base):
    __tablename__ = "epsa_report_export_jobs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    report_job_id = Column(UUID(as_uuid=True), nullable=False, index=True)
    format = Column(String(20), nullable=False)  # pdf, docx
    status = Column(String(50), nullable=False, index=True, default="queued")
    file_path = Column(Text, nullable=True)
    error_message = Column(Text, nullable=True)
    created_at = Column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc)
    )
    completed_at = Column(DateTime(timezone=True), nullable=True)
