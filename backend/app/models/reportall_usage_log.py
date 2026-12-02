"""
ReportAll API Usage Log Model

Tracks consumption of ReportAll API quotas:
- Parcel quota: Used by /api/parcels endpoint (1 credit per parcel returned)
- Tile quota: Used by vector tiles endpoint (1 base + N paid attributes)
"""

from datetime import datetime, timezone
from typing import Optional, List

from sqlalchemy import Column, Integer, String, DateTime, JSON
from sqlalchemy.dialects.postgresql import ARRAY

from app.core.database import Base


class ReportAllUsageLog(Base):
    """
    Logs ReportAll API usage for tracking quota consumption.
    
    Two quota types:
    - 'parcel': Standard API parcel queries (1 credit per parcel returned)
    - 'tile': Vector tile requests (1 base + N non-free attributes)
    
    Free tile attributes (no extra cost):
    robust_id, county_id, county_name, state_abbr, muni_name, latitude, longitude
    """
    __tablename__ = "reportall_usage_logs"

    id: int = Column(Integer, primary_key=True, index=True, autoincrement=True)
    
    # User and organization tracking
    user_id: Optional[str] = Column(String(255), nullable=True, index=True)
    user_email: Optional[str] = Column(String(255), nullable=True, index=True)
    organization_id: Optional[str] = Column(String(255), nullable=True, index=True)
    
    # Quota type: 'parcel' or 'tile'
    quota_type: str = Column(String(50), nullable=False, index=True)
    
    # Specific endpoint path called
    endpoint_path: str = Column(String(255), nullable=False)
    
    # Credits consumed (calculated based on quota rules)
    credits_consumed: int = Column(Integer, nullable=False, default=1)
    
    # For parcel endpoints: number of parcels returned in the response
    parcels_returned: Optional[int] = Column(Integer, nullable=True)
    
    # For tile endpoints: outFields requested (for quota calculation audit)
    tile_out_fields: Optional[List[str]] = Column(ARRAY(String), nullable=True)
    
    # For tile endpoints: zoom level requested
    tile_zoom_level: Optional[int] = Column(Integer, nullable=True)
    
    # Request parameters for debugging/audit (stored as JSON)
    request_params: Optional[dict] = Column(JSON, nullable=True)
    
    # Response status: 'success', 'error', 'timeout'
    response_status: str = Column(String(50), nullable=False, default='success')
    
    # Timestamp of the request
    timestamp: datetime = Column(
        DateTime(timezone=True), 
        nullable=False, 
        default=lambda: datetime.now(timezone.utc),
        index=True
    )

    def __repr__(self):
        return (
            f"<ReportAllUsageLog(id={self.id}, quota_type='{self.quota_type}', "
            f"credits={self.credits_consumed}, org='{self.organization_id}')>"
        )
