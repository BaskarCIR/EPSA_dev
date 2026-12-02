"""
ReportAll Usage Service

Service layer for logging and querying ReportAll API usage.
Handles both parcel quota and tile quota tracking.
"""

from __future__ import annotations

from datetime import datetime, timezone, date, timedelta
from typing import Optional, List, Dict, Any
import logging

from sqlalchemy.orm import Session
from sqlalchemy import func, cast, Date, and_, or_

from app.models.reportall_usage_log import ReportAllUsageLog

logger = logging.getLogger(__name__)

# Free tile attributes (no extra quota cost)
FREE_TILE_ATTRIBUTES = frozenset({
    'robust_id', 'county_id', 'county_name', 
    'state_abbr', 'muni_name', 'latitude', 'longitude'
})


def calculate_tile_quota(out_fields: Optional[str]) -> int:
    """
    Calculate tile quota cost based on outFields parameter.
    
    Base cost: 1 tile quota
    Each non-free attribute adds 1 additional tile quota.
    
    Free attributes: robust_id, county_id, county_name, state_abbr, 
                     muni_name, latitude, longitude
    
    Args:
        out_fields: Comma-separated list of field names requested
        
    Returns:
        Total tile quota cost
    """
    if not out_fields:
        return 1  # Base cost only
    
    fields = [f.strip().lower() for f in out_fields.split(',') if f.strip()]
    paid_fields = [f for f in fields if f not in FREE_TILE_ATTRIBUTES]
    
    return 1 + len(paid_fields)


def log_parcel_usage(
    db: Session,
    user_id: Optional[str],
    user_email: Optional[str],
    organization_id: Optional[str],
    endpoint_path: str,
    parcels_returned: int,
    request_params: Optional[Dict[str, Any]] = None,
    response_status: str = 'success'
) -> Optional[int]:
    """
    Log parcel quota usage.
    
    Parcel quota: 1 credit per parcel returned in the response.
    
    Args:
        db: SQLAlchemy session
        user_id: Firebase user ID
        user_email: User email
        organization_id: Organization ID
        endpoint_path: API endpoint path (e.g., '/secure-parcel-search')
        parcels_returned: Number of parcels in the response
        request_params: Optional request parameters for audit
        response_status: 'success', 'error', or 'timeout'
        
    Returns:
        Log entry ID or None if logging failed
    """
    if parcels_returned <= 0:
        return None  # No quota used if no parcels returned
    
    try:
        log_entry = ReportAllUsageLog(
            user_id=user_id,
            user_email=user_email,
            organization_id=organization_id,
            quota_type='parcel',
            endpoint_path=endpoint_path,
            credits_consumed=parcels_returned,  # 1 credit per parcel
            parcels_returned=parcels_returned,
            request_params=request_params,
            response_status=response_status
        )
        db.add(log_entry)
        db.commit()
        logger.debug(f"Logged parcel usage: {parcels_returned} credits for {endpoint_path}")
        return log_entry.id
    except Exception as e:
        logger.error(f"Failed to log parcel usage: {e}")
        try:
            db.rollback()
        except Exception:
            pass
        return None


def log_tile_usage(
    db: Session,
    user_id: Optional[str] = None,
    user_email: Optional[str] = None,
    organization_id: Optional[str] = None,
    endpoint_path: str = '/secure-reportall-tiles',
    out_fields: Optional[str] = None,
    zoom_level: Optional[int] = None,
    request_params: Optional[Dict[str, Any]] = None,
    response_status: str = 'success'
) -> Optional[int]:
    """
    Log tile quota usage.
    
    Tile quota: 1 base + N non-free attributes requested.
    
    Args:
        db: SQLAlchemy session
        user_id: Firebase user ID (may be None for tile requests)
        user_email: User email
        organization_id: Organization ID
        endpoint_path: API endpoint path
        out_fields: Comma-separated outFields parameter
        zoom_level: Tile zoom level (14-17 for ReportAll)
        request_params: Optional request parameters for audit
        response_status: 'success', 'error', or 'timeout'
        
    Returns:
        Log entry ID or None if logging failed
    """
    try:
        credits = calculate_tile_quota(out_fields)
        fields_list = [f.strip() for f in out_fields.split(',') if f.strip()] if out_fields else None
        
        logger.info(f"Creating tile usage log: credits={credits}, zoom={zoom_level}, fields={fields_list}")
        
        log_entry = ReportAllUsageLog(
            user_id=user_id,
            user_email=user_email,
            organization_id=organization_id,
            quota_type='tile',
            endpoint_path=endpoint_path,
            credits_consumed=credits,
            tile_out_fields=fields_list,
            tile_zoom_level=zoom_level,
            request_params=request_params,
            response_status=response_status
        )
        db.add(log_entry)
        db.commit()
        db.refresh(log_entry)
        logger.info(f"Successfully logged tile usage: id={log_entry.id}, credits={credits} for z={zoom_level}")
        return log_entry.id
    except Exception as e:
        logger.error(f"Failed to log tile usage: {e}", exc_info=True)
        try:
            db.rollback()
        except Exception as rb_err:
            logger.error(f"Rollback also failed: {rb_err}")
        return None


