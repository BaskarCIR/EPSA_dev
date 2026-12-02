"""
Analytics API endpoints for admin dashboard
Provides comprehensive metrics and downloadable reports for marketing
"""
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from app.api.dependencies import check_superadmin
from app.models.user import User
from app.services.project_types import analytics_type_bucket
from firebase_admin import firestore
from pydantic import BaseModel
from typing import Optional, List, Dict, Any
from datetime import datetime, timedelta
from collections import defaultdict
import logging
import io

# PDF generation imports
from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import inch
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, PageBreak, HRFlowable
from reportlab.lib.enums import TA_CENTER

logger = logging.getLogger(__name__)
router = APIRouter()

# Color palette for EPSA branding
EPSA_COLORS = {
    'primary': colors.HexColor('#2DA9DE'),      # EPSA Blue
    'secondary': colors.HexColor('#1E88C7'),    # Darker Blue
    'accent': colors.HexColor('#00C853'),       # Green
    'warning': colors.HexColor('#FF9800'),      # Orange
    'error': colors.HexColor('#F44336'),        # Red
    'dark': colors.HexColor('#1a1a2e'),         # Dark Navy
    'light': colors.HexColor('#f8f9fa'),        # Light Gray
    'text': colors.HexColor('#333333'),         # Dark Text
    'muted': colors.HexColor('#6c757d'),        # Muted Text
}

class AnalyticsResponse(BaseModel):
    """Response model for analytics data"""
    platform_start_date: Optional[str] = None
    total_users: int = 0
    active_users: int = 0
    inactive_users: int = 0
    total_organizations: int = 0
    active_organizations: int = 0
    total_projects: int = 0
    total_reports: int = 0
    completed_reports: int = 0
    users_by_role: Dict[str, int] = {}
    users_by_status: Dict[str, int] = {}
    projects_by_type: Dict[str, int] = {}
    users_over_time: List[Dict[str, Any]] = []
    projects_over_time: List[Dict[str, Any]] = []
    reports_over_time: List[Dict[str, Any]] = []
    top_organizations: List[Dict[str, Any]] = []
    recent_activity: List[Dict[str, Any]] = []
    growth_metrics: Dict[str, Any] = {}

class DateRangeParams(BaseModel):
    start_date: Optional[str] = None
    end_date: Optional[str] = None

def parse_timestamp(ts) -> Optional[datetime]:
    """Parse various timestamp formats to datetime"""
    if ts is None:
        return None
    if hasattr(ts, 'timestamp'):  # Firestore Timestamp
        return ts.timestamp() if callable(ts.timestamp) else datetime.fromtimestamp(ts.timestamp)
    if isinstance(ts, datetime):
        return ts
    if isinstance(ts, str):
        try:
            return datetime.fromisoformat(ts.replace('Z', '+00:00'))
        except:
            return None
    return None

def get_date_from_timestamp(ts) -> Optional[datetime]:
    """Convert Firestore timestamp to datetime"""
    if ts is None:
        return None
    try:
        if hasattr(ts, 'seconds'):
            return datetime.fromtimestamp(ts.seconds)
        if hasattr(ts, 'timestamp'):
            return datetime.fromtimestamp(ts.timestamp())
        if isinstance(ts, datetime):
            return ts
        if isinstance(ts, str):
            return datetime.fromisoformat(ts.replace('Z', '+00:00'))
    except Exception as e:
        logger.warning(f"Error parsing timestamp: {e}")
    return None

