from fastapi import APIRouter, HTTPException, Depends
from app.models.organization import Organization
from app.services.organization_service import OrganizationService
from app.api.dependencies import check_superadmin
import logging
from datetime import datetime, timezone

router = APIRouter()
organization_service = OrganizationService()
logger = logging.getLogger(__name__)


def _convert_timestamp(ts):
    if ts is None:
        return datetime.now(timezone.utc)
    if hasattr(ts, 'timestamp'):
        return datetime.fromtimestamp(ts.timestamp(), tz=timezone.utc)
    if isinstance(ts, datetime):
        return ts if ts.tzinfo else ts.replace(tzinfo=timezone.utc)
    return datetime.now(timezone.utc)


@router.post("/{organization_id}/admins/{user_id}", response_model=Organization, dependencies=[Depends(check_superadmin)])
async def add_org_admin(organization_id: str, user_id: str):
    from firebase_admin import firestore

    updated_org = await organization_service.add_org_admin(organization_id, user_id)
    if not updated_org:
        raise HTTPException(status_code=404, detail="Organization not found")

    # Promote user role to orgAdmin if not already privileged
    db = firestore.client()
    user_ref = db.collection('users').document(user_id)
    user_doc = user_ref.get()
    if user_doc.exists:
        current_role = user_doc.to_dict().get('role', 'default')
        if current_role not in ('orgAdmin', 'superadmin'):
            user_ref.update({'role': 'orgAdmin', 'updatedAt': firestore.SERVER_TIMESTAMP})
            logger.info(f"Updated user {user_id} role to orgAdmin")

    org_doc = db.collection('organizations').document(organization_id).get()
    if not org_doc.exists:
        raise HTTPException(status_code=404, detail="Organization not found")

    org_data = org_doc.to_dict()
    org_data['createdAt'] = _convert_timestamp(org_data.get('createdAt'))
    org_data['updatedAt'] = _convert_timestamp(org_data.get('updatedAt'))
    org_data['organizationId'] = organization_id
    return Organization(**org_data)


@router.delete("/{organization_id}/admins/{user_id}", response_model=Organization, dependencies=[Depends(check_superadmin)])
async def remove_org_admin(organization_id: str, user_id: str):
    from firebase_admin import firestore

    updated_org = await organization_service.remove_org_admin(organization_id, user_id)
    if not updated_org:
        raise HTTPException(status_code=404, detail="Organization not found")

    db = firestore.client()
    org_doc = db.collection('organizations').document(organization_id).get()
    if not org_doc.exists:
        raise HTTPException(status_code=404, detail="Organization not found")

    org_data = org_doc.to_dict()
    org_data['createdAt'] = _convert_timestamp(org_data.get('createdAt'))
    org_data['updatedAt'] = _convert_timestamp(org_data.get('updatedAt'))
    org_data['organizationId'] = organization_id
    return Organization(**org_data)
