from datetime import datetime, timezone
from typing import Optional
import uuid

from sqlalchemy import Column, Integer, String, DateTime, Text
from sqlalchemy.dialects.postgresql import UUID, JSONB

from app.core.database import Base


class ReportJob(Base):
    __tablename__ = "epsa_report_jobs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    project_id = Column(String(255), nullable=False, index=True)
    organization_id = Column(String(255), nullable=False, index=True)
    user_id = Column(String(255), nullable=False, index=True)
    selected_sections = Column(JSONB, nullable=False)  # Array of section IDs
    project_type = Column(String(50), nullable=False)  # solar, bess, datacenter
    report_name = Column(String(512), nullable=False)  # user-provided label; null for legacy rows
    status = Column(String(50), nullable=False, index=True, default="queued")
    progress_completed = Column(Integer, nullable=True, default=0)
    progress_total = Column(Integer, nullable=True, default=0)
    progress_message = Column(Text, nullable=True)
    report_json_path = Column(Text, nullable=True)
    screenshots_path = Column(Text, nullable=True)
    error_message = Column(Text, nullable=True)
    created_at = Column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc)
    )
    completed_at = Column(DateTime(timezone=True), nullable=True)