@router.get("/metrics", response_model=AnalyticsResponse)
async def get_analytics_metrics(
    start_date: Optional[str] = Query(None, description="Start date (YYYY-MM-DD)"),
    end_date: Optional[str] = Query(None, description="End date (YYYY-MM-DD)"),
    current_user: User = Depends(check_superadmin)
):
    """
    Get comprehensive analytics metrics for the admin dashboard.
    Supports optional date range filtering.
    """
    try:
        db = firestore.client()
        
        # Parse date filters
        start_dt = datetime.fromisoformat(start_date) if start_date else None
        end_dt = datetime.fromisoformat(end_date) if end_date else None
        if end_dt:
            end_dt = end_dt.replace(hour=23, minute=59, second=59)
        
        # Fetch all users
        users_ref = db.collection('users')
        users_docs = list(users_ref.stream())
        
        # Fetch all organizations
        orgs_ref = db.collection('organizations')
        orgs_docs = list(orgs_ref.stream())
        
        # Fetch all projects
        projects_ref = db.collection('projects')
        projects_docs = list(projects_ref.stream())
        
        # Fetch all reports
        reports_ref = db.collection('reports')
        reports_docs = list(reports_ref.stream())
        
        # Process users
        total_users = 0
        active_users = 0
        inactive_users = 0
        users_by_role = defaultdict(int)
        users_by_status = defaultdict(int)
        users_timeline = []
        earliest_user_date = None
        
        for doc in users_docs:
            data = doc.to_dict()
            created_at = get_date_from_timestamp(data.get('createdAt'))
            
            # Track earliest date
            if created_at and (earliest_user_date is None or created_at < earliest_user_date):
                earliest_user_date = created_at
            
            # Apply date filter
            if start_dt and created_at and created_at < start_dt:
                continue
            if end_dt and created_at and created_at > end_dt:
                continue
            
            total_users += 1
            status = data.get('status', 'unknown')
            role = data.get('role', 'default')
            
            if status == 'active':
                active_users += 1
            else:
                inactive_users += 1
            
            users_by_role[role] += 1
            users_by_status[status] += 1
            
            if created_at:
                users_timeline.append({
                    'date': created_at.strftime('%Y-%m-%d'),
                    'email': data.get('email', ''),
                    'role': role
                })
        
        # Process organizations
        total_organizations = 0
        active_organizations = 0
        org_project_counts = defaultdict(int)
        org_user_counts = defaultdict(int)
        
        for doc in orgs_docs:
            data = doc.to_dict()
            created_at = get_date_from_timestamp(data.get('createdAt'))
            
            if start_dt and created_at and created_at < start_dt:
                continue
            if end_dt and created_at and created_at > end_dt:
                continue
            
            total_organizations += 1
            if data.get('isActive', True):
                active_organizations += 1
        
        # Count users per organization
        for doc in users_docs:
            data = doc.to_dict()
            org_id = data.get('organizationId')
            if org_id:
                org_user_counts[org_id] += 1
        
        # Process projects
        total_projects = 0
        projects_by_type = defaultdict(int)
        projects_timeline = []
        earliest_project_date = None
        
        for doc in projects_docs:
            data = doc.to_dict()
            created_at = get_date_from_timestamp(data.get('createdAt'))
            
            # Track earliest date
            if created_at and (earliest_project_date is None or created_at < earliest_project_date):
                earliest_project_date = created_at
            
            if start_dt and created_at and created_at < start_dt:
                continue
            if end_dt and created_at and created_at > end_dt:
                continue
            
            total_projects += 1
            project_type = analytics_type_bucket(data)
            projects_by_type[project_type] += 1
            
            org_id = data.get('organizationId')
            if org_id:
                org_project_counts[org_id] += 1
            
            if created_at:
                projects_timeline.append({
                    'date': created_at.strftime('%Y-%m-%d'),
                    'name': data.get('projectName', data.get('name', 'Unnamed')),
                    'type': project_type
                })
        
        # Process reports
        total_reports = 0
        completed_reports = 0
        reports_timeline = []
        
        for doc in reports_docs:
            data = doc.to_dict()
            created_at = get_date_from_timestamp(data.get('createdAt') or data.get('lastFileGeneratedAt'))
            
            if start_dt and created_at and created_at < start_dt:
                continue
            if end_dt and created_at and created_at > end_dt:
                continue
            
            total_reports += 1
            status = data.get('status', '')
            if status == 'completed':
                completed_reports += 1
            
            if created_at:
                reports_timeline.append({
                    'date': created_at.strftime('%Y-%m-%d'),
                    'projectName': data.get('projectName', 'Unknown'),
                    'status': status
                })
        
        # Calculate users over time (monthly aggregation)
        users_over_time = aggregate_by_month(users_timeline)
        projects_over_time = aggregate_by_month(projects_timeline)
        reports_over_time = aggregate_by_month(reports_timeline)
        
        # Get top organizations
        top_organizations = []
        for doc in orgs_docs:
            data = doc.to_dict()
            org_id = doc.id
            top_organizations.append({
                'id': org_id,
                'name': data.get('name', 'Unknown'),
                'userCount': org_user_counts.get(org_id, 0),
                'projectCount': org_project_counts.get(org_id, 0),
                'isActive': data.get('isActive', True)
            })
        
        # Sort by project count and take top 10
        top_organizations.sort(key=lambda x: x['projectCount'], reverse=True)
        top_organizations = top_organizations[:10]
        
        # Calculate growth metrics
        now = datetime.now()
        last_30_days = now - timedelta(days=30)
        last_7_days = now - timedelta(days=7)
        
        new_users_30d = sum(1 for t in users_timeline if t['date'] >= last_30_days.strftime('%Y-%m-%d'))
        new_users_7d = sum(1 for t in users_timeline if t['date'] >= last_7_days.strftime('%Y-%m-%d'))
        new_projects_30d = sum(1 for t in projects_timeline if t['date'] >= last_30_days.strftime('%Y-%m-%d'))
        new_projects_7d = sum(1 for t in projects_timeline if t['date'] >= last_7_days.strftime('%Y-%m-%d'))
        
        growth_metrics = {
            'new_users_last_7_days': new_users_7d,
            'new_users_last_30_days': new_users_30d,
            'new_projects_last_7_days': new_projects_7d,
            'new_projects_last_30_days': new_projects_30d,
            'user_growth_rate': round((new_users_30d / max(total_users - new_users_30d, 1)) * 100, 1),
            'project_growth_rate': round((new_projects_30d / max(total_projects - new_projects_30d, 1)) * 100, 1),
        }
        
        # Determine platform start date
        platform_start_date = None
        if earliest_user_date:
            platform_start_date = earliest_user_date.strftime('%Y-%m-%d')
        
        # Get recent activity
        recent_activity = []
        all_events = []
        
        for t in users_timeline[-20:]:
            all_events.append({
                'type': 'user_joined',
                'date': t['date'],
                'description': f"New user registered: {t['email']}",
                'icon': 'user'
            })
        
        for t in projects_timeline[-20:]:
            all_events.append({
                'type': 'project_created',
                'date': t['date'],
                'description': f"Project created: {t['name']} ({t['type']})",
                'icon': 'folder'
            })
        
        all_events.sort(key=lambda x: x['date'], reverse=True)
        recent_activity = all_events[:15]
        
        return AnalyticsResponse(
            platform_start_date=platform_start_date,
            total_users=total_users,
            active_users=active_users,
            inactive_users=inactive_users,
            total_organizations=total_organizations,
            active_organizations=active_organizations,
            total_projects=total_projects,
            total_reports=total_reports,
            completed_reports=completed_reports,
            users_by_role=dict(users_by_role),
            users_by_status=dict(users_by_status),
            projects_by_type=dict(projects_by_type),
            users_over_time=users_over_time,
            projects_over_time=projects_over_time,
            reports_over_time=reports_over_time,
            top_organizations=top_organizations,
            recent_activity=recent_activity,
            growth_metrics=growth_metrics
        )
        
    except Exception as e:
        logger.error(f"Error fetching analytics: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Error fetching analytics: {str(e)}")

