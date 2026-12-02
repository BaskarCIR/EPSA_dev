from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import Column, Integer, String, DateTime

from app.core.database import Base


class ApiUsageLog(Base):
    __tablename__ = "epsa_api_usage_logs"

    id: int = Column(Integer, primary_key=True, index=True, autoincrement=True)
    user_email: Optional[str] = Column(String(255), nullable=True, index=True)
    endpoint: str = Column(String(255), nullable=False, index=True)
    status: str = Column(String(50), nullable=False, index=True, default="running")
    timestamp: datetime = Column(
        DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc)
    )