def get_usage_summary(
    db: Session,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None
) -> Dict[str, Any]:
    """
    Get overall platform usage summary.
    
    Args:
        db: SQLAlchemy session
        start_date: Filter from this date (inclusive)
        end_date: Filter to this date (inclusive)
        
    Returns:
        Dictionary with usage statistics
    """
    try:
        query = db.query(ReportAllUsageLog)
        
        if start_date:
            query = query.filter(ReportAllUsageLog.timestamp >= datetime.combine(start_date, datetime.min.time()))
        if end_date:
            query = query.filter(ReportAllUsageLog.timestamp <= datetime.combine(end_date, datetime.max.time()))
        
        # Get parcel totals
        parcel_stats = db.query(
            func.coalesce(func.sum(ReportAllUsageLog.credits_consumed), 0).label('total'),
            func.count(ReportAllUsageLog.id).label('requests')
        ).filter(
            ReportAllUsageLog.quota_type == 'parcel'
        )
        
        if start_date:
            parcel_stats = parcel_stats.filter(ReportAllUsageLog.timestamp >= datetime.combine(start_date, datetime.min.time()))
        if end_date:
            parcel_stats = parcel_stats.filter(ReportAllUsageLog.timestamp <= datetime.combine(end_date, datetime.max.time()))
        
        parcel_result = parcel_stats.first()
        
        # Get tile totals
        tile_stats = db.query(
            func.coalesce(func.sum(ReportAllUsageLog.credits_consumed), 0).label('total'),
            func.count(ReportAllUsageLog.id).label('requests')
        ).filter(
            ReportAllUsageLog.quota_type == 'tile'
        )
        
        if start_date:
            tile_stats = tile_stats.filter(ReportAllUsageLog.timestamp >= datetime.combine(start_date, datetime.min.time()))
        if end_date:
            tile_stats = tile_stats.filter(ReportAllUsageLog.timestamp <= datetime.combine(end_date, datetime.max.time()))
        
        tile_result = tile_stats.first()
        
        # Calculate daily averages
        if start_date and end_date:
            days = (end_date - start_date).days + 1
        else:
            # Get date range from data
            date_range = db.query(
                func.min(ReportAllUsageLog.timestamp),
                func.max(ReportAllUsageLog.timestamp)
            ).first()
            if date_range[0] and date_range[1]:
                days = (date_range[1].date() - date_range[0].date()).days + 1
            else:
                days = 1
        
        days = max(days, 1)  # Avoid division by zero
        
        total_parcel = int(parcel_result.total) if parcel_result else 0
        total_tile = int(tile_result.total) if tile_result else 0
        
        return {
            'total_parcel_credits': total_parcel,
            'total_tile_credits': total_tile,
            'parcel_requests': int(parcel_result.requests) if parcel_result else 0,
            'tile_requests': int(tile_result.requests) if tile_result else 0,
            'daily_average_parcels': round(total_parcel / days, 1),
            'daily_average_tiles': round(total_tile / days, 1),
            'date_range': {
                'start': start_date.isoformat() if start_date else None,
                'end': end_date.isoformat() if end_date else None,
                'days': days
            }
        }
    except Exception as e:
        logger.error(f"Failed to get usage summary: {e}")
        return {
            'total_parcel_credits': 0,
            'total_tile_credits': 0,
            'parcel_requests': 0,
            'tile_requests': 0,
            'daily_average_parcels': 0,
            'daily_average_tiles': 0,
            'error': str(e)
        }