def aggregate_by_month(timeline: List[Dict]) -> List[Dict]:
    """Aggregate timeline data by month"""
    monthly_counts = defaultdict(int)
    for item in timeline:
        month_key = item['date'][:7]  # YYYY-MM
        monthly_counts[month_key] += 1
    
    result = [{'month': k, 'count': v} for k, v in sorted(monthly_counts.items())]
    return result

@router.get("/download-report")
async def download_analytics_report(
    start_date: Optional[str] = Query(None, description="Start date (YYYY-MM-DD)"),
    end_date: Optional[str] = Query(None, description="End date (YYYY-MM-DD)"),
    current_user: User = Depends(check_superadmin)
):
    """
    Generate and download a beautiful PDF analytics report for marketing.
    Includes charts, graphs, infographics, and EPSA branding.
    """
    try:
        # Get analytics data
        db = firestore.client()
        
        # Parse date filters
        start_dt = datetime.fromisoformat(start_date) if start_date else None
        end_dt = datetime.fromisoformat(end_date) if end_date else None
        if end_dt:
            end_dt = end_dt.replace(hour=23, minute=59, second=59)
        
        # Fetch all data (similar to metrics endpoint)
        users_docs = list(db.collection('users').stream())
        orgs_docs = list(db.collection('organizations').stream())
        projects_docs = list(db.collection('projects').stream())
        reports_docs = list(db.collection('reports').stream())
        
        # Process data
        analytics_data = process_analytics_data(
            users_docs, orgs_docs, projects_docs, reports_docs,
            start_dt, end_dt
        )
        
        # Generate PDF
        pdf_buffer = generate_marketing_pdf(analytics_data, start_dt, end_dt)
        
        # Prepare filename
        date_range = ""
        if start_date and end_date:
            date_range = f"_{start_date}_to_{end_date}"
        elif start_date:
            date_range = f"_from_{start_date}"
        elif end_date:
            date_range = f"_until_{end_date}"
        
        filename = f"EPSA_Analytics_Report{date_range}_{datetime.now().strftime('%Y%m%d')}.pdf"
        
        return StreamingResponse(
            pdf_buffer,
            media_type="application/pdf",
            headers={"Content-Disposition": f"attachment; filename={filename}"}
        )
        
    except Exception as e:
        logger.error(f"Error generating analytics report: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Error generating report: {str(e)}")

