"""Stored appendix report documents (Report Builder, CIR only)."""

from datetime import datetime, timezone
import uuid

from sqlalchemy import JSON, Column, DateTime, Integer, String, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB

from app.core.database import Base


def _now():
    return datetime.now(timezone.utc)


class ReportBuilderDocument(Base):
    """Legacy: the first Report Builder stored one (Phase I ESA) report per project here.

    Kept read-only: such a report is copied into ``ReportBuilderReport`` the first
    time it is opened (see report_builder.py ``_find_report``).
    """

    __tablename__ = "epsa_report_builder_documents"

    id = Column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    project_id = Column(String(255), nullable=False, unique=True, index=True)
    organization_id = Column(String(255), nullable=False, index=True)
    created_by = Column(String(255), nullable=False)
    updated_by = Column(String(255), nullable=False)
    version = Column(Integer, nullable=False, default=1)
    document = Column(JSON().with_variant(JSONB, "postgresql"), nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False, default=_now)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=_now, onupdate=_now)


class ReportBuilderTemplate(Base):
    """An organization's own report template (built-in templates live in code)."""

    __tablename__ = "epsa_report_builder_templates"

    id = Column(String(64), primary_key=True, default=lambda: uuid.uuid4().hex)
    organization_id = Column(String(255), nullable=False, index=True)
    name = Column(String(80), nullable=False)
    description = Column(String(300), nullable=False, default="")
    created_by = Column(String(255), nullable=False)
    updated_by = Column(String(255), nullable=False)
    version = Column(Integer, nullable=False, default=1)
    body = Column(JSON().with_variant(JSONB, "postgresql"), nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False, default=_now)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=_now, onupdate=_now)


class ReportBuilderReport(Base):
    """An appendix report: at most one of each type (Phase I ESA, Biological, Cultural) per project.

    ``version`` guards against lost updates. A new table rather than a change to
    ``epsa_report_builder_documents`` (unique on project_id), so existing data is
    never altered: Phase I ESA reports there are copied over when first opened.
    """

    __tablename__ = "epsa_report_builder_reports"
    __table_args__ = (UniqueConstraint("project_id", "report_type", name="uq_report_builder_project_type"),)

    id = Column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    project_id = Column(String(255), nullable=False, index=True)
    report_type = Column(String(40), nullable=False, default="phase1_esa")
    organization_id = Column(String(255), nullable=False, index=True)
    created_by = Column(String(255), nullable=False)
    updated_by = Column(String(255), nullable=False)
    version = Column(Integer, nullable=False, default=1)
    document = Column(JSON().with_variant(JSONB, "postgresql"), nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False, default=_now)
    updated_at = Column(DateTime(timezone=True), nullable=False, default=_now, onupdate=_now)