def get_usage_by_organizations(
    db: Session,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None
) -> List[Dict[str, Any]]:
    """
    Get usage aggregated by organization.
    
    Args:
        db: SQLAlchemy session
        start_date: Filter from this date (inclusive)
        end_date: Filter to this date (inclusive)
        
    Returns:
        List of organizations with their usage stats
    """
    try:
        # Use COALESCE to replace NULL/empty organization_id with 'unassigned'
        org_id_col = func.coalesce(
            func.nullif(ReportAllUsageLog.organization_id, ''),
            'unassigned'
        ).label('org_id')
        
        query = db.query(
            org_id_col,
            ReportAllUsageLog.quota_type,
            func.sum(ReportAllUsageLog.credits_consumed).label('total_credits'),
            func.count(ReportAllUsageLog.id).label('request_count')
        ).group_by(
            org_id_col,
            ReportAllUsageLog.quota_type
        )
        
        if start_date:
            query = query.filter(ReportAllUsageLog.timestamp >= datetime.combine(start_date, datetime.min.time()))
        if end_date:
            query = query.filter(ReportAllUsageLog.timestamp <= datetime.combine(end_date, datetime.max.time()))
        
        results = query.all()
        logger.debug(f"Found {len(results)} organization usage records")
        
        # Aggregate by organization
        org_data: Dict[str, Dict[str, Any]] = {}
        for row in results:
            org_id = row.org_id
            if org_id not in org_data:
                org_data[org_id] = {
                    'organization_id': org_id,
                    'parcel_credits': 0,
                    'tile_credits': 0,
                    'parcel_requests': 0,
                    'tile_requests': 0
                }
            
            if row.quota_type == 'parcel':
                org_data[org_id]['parcel_credits'] = int(row.total_credits)
                org_data[org_id]['parcel_requests'] = int(row.request_count)
            else:
                org_data[org_id]['tile_credits'] = int(row.total_credits)
                org_data[org_id]['tile_requests'] = int(row.request_count)
        
        # Sort by total usage descending
        org_list = list(org_data.values())
        org_list.sort(key=lambda x: x['parcel_credits'] + x['tile_credits'], reverse=True)
        
        logger.debug(f"Returning {len(org_list)} organizations with usage data")
        return org_list
    except Exception as e:
        logger.error(f"Failed to get usage by organizations: {e}")
        return []


def get_organization_usage_details(
    db: Session,
    organization_id: str,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None
) -> Dict[str, Any]:
    """
    Get detailed usage for a specific organization including user breakdown.
    
    Args:
        db: SQLAlchemy session
        organization_id: Organization ID to query
        start_date: Filter from this date (inclusive)
        end_date: Filter to this date (inclusive)
        
    Returns:
        Organization totals with user breakdown
    """
    try:
        # Handle 'unassigned' as NULL or empty string
        if organization_id == 'unassigned':
            org_filter = or_(
                ReportAllUsageLog.organization_id.is_(None),
                ReportAllUsageLog.organization_id == ''
            )
        else:
            org_filter = ReportAllUsageLog.organization_id == organization_id
        
        base_filters = [org_filter]
        
        if start_date:
            base_filters.append(ReportAllUsageLog.timestamp >= datetime.combine(start_date, datetime.min.time()))
        if end_date:
            base_filters.append(ReportAllUsageLog.timestamp <= datetime.combine(end_date, datetime.max.time()))
        
        # Get totals
        totals_query = db.query(
            ReportAllUsageLog.quota_type,
            func.sum(ReportAllUsageLog.credits_consumed).label('total_credits'),
            func.count(ReportAllUsageLog.id).label('request_count')
        ).filter(
            and_(*base_filters)
        ).group_by(
            ReportAllUsageLog.quota_type
        )
        
        totals_result = totals_query.all()
        
        totals = {'parcel_credits': 0, 'tile_credits': 0, 'parcel_requests': 0, 'tile_requests': 0}
        for row in totals_result:
            if row.quota_type == 'parcel':
                totals['parcel_credits'] = int(row.total_credits)
                totals['parcel_requests'] = int(row.request_count)
            else:
                totals['tile_credits'] = int(row.total_credits)
                totals['tile_requests'] = int(row.request_count)
        
        # Get user breakdown
        user_query = db.query(
            ReportAllUsageLog.user_id,
            ReportAllUsageLog.user_email,
            ReportAllUsageLog.quota_type,
            func.sum(ReportAllUsageLog.credits_consumed).label('total_credits'),
            func.count(ReportAllUsageLog.id).label('request_count'),
            func.max(ReportAllUsageLog.timestamp).label('last_active')
        ).filter(
            and_(*base_filters)
        ).group_by(
            ReportAllUsageLog.user_id,
            ReportAllUsageLog.user_email,
            ReportAllUsageLog.quota_type
        )
        
        user_results = user_query.all()
        
        # Aggregate by user
        users_data: Dict[str, Dict[str, Any]] = {}
        for row in user_results:
            user_key = row.user_email or row.user_id or 'unknown'
            if user_key not in users_data:
                users_data[user_key] = {
                    'user_id': row.user_id,
                    'user_email': row.user_email,
                    'parcel_credits': 0,
                    'tile_credits': 0,
                    'last_active': None
                }
            
            if row.quota_type == 'parcel':
                users_data[user_key]['parcel_credits'] = int(row.total_credits)
            else:
                users_data[user_key]['tile_credits'] = int(row.total_credits)
            
            if row.last_active:
                current_last = users_data[user_key]['last_active']
                if current_last is None or row.last_active > current_last:
                    users_data[user_key]['last_active'] = row.last_active.isoformat()
        
        # Sort users by total usage
        users_list = list(users_data.values())
        users_list.sort(key=lambda x: x['parcel_credits'] + x['tile_credits'], reverse=True)
        
        return {
            'organization_id': organization_id,
            'totals': totals,
            'users': users_list
        }
    except Exception as e:
        logger.error(f"Failed to get organization usage details: {e}")
        return {
            'organization_id': organization_id,
            'totals': {'parcel_credits': 0, 'tile_credits': 0},
            'users': [],
            'error': str(e)
        }