def process_analytics_data(users_docs, orgs_docs, projects_docs, reports_docs, start_dt, end_dt) -> Dict:
    """Process all analytics data for PDF generation"""
    
    # Process users
    total_users = 0
    active_users = 0
    users_by_role = defaultdict(int)
    users_by_status = defaultdict(int)
    users_timeline = []
    earliest_date = None
    
    for doc in users_docs:
        data = doc.to_dict()
        created_at = get_date_from_timestamp(data.get('createdAt'))
        
        if created_at and (earliest_date is None or created_at < earliest_date):
            earliest_date = created_at
        
        if start_dt and created_at and created_at < start_dt:
            continue
        if end_dt and created_at and created_at > end_dt:
            continue
        
        total_users += 1
        status = data.get('status', 'unknown')
        role = data.get('role', 'default')
        
        if status == 'active':
            active_users += 1
        
        users_by_role[role] += 1
        users_by_status[status] += 1
        
        if created_at:
            users_timeline.append(created_at.strftime('%Y-%m-%d'))
    
    # Process organizations
    total_organizations = 0
    active_organizations = 0
    
    for doc in orgs_docs:
        data = doc.to_dict()
        created_at = get_date_from_timestamp(data.get('createdAt'))
        
        if start_dt and created_at and created_at < start_dt:
            continue
        if end_dt and created_at and created_at > end_dt:
            continue
        
        total_organizations += 1
        if data.get('isActive', True):
            active_organizations += 1
    
    # Process projects
    total_projects = 0
    projects_by_type = defaultdict(int)
    projects_timeline = []
    
    for doc in projects_docs:
        data = doc.to_dict()
        created_at = get_date_from_timestamp(data.get('createdAt'))
        
        if start_dt and created_at and created_at < start_dt:
            continue
        if end_dt and created_at and created_at > end_dt:
            continue
        
        total_projects += 1
        project_type = analytics_type_bucket(data)
        projects_by_type[project_type] += 1
        
        if created_at:
            projects_timeline.append(created_at.strftime('%Y-%m-%d'))
    
    # Process reports
    total_reports = 0
    completed_reports = 0
    
    for doc in reports_docs:
        data = doc.to_dict()
        created_at = get_date_from_timestamp(data.get('createdAt') or data.get('lastFileGeneratedAt'))
        
        if start_dt and created_at and created_at < start_dt:
            continue
        if end_dt and created_at and created_at > end_dt:
            continue
        
        total_reports += 1
        if data.get('status') == 'completed':
            completed_reports += 1
    
    # Monthly aggregation
    users_by_month = aggregate_by_month([{'date': d} for d in users_timeline])
    projects_by_month = aggregate_by_month([{'date': d} for d in projects_timeline])
    
    return {
        'total_users': total_users,
        'active_users': active_users,
        'inactive_users': total_users - active_users,
        'total_organizations': total_organizations,
        'active_organizations': active_organizations,
        'total_projects': total_projects,
        'total_reports': total_reports,
        'completed_reports': completed_reports,
        'users_by_role': dict(users_by_role),
        'users_by_status': dict(users_by_status),
        'projects_by_type': dict(projects_by_type),
        'users_by_month': users_by_month,
        'projects_by_month': projects_by_month,
        'platform_start_date': earliest_date.strftime('%B %d, %Y') if earliest_date else 'N/A',
    }

