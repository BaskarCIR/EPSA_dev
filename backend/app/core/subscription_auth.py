"""
Subscription validation dependency for FastAPI endpoints.
This ensures users have valid, active subscriptions before accessing protected resources.
"""
from fastapi import Depends, HTTPException, status
from datetime import datetime, timezone
from typing import Optional
from app.core.auth import get_current_user
from app.models.user import User
from app.services.organization_service import OrganizationService
from app.services.subscription_service import SubscriptionService
from app.models.subscription import BillingStatus, PlanType
from firebase_admin import firestore
import logging

logger = logging.getLogger(__name__)

# Initialize service instances
organization_service = OrganizationService()
subscription_service = SubscriptionService()


async def check_subscription_access(
    current_user: User = Depends(get_current_user),
    allow_basic: bool = False
) -> dict:
    """
    Dependency to check if user's organization has an active subscription.
    
    Args:
        current_user: The authenticated user
        allow_basic: If True, allows Basic plan users (no subscription) to access
    
    Returns:
        dict: Contains organization_id, subscription data, and plan_type
    
    Raises:
        HTTPException: If subscription is missing, expired, or inactive
    """
    try:
        db = firestore.client()
        
        # Get user's organization
        user_doc = db.collection('users').document(current_user.userId).get()
        if not user_doc.exists:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="User not found"
            )
        
        user_data = user_doc.to_dict()
        org_id = user_data.get('organizationId')
        
        if not org_id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="User is not associated with an organization"
            )
        
        # Get organization
        org = await organization_service.get_organization(org_id)
        if not org:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Organization not found"
            )
        
        # Check if organization is active
        if not org.isActive:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Organization is inactive"
            )
        
        # If no subscription ID, check if Basic plan is allowed
        if not org.subscriptionId:
            if allow_basic:
                return {
                    "organization_id": org_id,
                    "subscription": None,
                    "plan_type": PlanType.BASIC,
                    "is_basic": True
                }
            else:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="No active subscription. Please subscribe to a plan."
                )
        
        # Get subscription
        subscription = await subscription_service.get_subscription(org.subscriptionId)
        if not subscription:
            if allow_basic:
                return {
                    "organization_id": org_id,
                    "subscription": None,
                    "plan_type": PlanType.BASIC,
                    "is_basic": True
                }
            else:
                raise HTTPException(
                    status_code=status.HTTP_404_NOT_FOUND,
                    detail="Subscription not found"
                )
        
        # Check billing status
        now = datetime.now(timezone.utc)
        
        # Check if subscription is expired (use currentPeriodEnd; fallback to legacy endDate)
        end_date_raw = getattr(subscription, "currentPeriodEnd", None) or getattr(subscription, "endDate", None)
        if end_date_raw:
            end_date = end_date_raw
            # Handle different date formats
            if isinstance(end_date, str):
                try:
                    end_date = datetime.fromisoformat(end_date.replace('Z', '+00:00'))
                except ValueError:
                    # Try parsing as timestamp string
                    try:
                        end_date = datetime.fromtimestamp(float(end_date), tz=timezone.utc)
                    except (ValueError, TypeError):
                        logger.warning(f"Could not parse endDate: {end_date}")
                        end_date = None
            elif hasattr(end_date, 'seconds'):
                # Firestore Timestamp
                end_date = datetime.fromtimestamp(end_date.seconds, tz=timezone.utc)
            elif isinstance(end_date, datetime):
                # Already a datetime, ensure it's timezone-aware
                if end_date.tzinfo is None:
                    end_date = end_date.replace(tzinfo=timezone.utc)
            else:
                end_date = None
            
            if end_date and end_date < now:
                # Check if it's a trial
                if subscription.isTrial:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Trial period has ended. Please subscribe to a plan."
                    )
                else:
                    raise HTTPException(
                        status_code=status.HTTP_403_FORBIDDEN,
                        detail="Subscription has expired. Please renew your subscription."
                    )
        
        # Check billing status
        valid_statuses = [BillingStatus.ACTIVE, BillingStatus.TRIALING]
        if subscription.billingStatus not in valid_statuses:
            status_message = {
                BillingStatus.CANCELLED: "Subscription has been cancelled.",
                BillingStatus.PAST_DUE: "Subscription payment is past due.",
                BillingStatus.UNPAID: "Subscription payment is unpaid.",
                BillingStatus.INCOMPLETE: "Subscription setup is incomplete.",
            }.get(subscription.billingStatus, "Subscription is not active.")
            
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=status_message
            )
        
        plan_type = subscription.planType
        plan_type_value = getattr(plan_type, "value", plan_type)
        plan_type_str = str(plan_type_value or "").lower()
        is_basic = plan_type_str == PlanType.BASIC.value

        return {
            "organization_id": org_id,
            "subscription": subscription,
            "plan_type": plan_type,
            "is_basic": is_basic,
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error checking subscription access: {str(e)}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Error validating subscription access"
        )


async def check_subscription_or_basic(
    current_user: User = Depends(get_current_user)
) -> dict:
    """
    Dependency that allows both active subscriptions and Basic plan (no subscription).
    Use this for endpoints that should work for Basic plan users.
    """
    return await check_subscription_access(current_user, allow_basic=True)