def get_usage_timeline(
    db: Session,
    organization_id: Optional[str] = None,
    user_id: Optional[str] = None,
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    granularity: str = 'day'  # 'day', 'week', 'month'
) -> List[Dict[str, Any]]:
    """
    Get time-series usage data for charting.
    
    Args:
        db: SQLAlchemy session
        organization_id: Optional filter by organization
        user_id: Optional filter by user
        start_date: Filter from this date (inclusive)
        end_date: Filter to this date (inclusive)
        granularity: 'day', 'week', or 'month'
        
    Returns:
        List of date buckets with usage counts
    """
    try:
        # Build date truncation based on granularity
        if granularity == 'month':
            date_trunc = func.date_trunc('month', ReportAllUsageLog.timestamp)
        elif granularity == 'week':
            date_trunc = func.date_trunc('week', ReportAllUsageLog.timestamp)
        else:
            date_trunc = cast(ReportAllUsageLog.timestamp, Date)
        
        # Build filters
        filters = []
        if organization_id:
            # Handle 'unassigned' as NULL or empty string
            if organization_id == 'unassigned':
                filters.append(or_(
                    ReportAllUsageLog.organization_id.is_(None),
                    ReportAllUsageLog.organization_id == ''
                ))
            else:
                filters.append(ReportAllUsageLog.organization_id == organization_id)
        if user_id:
            filters.append(ReportAllUsageLog.user_id == user_id)
        if start_date:
            filters.append(ReportAllUsageLog.timestamp >= datetime.combine(start_date, datetime.min.time()))
        if end_date:
            filters.append(ReportAllUsageLog.timestamp <= datetime.combine(end_date, datetime.max.time()))
        
        # Query for parcel usage
        parcel_query = db.query(
            date_trunc.label('date_bucket'),
            func.sum(ReportAllUsageLog.credits_consumed).label('credits')
        ).filter(
            ReportAllUsageLog.quota_type == 'parcel',
            *filters
        ).group_by(
            date_trunc
        ).order_by(
            date_trunc
        )
        
        # Query for tile usage
        tile_query = db.query(
            date_trunc.label('date_bucket'),
            func.sum(ReportAllUsageLog.credits_consumed).label('credits')
        ).filter(
            ReportAllUsageLog.quota_type == 'tile',
            *filters
        ).group_by(
            date_trunc
        ).order_by(
            date_trunc
        )
        
        parcel_results = {row.date_bucket: int(row.credits) for row in parcel_query.all()}
        tile_results = {row.date_bucket: int(row.credits) for row in tile_query.all()}
        
        # Combine into timeline
        all_dates = set(parcel_results.keys()) | set(tile_results.keys())
        timeline = []
        
        for date_bucket in sorted(all_dates):
            if isinstance(date_bucket, datetime):
                date_str = date_bucket.strftime('%Y-%m-%d')
            else:
                date_str = str(date_bucket)
            
            timeline.append({
                'date': date_str,
                'parcel_credits': parcel_results.get(date_bucket, 0),
                'tile_credits': tile_results.get(date_bucket, 0)
            })
        
        return timeline
    except Exception as e:
        logger.error(f"Failed to get usage timeline: {e}")
        return []