def generate_marketing_pdf(data: Dict, start_dt: Optional[datetime], end_dt: Optional[datetime]) -> io.BytesIO:
    """Generate a beautiful PDF report with charts and EPSA branding"""
    
    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=letter,
        rightMargin=0.75*inch,
        leftMargin=0.75*inch,
        topMargin=0.75*inch,
        bottomMargin=0.75*inch
    )
    
    # Styles
    styles = getSampleStyleSheet()
    
    # Custom styles
    title_style = ParagraphStyle(
        'CustomTitle',
        parent=styles['Heading1'],
        fontSize=28,
        textColor=EPSA_COLORS['dark'],
        spaceAfter=15,
        spaceBefore=0,
        alignment=TA_CENTER,
        fontName='Helvetica-Bold',
        leading=34
    )
    
    subtitle_style = ParagraphStyle(
        'Subtitle',
        parent=styles['Normal'],
        fontSize=14,
        textColor=EPSA_COLORS['muted'],
        spaceAfter=20,
        spaceBefore=0,
        alignment=TA_CENTER,
        leading=18
    )
    
    section_title_style = ParagraphStyle(
        'SectionTitle',
        parent=styles['Heading2'],
        fontSize=16,
        textColor=EPSA_COLORS['primary'],
        spaceBefore=20,
        spaceAfter=12,
        fontName='Helvetica-Bold',
        leading=20
    )
    
    body_style = ParagraphStyle(
        'Body',
        parent=styles['Normal'],
        fontSize=10,
        textColor=EPSA_COLORS['text'],
        spaceBefore=4,
        spaceAfter=8,
        leading=14
    )
    
    centered_style = ParagraphStyle(
        'Centered',
        parent=styles['Normal'],
        fontSize=10,
        textColor=EPSA_COLORS['muted'],
        alignment=TA_CENTER,
        leading=14
    )
    
    story = []
    
    # ========== COVER PAGE ==========
    story.append(Spacer(1, 1.2*inch))
    
    # EPSA Logo as styled text
    story.append(Paragraph(
        '<font color="#2DA9DE" size="42"><b>EPSA</b></font>',
        ParagraphStyle('LogoMain', alignment=TA_CENTER, spaceAfter=5)
    ))
    story.append(Paragraph(
        '<font color="#1E88C7" size="11">Energy Project Siting Assistant</font>',
        ParagraphStyle('LogoSub', alignment=TA_CENTER, spaceAfter=40)
    ))
    
    # Decorative line
    story.append(HRFlowable(width="60%", thickness=3, color=EPSA_COLORS['primary'], spaceBefore=20, spaceAfter=30))
    
    # Title
    story.append(Paragraph("Platform Analytics Report", title_style))
    
    # Date range
    date_range_text = "All Time Data"
    if start_dt and end_dt:
        date_range_text = f"{start_dt.strftime('%B %d, %Y')} — {end_dt.strftime('%B %d, %Y')}"
    elif start_dt:
        date_range_text = f"From {start_dt.strftime('%B %d, %Y')}"
    elif end_dt:
        date_range_text = f"Until {end_dt.strftime('%B %d, %Y')}"
    
    story.append(Paragraph(date_range_text, subtitle_style))
    
    # Spacer
    story.append(Spacer(1, 0.6*inch))
    
    # Generation info box
    info_data = [
        [Paragraph(f'<font color="#666666" size="9">Generated on</font>', styles['Normal']),
         Paragraph(f'<font color="#333333" size="10"><b>{datetime.now().strftime("%B %d, %Y at %I:%M %p")}</b></font>', styles['Normal'])],
        [Paragraph(f'<font color="#666666" size="9">Platform Since</font>', styles['Normal']),
         Paragraph(f'<font color="#2DA9DE" size="10"><b>{data.get("platform_start_date", "N/A")}</b></font>', styles['Normal'])],
    ]
    
    info_table = Table(info_data, colWidths=[1.5*inch, 3*inch])
    info_table.setStyle(TableStyle([
        ('ALIGN', (0, 0), (0, -1), 'RIGHT'),
        ('ALIGN', (1, 0), (1, -1), 'LEFT'),
        ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
        ('TOPPADDING', (0, 0), (-1, -1), 8),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 8),
        ('LEFTPADDING', (0, 0), (-1, -1), 10),
        ('RIGHTPADDING', (0, 0), (-1, -1), 10),
    ]))
    story.append(info_table)
    
    # Bottom decorative line
    story.append(Spacer(1, 1.5*inch))
    story.append(HRFlowable(width="80%", thickness=1, color=colors.HexColor('#e0e0e0'), spaceBefore=10, spaceAfter=20))
    
    # Footer text on cover
    story.append(Paragraph(
        '<font color="#999999" size="9">Confidential — For Internal &amp; Marketing Use Only</font>',
        ParagraphStyle('Footer', alignment=TA_CENTER)
    ))
    story.append(Paragraph(
        '<font color="#999999" size="9">© 2024 EPSA Platform. All rights reserved.</font>',
        ParagraphStyle('Footer2', alignment=TA_CENTER, spaceBefore=5)
    ))
    
    story.append(PageBreak())
    
    # ========== EXECUTIVE SUMMARY ==========
    story.append(Paragraph("Executive Summary", section_title_style))
    story.append(HRFlowable(width="100%", thickness=2, color=EPSA_COLORS['primary'], spaceAfter=15))
    
    # Key Metrics in clean grid
    metrics_table_data = [
        # Header row
        [
            Paragraph('<font color="#666666" size="9">TOTAL USERS</font>', centered_style),
            Paragraph('<font color="#666666" size="9">ACTIVE USERS</font>', centered_style),
            Paragraph('<font color="#666666" size="9">ORGANIZATIONS</font>', centered_style),
        ],
        # Values row
        [
            Paragraph(f'<font color="#2DA9DE" size="24"><b>{data["total_users"]}</b></font>', centered_style),
            Paragraph(f'<font color="#00C853" size="24"><b>{data["active_users"]}</b></font>', centered_style),
            Paragraph(f'<font color="#FF9800" size="24"><b>{data["total_organizations"]}</b></font>', centered_style),
        ],
    ]
    
    metrics_table = Table(metrics_table_data, colWidths=[2.2*inch, 2.2*inch, 2.2*inch])
    metrics_table.setStyle(TableStyle([
        ('ALIGN', (0, 0), (-1, -1), 'CENTER'),
        ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
        ('TOPPADDING', (0, 0), (-1, 0), 12),
        ('BOTTOMPADDING', (0, 0), (-1, 0), 4),
        ('TOPPADDING', (0, 1), (-1, 1), 4),
        ('BOTTOMPADDING', (0, 1), (-1, 1), 12),
        ('BACKGROUND', (0, 0), (-1, -1), colors.HexColor('#f8f9fa')),
        ('BOX', (0, 0), (-1, -1), 1, colors.HexColor('#e0e0e0')),
        ('LINEBELOW', (0, 0), (-1, 0), 0.5, colors.HexColor('#e0e0e0')),
    ]))
    story.append(metrics_table)
    story.append(Spacer(1, 0.2*inch))
    
    # Second row of metrics
    metrics_table_data2 = [
        [
            Paragraph('<font color="#666666" size="9">TOTAL PROJECTS</font>', centered_style),
            Paragraph('<font color="#666666" size="9">REPORTS GENERATED</font>', centered_style),
            Paragraph('<font color="#666666" size="9">ACTIVE ORGS</font>', centered_style),
        ],
        [
            Paragraph(f'<font color="#9C27B0" size="24"><b>{data["total_projects"]}</b></font>', centered_style),
            Paragraph(f'<font color="#3F51B5" size="24"><b>{data["total_reports"]}</b></font>', centered_style),
            Paragraph(f'<font color="#009688" size="24"><b>{data["active_organizations"]}</b></font>', centered_style),
        ],
    ]
    
    metrics_table2 = Table(metrics_table_data2, colWidths=[2.2*inch, 2.2*inch, 2.2*inch])
    metrics_table2.setStyle(TableStyle([
        ('ALIGN', (0, 0), (-1, -1), 'CENTER'),
        ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
        ('TOPPADDING', (0, 0), (-1, 0), 12),
        ('BOTTOMPADDING', (0, 0), (-1, 0), 4),
        ('TOPPADDING', (0, 1), (-1, 1), 4),
        ('BOTTOMPADDING', (0, 1), (-1, 1), 12),
        ('BACKGROUND', (0, 0), (-1, -1), colors.HexColor('#f8f9fa')),
        ('BOX', (0, 0), (-1, -1), 1, colors.HexColor('#e0e0e0')),
        ('LINEBELOW', (0, 0), (-1, 0), 0.5, colors.HexColor('#e0e0e0')),
    ]))
    story.append(metrics_table2)
    
    story.append(Spacer(1, 0.4*inch))
    
    # ========== USER DISTRIBUTION ==========
    story.append(Paragraph("User Distribution by Role", section_title_style))
    story.append(HRFlowable(width="100%", thickness=1, color=EPSA_COLORS['primary'], spaceAfter=15))
    
    # Create table for user roles instead of pie chart for cleaner look
    if data['users_by_role']:
        role_table_data = [['Role', 'Count', 'Percentage']]
        total = sum(data['users_by_role'].values())
        for role, count in data['users_by_role'].items():
            pct = round((count / max(total, 1)) * 100, 1)
            role_table_data.append([
                role.replace('_', ' ').title(),
                str(count),
                f"{pct}%"
            ])
        
        role_table = Table(role_table_data, colWidths=[2.5*inch, 1.5*inch, 1.5*inch])
        role_table.setStyle(TableStyle([
            ('BACKGROUND', (0, 0), (-1, 0), EPSA_COLORS['primary']),
            ('TEXTCOLOR', (0, 0), (-1, 0), colors.white),
            ('ALIGN', (0, 0), (-1, -1), 'CENTER'),
            ('FONTNAME', (0, 0), (-1, 0), 'Helvetica-Bold'),
            ('FONTSIZE', (0, 0), (-1, 0), 10),
            ('BOTTOMPADDING', (0, 0), (-1, 0), 10),
            ('TOPPADDING', (0, 0), (-1, 0), 10),
            ('BACKGROUND', (0, 1), (-1, -1), colors.HexColor('#ffffff')),
            ('GRID', (0, 0), (-1, -1), 1, colors.HexColor('#dee2e6')),
            ('FONTNAME', (0, 1), (-1, -1), 'Helvetica'),
            ('FONTSIZE', (0, 1), (-1, -1), 10),
            ('TOPPADDING', (0, 1), (-1, -1), 8),
            ('BOTTOMPADDING', (0, 1), (-1, -1), 8),
            ('ROWBACKGROUNDS', (0, 1), (-1, -1), [colors.white, colors.HexColor('#f8f9fa')]),
        ]))
        story.append(role_table)
    
    story.append(Spacer(1, 0.4*inch))
    
    # ========== PROJECT TYPES ==========
    story.append(Paragraph("Projects by Type", section_title_style))
    story.append(HRFlowable(width="100%", thickness=1, color=EPSA_COLORS['primary'], spaceAfter=15))
    
    if data['projects_by_type']:
        project_table_data = [['Project Type', 'Count', 'Percentage']]
        total_projects = sum(data['projects_by_type'].values())
        for ptype, count in data['projects_by_type'].items():
            pct = round((count / max(total_projects, 1)) * 100, 1)
            project_table_data.append([
                ptype.replace('_', ' ').title(),
                str(count),
                f"{pct}%"
            ])
        
        project_table = Table(project_table_data, colWidths=[2.5*inch, 1.5*inch, 1.5*inch])
        project_table.setStyle(TableStyle([
            ('BACKGROUND', (0, 0), (-1, 0), EPSA_COLORS['accent']),
            ('TEXTCOLOR', (0, 0), (-1, 0), colors.white),
            ('ALIGN', (0, 0), (-1, -1), 'CENTER'),
            ('FONTNAME', (0, 0), (-1, 0), 'Helvetica-Bold'),
            ('FONTSIZE', (0, 0), (-1, 0), 10),
            ('BOTTOMPADDING', (0, 0), (-1, 0), 10),
            ('TOPPADDING', (0, 0), (-1, 0), 10),
            ('BACKGROUND', (0, 1), (-1, -1), colors.HexColor('#ffffff')),
            ('GRID', (0, 0), (-1, -1), 1, colors.HexColor('#dee2e6')),
            ('FONTNAME', (0, 1), (-1, -1), 'Helvetica'),
            ('FONTSIZE', (0, 1), (-1, -1), 10),
            ('TOPPADDING', (0, 1), (-1, -1), 8),
            ('BOTTOMPADDING', (0, 1), (-1, -1), 8),
            ('ROWBACKGROUNDS', (0, 1), (-1, -1), [colors.white, colors.HexColor('#f8f9fa')]),
        ]))
        story.append(project_table)
    
    story.append(PageBreak())
    
    # ========== GROWTH TRENDS ==========
    story.append(Paragraph("Growth Trends", section_title_style))
    story.append(HRFlowable(width="100%", thickness=1, color=EPSA_COLORS['primary'], spaceAfter=15))
    
    # Monthly users table
    if data['users_by_month']:
        story.append(Paragraph('<font color="#333333" size="11"><b>Monthly User Registrations</b></font>', body_style))
        story.append(Spacer(1, 0.1*inch))
        
        monthly_data = [['Month', 'New Users']]
        for item in data['users_by_month'][-12:]:
            monthly_data.append([item['month'], str(item['count'])])
        
        monthly_table = Table(monthly_data, colWidths=[2.5*inch, 2*inch])
        monthly_table.setStyle(TableStyle([
            ('BACKGROUND', (0, 0), (-1, 0), EPSA_COLORS['primary']),
            ('TEXTCOLOR', (0, 0), (-1, 0), colors.white),
            ('ALIGN', (0, 0), (-1, -1), 'CENTER'),
            ('FONTNAME', (0, 0), (-1, 0), 'Helvetica-Bold'),
            ('FONTSIZE', (0, 0), (-1, 0), 10),
            ('BOTTOMPADDING', (0, 0), (-1, 0), 10),
            ('TOPPADDING', (0, 0), (-1, 0), 10),
            ('GRID', (0, 0), (-1, -1), 1, colors.HexColor('#dee2e6')),
            ('FONTNAME', (0, 1), (-1, -1), 'Helvetica'),
            ('FONTSIZE', (0, 1), (-1, -1), 10),
            ('TOPPADDING', (0, 1), (-1, -1), 6),
            ('BOTTOMPADDING', (0, 1), (-1, -1), 6),
            ('ROWBACKGROUNDS', (0, 1), (-1, -1), [colors.white, colors.HexColor('#f8f9fa')]),
        ]))
        story.append(monthly_table)
    
    story.append(Spacer(1, 0.4*inch))
    
    # Monthly projects table
    if data['projects_by_month']:
        story.append(Paragraph('<font color="#333333" size="11"><b>Monthly Project Creation</b></font>', body_style))
        story.append(Spacer(1, 0.1*inch))
        
        project_monthly_data = [['Month', 'New Projects']]
        for item in data['projects_by_month'][-12:]:
            project_monthly_data.append([item['month'], str(item['count'])])
        
        project_monthly_table = Table(project_monthly_data, colWidths=[2.5*inch, 2*inch])
        project_monthly_table.setStyle(TableStyle([
            ('BACKGROUND', (0, 0), (-1, 0), EPSA_COLORS['accent']),
            ('TEXTCOLOR', (0, 0), (-1, 0), colors.white),
            ('ALIGN', (0, 0), (-1, -1), 'CENTER'),
            ('FONTNAME', (0, 0), (-1, 0), 'Helvetica-Bold'),
            ('FONTSIZE', (0, 0), (-1, 0), 10),
            ('BOTTOMPADDING', (0, 0), (-1, 0), 10),
            ('TOPPADDING', (0, 0), (-1, 0), 10),
            ('GRID', (0, 0), (-1, -1), 1, colors.HexColor('#dee2e6')),
            ('FONTNAME', (0, 1), (-1, -1), 'Helvetica'),
            ('FONTSIZE', (0, 1), (-1, -1), 10),
            ('TOPPADDING', (0, 1), (-1, -1), 6),
            ('BOTTOMPADDING', (0, 1), (-1, -1), 6),
            ('ROWBACKGROUNDS', (0, 1), (-1, -1), [colors.white, colors.HexColor('#f8f9fa')]),
        ]))
        story.append(project_monthly_table)
    
    story.append(PageBreak())
    
    # ========== KEY HIGHLIGHTS ==========
    story.append(Paragraph("Key Highlights", section_title_style))
    story.append(HRFlowable(width="100%", thickness=1, color=EPSA_COLORS['primary'], spaceAfter=15))
    
    # Calculate engagement rate
    engagement_rate = round(data['active_users']/max(data['total_users'],1)*100)
    
    highlights_data = [
        ['Platform Launch', data.get('platform_start_date', 'N/A')],
        ['Total Users', f"{data['total_users']} users registered"],
        ['Organizations', f"{data['total_organizations']} organizations onboarded"],
        ['Projects Created', f"{data['total_projects']} energy projects"],
        ['Reports Generated', f"{data['total_reports']} DDR reports delivered"],
        ['User Engagement', f"{engagement_rate}% of users are active"],
    ]
    
    highlights_table = Table(highlights_data, colWidths=[2*inch, 4.5*inch])
    highlights_table.setStyle(TableStyle([
        ('ALIGN', (0, 0), (0, -1), 'RIGHT'),
        ('ALIGN', (1, 0), (1, -1), 'LEFT'),
        ('FONTNAME', (0, 0), (0, -1), 'Helvetica-Bold'),
        ('FONTNAME', (1, 0), (1, -1), 'Helvetica'),
        ('FONTSIZE', (0, 0), (-1, -1), 11),
        ('TEXTCOLOR', (0, 0), (0, -1), EPSA_COLORS['primary']),
        ('TEXTCOLOR', (1, 0), (1, -1), EPSA_COLORS['text']),
        ('TOPPADDING', (0, 0), (-1, -1), 10),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 10),
        ('LINEBELOW', (0, 0), (-1, -2), 0.5, colors.HexColor('#e0e0e0')),
    ]))
    story.append(highlights_table)
    
    story.append(Spacer(1, 0.6*inch))
    
    # ========== FOOTER ==========
    story.append(HRFlowable(width="100%", thickness=2, color=EPSA_COLORS['primary'], spaceBefore=20, spaceAfter=15))
    
    footer_style = ParagraphStyle('FooterText', fontSize=9, textColor=EPSA_COLORS['muted'], alignment=TA_CENTER, leading=14)
    story.append(Paragraph('<font color="#2DA9DE"><b>EPSA - Energy Project Siting Assistant</b></font>', footer_style))
    story.append(Paragraph('https://epsa.app', footer_style))
    story.append(Spacer(1, 0.1*inch))
    story.append(Paragraph('© 2024 EPSA Platform. All rights reserved.', footer_style))
    
    # Build PDF
    doc.build(story)
    buffer.seek(0)
    return buffer

