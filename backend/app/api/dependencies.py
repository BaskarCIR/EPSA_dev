from fastapi import HTTPException, Depends
from app.core.auth import get_current_user, parse_role
from app.core.config import settings
from app.models.user import User, UserRole
from firebase_admin import firestore

async def require_cir_organization(current_user: User = Depends(get_current_user)) -> User:
    """Allow only members of the Cleantech Industry Resources organization.

    Fails closed: a user whose organization could not be read is refused.
    """
    cir_org_id = (getattr(settings, "CIR_ORGANIZATION_ID", "") or "").strip()
    if not cir_org_id or (current_user.organizationId or "").strip() != cir_org_id:
        raise HTTPException(
            status_code=403,
            detail="This tool is available to Cleantech Industry Resources users only.",
        )
    return current_user


async def check_superadmin(current_user: User = Depends(get_current_user)):
    """
    Dependency to check if the current user is a superadmin.
    Raises HTTPException if user is not a superadmin.
    """
    db = firestore.client()
    # Our User model exposes userId, not id
    user_doc = db.collection('users').document(current_user.userId).get()

    user_data = user_doc.to_dict() if user_doc.exists else None

    # Fallback: look up by email if document by ID not found
    if not user_data and current_user.email:
        try:
            q = db.collection('users').where('email', '==', current_user.email).limit(1).stream()
            for doc in q:
                user_data = doc.to_dict()
                break
        except Exception:
            user_data = None

    if not user_data:
        raise HTTPException(status_code=404, detail="User not found")

    # Superadmin comes from the Firestore role only. ADMIN_EMAIL is a list of
    # notification recipients, not an access grant.
    if parse_role(user_data.get('role'), current_user.userId) != UserRole.SUPERADMIN:
        raise HTTPException(
            status_code=403,
            detail="Access denied. Only superadmin can access this endpoint"
        )

    return current_user