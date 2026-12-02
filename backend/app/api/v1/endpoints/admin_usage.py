"""
Admin API Usage Endpoints

Provides endpoints for superadmins to view ReportAll API usage statistics
by organization, user, and timeframe.
"""

from fastapi import APIRouter, Depends, Query, HTTPException
from sqlalchemy.orm import Session
from typing import Optional, List, Dict, Any
from datetime import date, datetime
from firebase_admin import firestore

from app.core.database import get_db
from app.api.dependencies import check_superadmin
from app.services.reportall_usage_service import (
    get_usage_summary,
    get_usage_by_organizations,
    get_organization_usage_details,
    get_usage_timeline
)

router = APIRouter()


@router.get("/reportall-usage/summary")
async def get_reportall_usage_summary(
    start_date: Optional[date] = Query(None, description="Start date (YYYY-MM-DD)"),
    end_date: Optional[date] = Query(None, description="End date (YYYY-MM-DD)"),
    current_user = Depends(check_superadmin),
    db: Session = Depends(get_db)
) -> Dict[str, Any]:
    """
    Get overall platform ReportAll API usage summary.
    
    Returns total parcel credits, tile credits, and daily averages.
    Superadmin only.
    """
    try:
        summary = get_usage_summary(db, start_date, end_date)
        return {
            "status": "success",
            "data": summary
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to get usage summary: {str(e)}")


@router.get("/reportall-usage/organizations")
async def get_reportall_usage_by_organizations(
    start_date: Optional[date] = Query(None, description="Start date (YYYY-MM-DD)"),
    end_date: Optional[date] = Query(None, description="End date (YYYY-MM-DD)"),
    current_user = Depends(check_superadmin),
    db: Session = Depends(get_db)
) -> Dict[str, Any]:
    """
    Get ReportAll API usage grouped by organization.
    
    Returns list of organizations with their parcel and tile credit usage.
    Superadmin only.
    """
    try:
        # Get usage data from database
        usage_data = get_usage_by_organizations(db, start_date, end_date)
        
        # Enrich with organization names from Firestore
        if usage_data:
            fb_db = firestore.client()
            org_ids = [item['organization_id'] for item in usage_data 
                       if item.get('organization_id') and item.get('organization_id') != 'unassigned']
            
            # Batch fetch organization names
            org_names = {'unassigned': 'Unassigned / System'}
            for org_id in org_ids:
                try:
                    org_doc = fb_db.collection('organizations').document(org_id).get()
                    if org_doc.exists:
                        org_data = org_doc.to_dict()
                        org_names[org_id] = org_data.get('name', org_id)
                except Exception:
                    org_names[org_id] = org_id
            
            # Add names to usage data
            for item in usage_data:
                org_id = item.get('organization_id')
                item['organization_name'] = org_names.get(org_id, org_id)
        
        return {
            "status": "success",
            "data": usage_data,
            "count": len(usage_data)
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to get organization usage: {str(e)}")


@router.get("/reportall-usage/organization/{organization_id}")
async def get_reportall_organization_details(
    organization_id: str,
    start_date: Optional[date] = Query(None, description="Start date (YYYY-MM-DD)"),
    end_date: Optional[date] = Query(None, description="End date (YYYY-MM-DD)"),
    current_user = Depends(check_superadmin),
    db: Session = Depends(get_db)
) -> Dict[str, Any]:
    """
    Get detailed ReportAll API usage for a specific organization.
    
    Returns organization totals and user-level breakdown.
    Superadmin only.
    """
    try:
        # Get organization info from Firestore
        org_info = {
            "id": organization_id,
            "name": organization_id
        }
        
        if organization_id == 'unassigned':
            org_info["name"] = "Unassigned / System"
            org_info["isActive"] = True
        else:
            fb_db = firestore.client()
            org_doc = fb_db.collection('organizations').document(organization_id).get()
            
            if org_doc.exists:
                org_data = org_doc.to_dict()
                org_info["name"] = org_data.get('name', organization_id)
                org_info["contactEmail"] = org_data.get('contactEmail')
                org_info["isActive"] = org_data.get('isActive', True)
        
        # Get usage details
        usage_details = get_organization_usage_details(db, organization_id, start_date, end_date)
        
        return {
            "status": "success",
            "data": {
                "organization": org_info,
                "totals": usage_details.get('totals', {}),
                "users": usage_details.get('users', [])
            }
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to get organization details: {str(e)}")


@router.get("/reportall-usage/timeline")
async def get_reportall_usage_timeline(
    organization_id: Optional[str] = Query(None, description="Filter by organization ID"),
    user_id: Optional[str] = Query(None, description="Filter by user ID"),
    start_date: Optional[date] = Query(None, description="Start date (YYYY-MM-DD)"),
    end_date: Optional[date] = Query(None, description="End date (YYYY-MM-DD)"),
    granularity: str = Query("day", description="Time granularity: day, week, or month"),
    current_user = Depends(check_superadmin),
    db: Session = Depends(get_db)
) -> Dict[str, Any]:
    """
    Get time-series ReportAll API usage data for charting.
    
    Returns daily/weekly/monthly usage counts for parcels and tiles.
    Superadmin only.
    """
    if granularity not in ['day', 'week', 'month']:
        raise HTTPException(status_code=400, detail="Granularity must be 'day', 'week', or 'month'")
    
    try:
        timeline = get_usage_timeline(
            db, 
            organization_id=organization_id,
            user_id=user_id,
            start_date=start_date, 
            end_date=end_date,
            granularity=granularity
        )
        
        return {
            "status": "success",
            "data": timeline,
            "count": len(timeline),
            "granularity": granularity
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to get usage timeline: {str(e)}")


@router.get("/reportall-usage/all-organizations")
async def get_all_organizations_for_dropdown(
    current_user = Depends(check_superadmin)
) -> Dict[str, Any]:
    """
    Get list of all organizations for dropdown selection.
    
    Returns organization IDs and names.
    Superadmin only.
    """
    try:
        fb_db = firestore.client()
        orgs_ref = fb_db.collection('organizations').stream()
        
        organizations = []
        for doc in orgs_ref:
            org_data = doc.to_dict()
            organizations.append({
                "id": doc.id,
                "name": org_data.get('name', doc.id),
                "isActive": org_data.get('isActive', True)
            })
        
        # Sort by name
        organizations.sort(key=lambda x: x['name'].lower())
        
        return {
            "status": "success",
            "data": organizations,
            "count": len(organizations)
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to get organizations: {str(e)}")
