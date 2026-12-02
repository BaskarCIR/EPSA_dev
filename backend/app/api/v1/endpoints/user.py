from fastapi import APIRouter, Depends, HTTPException, BackgroundTasks
from app.models.user import User
from app.api.dependencies import check_superadmin
from app.services.email_service import EmailService
from firebase_admin import firestore
from pydantic import BaseModel
import logging

logger = logging.getLogger(__name__)

router = APIRouter()


class SendApprovalEmailRequest(BaseModel):
    user_id: str
    send_email: bool = True


@router.post("/send-approval-email")
async def send_approval_email(
    request: SendApprovalEmailRequest,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(check_superadmin)
):
    """
    Send approval/activation email to a user after their account has been approved.
    Superadmin only. Called after updating a user's role and organization.
    """
    try:
        if not request.send_email:
            return {"status": "skipped", "message": "Email sending was disabled"}

        db = firestore.client()

        # Try to find user by userId field first (frontend sends userId, not doc id)
        users_query = list(db.collection("users").where("userId", "==", request.user_id).limit(1).stream())

        if len(users_query) > 0:
            user_doc = users_query[0]
        else:
            # Fallback: try as document ID
            user_doc = db.collection("users").document(request.user_id).get()
            if not user_doc.exists:
                raise HTTPException(status_code=404, detail="User not found")

        user_data = user_doc.to_dict()
        user_email = user_data.get('email')
        first_name = user_data.get('firstName', '')
        last_name = user_data.get('lastName', '')
        user_name = f"{first_name} {last_name}".strip() or user_email
        role = user_data.get('role', 'default')
        organization_name = user_data.get('organizationName')

        if not user_email:
            raise HTTPException(status_code=400, detail="User email not found")

        async def send_email_task():
            try:
                await EmailService.send_user_approval_email_async(
                    user_email=user_email,
                    user_name=user_name,
                    organization_name=organization_name,
                    role=role
                )
                logger.info(f"Approval email sent to {user_email}")
            except Exception as e:
                logger.error(f"Failed to send approval email to {user_email}: {str(e)}")

        background_tasks.add_task(send_email_task)

        return {
            "status": "queued",
            "message": f"Approval email queued for {user_email}",
            "user_email": user_email
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error sending approval email: {str(e)}")
        raise HTTPException(status_code=500, detail="Error sending approval email")
