from fastapi import APIRouter, HTTPException, Depends, Request, Header
from typing import Optional, List
from datetime import datetime, timedelta, timezone
from enum import Enum
import logging
import asyncio
import stripe
from firebase_admin import firestore
from google.cloud.firestore import DELETE_FIELD

from app.api.dependencies import get_current_user, check_superadmin
from app.core.subscription_auth import check_subscription_or_basic
from app.services.stripe_service import stripe_service, subscription_period
from app.services.wallet_service import wallet_service
from app.services.transaction_service import transaction_service
from app.services.subscription_service import SubscriptionService
from app.services.organization_service import OrganizationService
from app.services.plan_config_service import plan_config_service
from app.services.email_service import EmailService
from app.services.org_matching_service import OrgMatchingService, normalize_org_name, is_org_match_candidate
from app.services.org_admin_service import (
    notify_pending_org_join_request,
    pending_org_user_fields,
    user_has_pending_org_join,
)
from app.core.auth import parse_role
from app.core.config import settings
from app.models.user import UserRole
from app.models.wallet import (
    TransactionCreate, TransactionUpdate, TransactionType, TransactionStatus,
    WalletResponse, TransactionResponse,
    CreditTopUpRequest, ReportPaymentRequest,
    CreditTopUpEmbeddedRequest, ReportPaymentEmbeddedRequest,
    LayerPackCheckoutRequest
)
from app.core import layer_packs as lp
from app.services.layer_pack_service import layer_pack_service
from app.models.subscription import (
    SubscriptionUpdate, PlanType, BillingStatus, TrialSubscriptionRequest, CustomPlanRequest,
    PremiumCheckoutRequest, EnterpriseInvoiceRequest, SubscriptionChangePlanRequest
)

router = APIRouter()
logger = logging.getLogger(__name__)

subscription_service = SubscriptionService()
organization_service = OrganizationService()
ANALYTICS_CACHE_TTL_SECONDS = 60
_analytics_cache: dict[int, dict] = {}


_VERIFY_BEFORE_ORG_JOIN = (
    "Please verify your email address before requesting to join this organization."
)


def _list_org_candidates(db) -> list[tuple[str, dict]]:
    snap = db.collection("organizations").stream()
    out: list[tuple[str, dict]] = []
    for doc in snap:
        data = doc.to_dict() or {}
        if is_org_match_candidate(data):
            out.append((doc.id, data))
    return out


def _ensure_org_email_for_existing_org_name(db, user_email: str, user_org_name: str) -> None:
    if not (user_org_name or "").strip():
        return
    org_candidates = _list_org_candidates(db)
    member_domain_map = OrgMatchingService.fetch_member_domain_org_map(db)
    violation = OrgMatchingService.get_org_email_requirement_violation(
        user_email=user_email,
        user_org_name=user_org_name,
        organizations=org_candidates,
        member_domain_org_map=member_domain_map,
    )
    if violation:
        raise HTTPException(status_code=400, detail=violation)


# ==================== Payment Endpoints ====================

@router.post("/premium-checkout")
async def create_premium_checkout(
    request: PremiumCheckoutRequest,
    current_user = Depends(get_current_user)
):
    """
    Create a Stripe Checkout Session for Premium plan subscription ($9,999/year).
    Returns the checkout URL to redirect the user to.
    For new users, creates organization and subscription after payment.
    """
    from firebase_admin import firestore
    from datetime import datetime, timedelta
    import uuid
    
    try:
        user_id = current_user.userId
        user_email = current_user.email or ''
        
        db = firestore.client()
        
        # Fetch full user data from Firestore
        user_doc = db.collection('users').document(user_id).get()
        user_data = user_doc.to_dict() if user_doc.exists else {}
        user_name = f"{user_data.get('firstName', '')} {user_data.get('lastName', '')}".strip()
        user_phone = user_data.get('phoneNumber', '')
        user_org_name = user_data.get('organizationName', '')  # Get user's provided org name
        
        org_id = request.organizationId or user_data.get('organizationId')
        is_new_user = False
        if org_id:
            # Buying a plan replaces the org's subscription: billing managers only.
            _require_org_access(db, user_id, org_id, manage_billing=True)
        
        # If no organization ID, this is a new user flow
        if not org_id:
            is_new_user = True
        
        # If still no org_id, create a pending organization
        if not org_id:
            _ensure_org_email_for_existing_org_name(db, user_email, user_org_name)
            # First try to match an existing organization (avoid duplicates)
            org_candidates = _list_org_candidates(db)
            member_domain_map = OrgMatchingService.fetch_member_domain_org_map(db)
            match = OrgMatchingService.match_existing_org(
                user_email=user_email,
                user_org_name=user_org_name,
                organizations=org_candidates,
                member_domain_org_map=member_domain_map,
            )
            if match:
                matched_org_doc = db.collection("organizations").document(match.organization_id).get()
                matched_org_data = matched_org_doc.to_dict() if matched_org_doc.exists else {}
                # If generic email (gmail/outlook/etc) and org exists, force them to use org email.
                if match.is_generic_email_domain:
                    raise HTTPException(
                        status_code=400,
                        detail=f"Organization '{match.organization_name}' already exists. Please sign in with your organization email (not {user_email.split('@')[-1]}) to request access.",
                    )
                # An unverified email can't prove membership: no join request
                # until it's verified (/auth/sync-email-verification applies it).
                if not getattr(current_user, "email_verified", False):
                    raise HTTPException(status_code=403, detail=_VERIFY_BEFORE_ORG_JOIN)

                # Existing org match: do NOT create a new org. Mark pending for approval.
                db.collection("users").document(user_id).update({
                    **pending_org_user_fields(match.organization_id, match.organization_name),
                    "updatedAt": firestore.SERVER_TIMESTAMP,
                })
                await notify_pending_org_join_request(
                    db=db,
                    org_id=match.organization_id,
                    org_data=matched_org_data,
                    user_email=user_email,
                    user_name=user_name,
                )
                raise HTTPException(
                    status_code=409,
                    detail="Organization match found; pending org admin approval.",
                )

            org_id = str(uuid.uuid4())
            # Use user's provided organization name, or fallback to generated name
            if user_org_name:
                org_name = user_org_name
                logger.info(f"Using user's provided organization name: {org_name}")
            else:
                org_name = f"{user_name or user_email.split('@')[0]}'s Organization"
                logger.info(f"Using generated organization name: {org_name}")
            
            # Create organization (will be activated after payment)
            org_data = {
                'name': org_name,
                'normalizedName': normalize_org_name(org_name),
                'status': 'pending',  # Will be activated after payment
                'contactEmail': user_email,
                'contactPhone': user_phone,
                'adminUserId': user_id,
                'memberCount': 1,
                'createdAt': firestore.SERVER_TIMESTAMP,
                'updatedAt': firestore.SERVER_TIMESTAMP
            }
            db.collection('organizations').document(org_id).set(org_data)
            
            # Update user with organization ID
            db.collection('users').document(user_id).update({
                'organizationId': org_id,
                'updatedAt': firestore.SERVER_TIMESTAMP
            })
            
            logger.info(f"Created pending organization {org_id} for Premium checkout")
        
        # Get organization
        org = await organization_service.get_organization(org_id)
        if not org:
            raise HTTPException(status_code=404, detail="Organization not found")
        
        # Get or create Stripe customer
        customer_id = await stripe_service.get_or_create_customer(
            org_id=org_id,
            email=org.contactEmail or user_email,
            name=org.name
        )
        
        # Get Premium plan configuration for pricing and credits
        premium_plan = await plan_config_service.get_plan_config('premium')
        if not premium_plan:
            raise HTTPException(status_code=500, detail="Premium plan configuration not found")
        
        # Create pending transaction using plan config
        transaction = await transaction_service.create_transaction(
            TransactionCreate(
                organizationId=org_id,
                type=TransactionType.SUBSCRIPTION,
                amount=premium_plan.price / 100,  # Convert cents to dollars
                credits=premium_plan.creditsIncluded,
                description=f"Premium Plan Subscription - {premium_plan.priceDisplay}{premium_plan.priceDetail}",
                status=TransactionStatus.PENDING
            )
        )
        
        # Create checkout session with metadata for new user handling
        result = await stripe_service.create_premium_checkout_session(
            org_id=org_id,
            customer_id=customer_id,
            success_url=request.successUrl,
            cancel_url=request.cancelUrl,
            metadata={
                'user_id': user_id,
                'is_new_user': str(is_new_user).lower()
            }
        )
        
        # Update transaction with session ID
        await transaction_service.update_transaction(
            transaction.transactionId,
            TransactionUpdate(stripeCheckoutSessionId=result['session_id'])
        )
        
        return {
            "checkout_url": result['checkout_url'],
            "session_id": result['session_id'],
            "transaction_id": transaction.transactionId,
            "is_new_user": is_new_user
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error creating Premium checkout: {str(e)}")
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/pro-checkout")
async def create_pro_checkout(
    request: PremiumCheckoutRequest,
    current_user = Depends(get_current_user)
):
    """
    Create a Stripe Checkout Session for Pro plan subscription ($4,999/year).
    Returns the checkout URL to redirect the user to.
    For new users, creates organization and subscription after payment.
    """
    from firebase_admin import firestore
    from datetime import datetime, timedelta
    import uuid
    
    try:
        user_id = current_user.userId
        user_email = current_user.email or ''
        
        db = firestore.client()
        
        # Fetch full user data from Firestore
        user_doc = db.collection('users').document(user_id).get()
        user_data = user_doc.to_dict() if user_doc.exists else {}
        user_name = f"{user_data.get('firstName', '')} {user_data.get('lastName', '')}".strip()
        user_phone = user_data.get('phoneNumber', '')
        user_org_name = user_data.get('organizationName', '')  # Get user's provided org name
        
        org_id = request.organizationId or user_data.get('organizationId')
        is_new_user = False
        if org_id:
            # Buying a plan replaces the org's subscription: billing managers only.
            _require_org_access(db, user_id, org_id, manage_billing=True)
        
        # If no organization ID, this is a new user flow
        if not org_id:
            is_new_user = True
        
        # If still no org_id, create a pending organization
        if not org_id:
            _ensure_org_email_for_existing_org_name(db, user_email, user_org_name)
            # First try to match an existing organization (avoid duplicates)
            org_candidates = _list_org_candidates(db)
            member_domain_map = OrgMatchingService.fetch_member_domain_org_map(db)
            match = OrgMatchingService.match_existing_org(
                user_email=user_email,
                user_org_name=user_org_name,
                organizations=org_candidates,
                member_domain_org_map=member_domain_map,
            )
            if match:
                matched_org_doc = db.collection("organizations").document(match.organization_id).get()
                matched_org_data = matched_org_doc.to_dict() if matched_org_doc.exists else {}
                if match.is_generic_email_domain:
                    raise HTTPException(
                        status_code=400,
                        detail=f"Organization '{match.organization_name}' already exists. Please sign in with your organization email (not {user_email.split('@')[-1]}) to request access.",
                    )
                # An unverified email can't prove membership: no join request
                # until it's verified (/auth/sync-email-verification applies it).
                if not getattr(current_user, "email_verified", False):
                    raise HTTPException(status_code=403, detail=_VERIFY_BEFORE_ORG_JOIN)

                db.collection("users").document(user_id).update({
                    **pending_org_user_fields(match.organization_id, match.organization_name),
                    "updatedAt": firestore.SERVER_TIMESTAMP,
                })
                await notify_pending_org_join_request(
                    db=db,
                    org_id=match.organization_id,
                    org_data=matched_org_data,
                    user_email=user_email,
                    user_name=user_name,
                )
                raise HTTPException(
                    status_code=409,
                    detail="Organization match found; pending org admin approval.",
                )

            org_id = str(uuid.uuid4())
            # Use user's provided organization name, or fallback to generated name
            if user_org_name:
                org_name = user_org_name
                logger.info(f"Using user's provided organization name: {org_name}")
            else:
                org_name = f"{user_name or user_email.split('@')[0]}'s Organization"
                logger.info(f"Using generated organization name: {org_name}")
            
            # Create organization (will be activated after payment)
            org_data = {
                'name': org_name,
                'normalizedName': normalize_org_name(org_name),
                'status': 'pending',  # Will be activated after payment
                'contactEmail': user_email,
                'contactPhone': user_phone,
                'adminUserId': user_id,
                'memberCount': 1,
                'createdAt': firestore.SERVER_TIMESTAMP,
                'updatedAt': firestore.SERVER_TIMESTAMP
            }
            db.collection('organizations').document(org_id).set(org_data)
            
            # Update user with organization ID
            db.collection('users').document(user_id).update({
                'organizationId': org_id,
                'updatedAt': firestore.SERVER_TIMESTAMP
            })
            
            logger.info(f"Created pending organization {org_id} for Pro checkout")
        
        # Get organization
        org = await organization_service.get_organization(org_id)
        if not org:
            raise HTTPException(status_code=404, detail="Organization not found")
        
        # Get or create Stripe customer
        customer_id = await stripe_service.get_or_create_customer(
            org_id=org_id,
            email=org.contactEmail or user_email,
            name=org.name
        )
        
        # Get Pro plan configuration for pricing and credits
        pro_plan = await plan_config_service.get_plan_config('pro')
        if not pro_plan:
            raise HTTPException(status_code=500, detail="Pro plan configuration not found")
        
        # Create pending transaction using plan config
        transaction = await transaction_service.create_transaction(
            TransactionCreate(
                organizationId=org_id,
                type=TransactionType.SUBSCRIPTION,
                amount=pro_plan.price / 100,  # Convert cents to dollars
                credits=pro_plan.creditsIncluded,
                description=f"Pro Plan Subscription - {pro_plan.priceDisplay}{pro_plan.priceDetail}",
                status=TransactionStatus.PENDING
            )
        )
        
        # Create checkout session with metadata for new user handling
        result = await stripe_service.create_pro_checkout_session(
            org_id=org_id,
            customer_id=customer_id,
            success_url=request.successUrl,
            cancel_url=request.cancelUrl,
            metadata={
                'user_id': user_id,
                'is_new_user': str(is_new_user).lower()
            }
        )
        
        # Update transaction with session ID
        await transaction_service.update_transaction(
            transaction.transactionId,
            TransactionUpdate(stripeCheckoutSessionId=result['session_id'])
        )
        
        return {
            "checkout_url": result['checkout_url'],
            "session_id": result['session_id'],
            "transaction_id": transaction.transactionId,
            "is_new_user": is_new_user
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error creating Pro checkout: {str(e)}")
        raise HTTPException(status_code=400, detail=str(e))


def _user_can_manage_org_billing(
    user_id: str,
    org_id: str,
    user_data: dict,
    org_data: dict,
) -> bool:
    """Org admin / superadmin / org creator may change subscription billing."""
    role = parse_role(user_data.get("role"), user_id)
    if role == UserRole.SUPERADMIN:
        return True
    if user_data.get("organizationId") != org_id:
        return False
    if role == UserRole.ORG_ADMIN:
        return True
    org_admins = org_data.get("orgAdmins") or []
    if user_id in org_admins:
        return True
    if org_data.get("adminUserId") == user_id:
        return True
    return False


def _require_org_access(db, user_id: str, org_id: Optional[str], *, manage_billing: bool = False) -> None:
    """403 unless the caller belongs to org_id (or may manage its billing).

    Superadmins pass. Runs before any Stripe or Firestore work so a caller can't
    create customers, sessions or transactions for, or settle payments of, another org.
    """
    user_doc = db.collection("users").document(user_id).get()
    user_data = user_doc.to_dict() if user_doc.exists else {}
    if manage_billing:
        org_doc = db.collection("organizations").document(org_id).get() if org_id else None
        org_data = org_doc.to_dict() if org_doc is not None and org_doc.exists else {}
        allowed = bool(org_id) and _user_can_manage_org_billing(user_id, org_id, user_data, org_data)
    else:
        allowed = parse_role(user_data.get("role"), user_id) == UserRole.SUPERADMIN or (
            bool(org_id) and user_data.get("organizationId") == org_id
        )
    if not allowed:
        raise HTTPException(status_code=403, detail="Not allowed to manage billing for this organization")


def _plan_change_period_key(stripe_result: dict, sub) -> int:
    """
    Billing period an upgrade grant belongs to, as Unix seconds of its start.
    Stripe's value first; Firestore's copy if Stripe gave none;
    0 (one shared bucket) when neither is known, which errs against granting twice.
    """
    ts = stripe_result.get("current_period_start")
    if ts:
        return int(ts)
    if sub.currentPeriodStart:
        return int(sub.currentPeriodStart.timestamp())
    return 0


@router.post("/subscription/change-plan")
async def change_subscription_plan_user(
    request: SubscriptionChangePlanRequest,
    current_user=Depends(get_current_user),
):
    """
    For orgs with an existing Stripe subscription (Pro/Premium), swap the price (Stripe prorates).
    Updates Firestore; webhooks also keep subscription in sync.
    New users without a Stripe subscription should use Pro/Premium checkout instead.
    """
    from firebase_admin import firestore

    try:
        db = firestore.client()
        user_doc = db.collection("users").document(current_user.userId).get()
        if not user_doc.exists:
            raise HTTPException(status_code=404, detail="User not found")
        user_data = user_doc.to_dict() or {}

        org_id = request.organizationId
        org = await organization_service.get_organization(org_id)
        if not org:
            raise HTTPException(status_code=404, detail="Organization not found")

        org_doc = db.collection("organizations").document(org_id).get()
        org_data = org_doc.to_dict() if org_doc.exists else {}

        if not _user_can_manage_org_billing(current_user.userId, org_id, user_data, org_data):
            raise HTTPException(status_code=403, detail="Only an organization admin can change the plan")

        sub_id = org.subscriptionId
        if not sub_id:
            raise HTTPException(
                status_code=400,
                detail="No subscription on file; use checkout to start Pro or Premium",
            )

        sub = await subscription_service.get_subscription(sub_id)
        if not sub:
            raise HTTPException(status_code=404, detail="Subscription not found")

        if not sub.stripeSubscriptionId:
            raise HTTPException(
                status_code=400,
                detail="No Stripe subscription linked; use checkout to subscribe",
            )

        current_pt = (sub.planType or "basic").lower()
        target = request.targetPlan.lower()

        if current_pt == target:
            raise HTTPException(status_code=400, detail="Already on this plan")

        if current_pt not in ("pro", "premium") or target not in ("pro", "premium"):
            raise HTTPException(
                status_code=400,
                detail="Plan changes are only supported between Pro and Premium (Stripe-managed)",
            )

        stripe_result = await stripe_service.change_subscription_plan(
            sub.stripeSubscriptionId, target
        )

        new_cfg = await plan_config_service.get_plan_config(target)
        if not new_cfg:
            raise HTTPException(status_code=500, detail="Target plan configuration not found")

        old_cfg = None
        if current_pt in ("pro", "premium"):
            old_cfg = await plan_config_service.get_plan_config(current_pt)

        await subscription_service.update_subscription(
            sub_id,
            SubscriptionUpdate(
                planType=target,
                price=new_cfg.price,
                totalReportLimit=new_cfg.reportLimit,
                memberLimit=new_cfg.memberLimit,
                stripePriceId=stripe_result.get("stripe_price_id"),
                period="yearly",
                billingStatus=sub.billingStatus if sub.billingStatus else "active",
            ),
        )

        # Upgrade credits are tracked per billing period on the subscription so
        # switching back and forth cannot farm them: an upgrade tops the period's
        # net up to the plan difference, a downgrade takes that net back.
        period_start = _plan_change_period_key(stripe_result, sub)
        if old_cfg and new_cfg and new_cfg.creditsIncluded > old_cfg.creditsIncluded:
            delta = new_cfg.creditsIncluded - old_cfg.creditsIncluded
            await wallet_service.grant_upgrade_credits(
                org_id, sub_id, period_start, delta, reason=f"Plan upgrade: {current_pt} → {target}"
            )
        elif old_cfg and new_cfg and new_cfg.creditsIncluded < old_cfg.creditsIncluded:
            await wallet_service.reclaim_upgrade_credits(
                org_id, sub_id, period_start, reason=f"Plan downgrade: {current_pt} → {target}"
            )

        return {
            "message": "Subscription updated. Stripe may charge a prorated amount on the next invoice.",
            "planType": target,
            "organizationId": org_id,
        }

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error changing subscription plan: {str(e)}")
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/layer-pack-checkout")
async def create_layer_pack_checkout(
    request: LayerPackCheckoutRequest,
    current_user = Depends(get_current_user)
):
    """
    Create a Stripe Checkout Session for one Basic-plan layer pack.

    Packs are exclusive to Basic: Pro, Premium, Enterprise and Trial already have
    every layer, so they are turned away rather than sold something they own.
    """
    from firebase_admin import firestore

    try:
        if request.packId not in lp.PAID_PACKS:
            raise HTTPException(status_code=400, detail=f"Unknown layer pack: {request.packId}")
        if request.billingOption not in lp.BILLING_OPTIONS:
            raise HTTPException(
                status_code=400, detail=f"Unknown billing option: {request.billingOption}"
            )

        db = firestore.client()
        user_doc = db.collection('users').document(current_user.userId).get()
        user_data = user_doc.to_dict() if user_doc.exists else {}
        org_id = user_data.get('organizationId')

        if not org_id:
            raise HTTPException(status_code=400, detail="User not associated with an organization")

        access = layer_pack_service.get_access(organization_id=org_id, use_cache=False)
        if not access["isGated"]:
            raise HTTPException(
                status_code=400,
                detail=(
                    f"Layer packs are for Basic plans only. Your {access['planType']} plan "
                    "already includes every layer."
                ),
            )
        if request.packId in access["ownedPacks"]:
            raise HTTPException(
                status_code=400,
                detail=f"Your organization already has the {lp.PACK_NAMES[request.packId]} pack.",
            )

        org = await organization_service.get_organization(org_id)
        if not org:
            raise HTTPException(status_code=404, detail="Organization not found")

        customer_id = await stripe_service.get_or_create_customer(
            org_id=org_id,
            email=org.contactEmail or (current_user.email or ''),
            name=org.name
        )

        amount_cents = lp.pack_price_cents(request.packId, request.billingOption)
        pack_name = lp.PACK_NAMES[request.packId]
        option_label = lp.BILLING_OPTION_LABELS[request.billingOption]

        transaction = await transaction_service.create_transaction(
            TransactionCreate(
                organizationId=org_id,
                type=TransactionType.LAYER_PACK,
                amount=amount_cents / 100,
                credits=0,  # packs unlock layers, they do not grant report credits
                description=f"{pack_name} layer pack - {option_label}",
                status=TransactionStatus.PENDING
            )
        )

        result = await stripe_service.create_layer_pack_checkout_session(
            org_id=org_id,
            customer_id=customer_id,
            pack_id=request.packId,
            billing_option=request.billingOption,
            success_url=request.successUrl,
            cancel_url=request.cancelUrl,
            metadata={
                'user_id': current_user.userId,
                'transaction_id': transaction.transactionId,
            }
        )

        await transaction_service.update_transaction(
            transaction.transactionId,
            TransactionUpdate(stripeCheckoutSessionId=result['session_id'])
        )

        return {
            "checkout_url": result['checkout_url'],
            "session_id": result['session_id'],
            "transaction_id": transaction.transactionId,
        }

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error creating layer pack checkout: {str(e)}")
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/report-payment")
async def create_report_payment(
    request: ReportPaymentRequest,
    current_user = Depends(get_current_user)
):
    """
    Create a Stripe Checkout Session for Basic plan report payment ($999).
    Used when Basic plan users want to generate a report.
    """
    try:
        # Any member may buy reports/credits for their own org (the map's
        # out-of-credits prompt offers it to every member), never for another.
        _require_org_access(firestore.client(), current_user.userId, request.organizationId)

        # Get organization
        org = await organization_service.get_organization(request.organizationId)
        if not org:
            raise HTTPException(status_code=404, detail="Organization not found")
        
        # Get or create Stripe customer
        customer_id = await stripe_service.get_or_create_customer(
            org_id=request.organizationId,
            email=org.contactEmail or current_user.email or '',
            name=org.name
        )
        
        # Get Basic plan configuration for report price
        basic_plan = await plan_config_service.get_plan_config('basic')
        if not basic_plan:
            raise HTTPException(status_code=500, detail="Basic plan configuration not found")
        
        # Create pending transaction using plan config
        transaction = await transaction_service.create_transaction(
            TransactionCreate(
                organizationId=request.organizationId,
                type=TransactionType.REPORT_PURCHASE,
                amount=basic_plan.reportPrice / 100,  # Convert cents to dollars
                credits=0,  # No credits for Basic plan
                description=f"Report Purchase: {request.projectName or request.reportId}",
                reportId=request.reportId,
                projectName=request.projectName,
                status=TransactionStatus.PENDING
            )
        )
        
        # Create checkout session
        result = await stripe_service.create_report_payment_session(
            org_id=request.organizationId,
            customer_id=customer_id,
            report_id=request.reportId,
            project_name=request.projectName or "DDR Report",
            success_url=request.successUrl,
            cancel_url=request.cancelUrl
        )
        
        # Update transaction with session ID
        logger.info(f"Updating transaction {transaction.transactionId} with session_id {result['session_id']}")
        updated = await transaction_service.update_transaction(
            transaction.transactionId,
            TransactionUpdate(stripeCheckoutSessionId=result['session_id'])
        )
        if updated:
            logger.info(f"Successfully updated transaction {transaction.transactionId} with session_id {result['session_id']}")
        else:
            logger.error(f"Failed to update transaction {transaction.transactionId} with session_id")
        
        return {
            "checkout_url": result['checkout_url'],
            "session_id": result['session_id'],
            "transaction_id": transaction.transactionId,
            "amount": 999
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error creating report payment: {str(e)}")
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/topup-payment")
async def create_topup_payment(
    request: CreditTopUpRequest,
    current_user = Depends(get_current_user)
):
    """
    Create a Stripe Checkout Session for credit top-up ($25 per credit).
    Only for Premium and Enterprise plan users.
    """
    try:
        # Any member may buy reports/credits for their own org (the map's
        # out-of-credits prompt offers it to every member), never for another.
        _require_org_access(firestore.client(), current_user.userId, request.organizationId)

        # Get organization
        org = await organization_service.get_organization(request.organizationId)
        if not org:
            raise HTTPException(status_code=404, detail="Organization not found")
        
        # Check subscription plan type
        if org.subscriptionId:
            sub = await subscription_service.get_subscription(org.subscriptionId)
            if sub and sub.planType == PlanType.BASIC:
                raise HTTPException(
                    status_code=400, 
                    detail="Credit top-up is only available for Pro, Premium and Enterprise plans"
                )
        
        # Get or create Stripe customer
        customer_id = await stripe_service.get_or_create_customer(
            org_id=request.organizationId,
            email=org.contactEmail or current_user.email or '',
            name=org.name
        )
        
        # Get plan configuration for credit top-up price
        premium_plan = await plan_config_service.get_plan_config('premium')
        if not premium_plan:
            raise HTTPException(status_code=500, detail="Plan configuration not found")
        
        credit_price_per_unit = premium_plan.creditTopUpPrice / 100  # Convert cents to dollars
        total_amount = request.creditCount * credit_price_per_unit
        
        # Create pending transaction
        transaction = await transaction_service.create_transaction(
            TransactionCreate(
                organizationId=request.organizationId,
                type=TransactionType.CREDIT_TOPUP,
                amount=total_amount,
                credits=request.creditCount,
                description=f"Credit Top-up: {request.creditCount} credits @ ${credit_price_per_unit} each",
                status=TransactionStatus.PENDING
            )
        )
        
        # Create checkout session
        result = await stripe_service.create_topup_payment_session(
            org_id=request.organizationId,
            customer_id=customer_id,
            credit_count=request.creditCount,
            success_url=request.successUrl,
            cancel_url=request.cancelUrl
        )
        
        # Update transaction with session ID
        await transaction_service.update_transaction(
            transaction.transactionId,
            TransactionUpdate(stripeCheckoutSessionId=result['session_id'])
        )
        
        return {
            "checkout_url": result['checkout_url'],
            "session_id": result['session_id'],
            "transaction_id": transaction.transactionId,
            "credit_count": request.creditCount,
            "total_amount": total_amount
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error creating topup payment: {str(e)}")
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/report-payment-embedded")
async def create_report_payment_embedded(
    request: ReportPaymentEmbeddedRequest,
    current_user = Depends(get_current_user)
):
    """
    Create a Stripe Embedded Checkout Session for Basic plan report payment ($999).
    Returns a client_secret for Stripe Embedded Checkout (no browser redirect needed).
    """
    try:
        # Any member may buy reports/credits for their own org (the map's
        # out-of-credits prompt offers it to every member), never for another.
        _require_org_access(firestore.client(), current_user.userId, request.organizationId)

        # Get organization
        org = await organization_service.get_organization(request.organizationId)
        if not org:
            raise HTTPException(status_code=404, detail="Organization not found")

        # Get or create Stripe customer
        customer_id = await stripe_service.get_or_create_customer(
            org_id=request.organizationId,
            email=org.contactEmail or current_user.email or '',
            name=org.name
        )

        # Get Basic plan configuration for report price
        basic_plan = await plan_config_service.get_plan_config('basic')
        if not basic_plan:
            raise HTTPException(status_code=500, detail="Basic plan configuration not found")

        # Create pending transaction using plan config
        transaction = await transaction_service.create_transaction(
            TransactionCreate(
                organizationId=request.organizationId,
                type=TransactionType.REPORT_PURCHASE,
                amount=basic_plan.reportPrice / 100,  # Convert cents to dollars
                credits=0,  # No credits for Basic plan
                description=f"Report Purchase (Embedded): {request.projectName or request.reportId}",
                reportId=request.reportId,
                projectName=request.projectName,
                status=TransactionStatus.PENDING
            )
        )
        # Create embedded checkout session
        result = await stripe_service.create_report_payment_embedded_session(
            org_id=request.organizationId,
            customer_id=customer_id,
            report_id=request.reportId,
            project_name=request.projectName or "DDR Report",
            return_url=request.returnUrl
        )
        # Update transaction with session ID
        await transaction_service.update_transaction(
            transaction.transactionId,
            TransactionUpdate(stripeCheckoutSessionId=result['session_id'])
        )

        return {
            "client_secret": result["client_secret"],
            "session_id": result["session_id"],
            "transaction_id": transaction.transactionId,
            "amount": 999
        }

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error creating embedded report payment: {str(e)}")
        raise HTTPException(status_code=400, detail=str(e))


@router.post("/topup-payment-embedded")
async def create_topup_payment_embedded(
    request: CreditTopUpEmbeddedRequest,
    current_user = Depends(get_current_user)
):
    """
    Create a Stripe Embedded Checkout Session for credit top-up ($25 per credit).
    Returns a client_secret for Stripe Embedded Checkout (no browser redirect needed).
    """
    try:
        # Any member may buy reports/credits for their own org (the map's
        # out-of-credits prompt offers it to every member), never for another.
        _require_org_access(firestore.client(), current_user.userId, request.organizationId)

        # Get organization
        org = await organization_service.get_organization(request.organizationId)
        if not org:
            raise HTTPException(status_code=404, detail="Organization not found")

        # Check subscription plan type
        if org.subscriptionId:
            sub = await subscription_service.get_subscription(org.subscriptionId)
            if sub and sub.planType == PlanType.BASIC:
                raise HTTPException(
                    status_code=400,
                    detail="Credit top-up is only available for Pro, Premium and Enterprise plans"
                )

        # Get or create Stripe customer
        customer_id = await stripe_service.get_or_create_customer(
            org_id=request.organizationId,
            email=org.contactEmail or current_user.email or '',
            name=org.name
        )

        # Get plan configuration for credit top-up price
        sub = await subscription_service.get_subscription(org.subscriptionId)
        plan = None
        if sub.planType:
            plan = await plan_config_service.get_plan_config(sub.planType)

        if not plan:
            raise HTTPException(status_code=500, detail="Plan configuration not found")
        
        credit_price_per_unit = plan.creditTopUpPrice/100 # Convert cents to dollars

        total_amount = request.creditCount * credit_price_per_unit

        # Create pending transaction
        transaction = await transaction_service.create_transaction(
            TransactionCreate(
                organizationId=request.organizationId,
                type=TransactionType.CREDIT_TOPUP,
                amount=total_amount,
                credits=request.creditCount,
                description=f"Credit Top-up (Embedded): {request.creditCount} credits @ ${credit_price_per_unit} each",
                status=TransactionStatus.PENDING
            )
        )

        # Create embedded checkout session
        result = await stripe_service.create_topup_payment_embedded_session(
            org_id=request.organizationId,
            customer_id=customer_id,
            credit_count=request.creditCount,
            return_url=request.returnUrl,
            planType=sub.planType or 'pro',
            plan = plan
        )

        # Update transaction with session ID
        await transaction_service.update_transaction(
            transaction.transactionId,
            TransactionUpdate(stripeCheckoutSessionId=result['session_id'])
        )

        return {
            "client_secret": result["client_secret"],
            "session_id": result["session_id"],
            "transaction_id": transaction.transactionId,
            "credit_count": request.creditCount,
            "total_amount": total_amount
        }

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error creating embedded topup payment: {str(e)}")
        raise HTTPException(status_code=400, detail=str(e))


# ==================== Webhook Handler ====================

@router.post("/webhook")
async def stripe_webhook(
    request: Request,
    stripe_signature: str = Header(None, alias="Stripe-Signature")
):
    """
    Handle Stripe webhook events.
    This endpoint is called by Stripe when payment events occur.
    """
    try:
        payload = await request.body()
        
        if not stripe_signature:
            raise HTTPException(status_code=400, detail="Missing Stripe signature")
        
        # Verify webhook signature
        event = stripe_service.verify_webhook_signature(payload, stripe_signature)
        
        event_type = event['type']
        data = event['data']['object']
        
        logger.info(f"Received Stripe webhook: {event_type}")
        
        # Handle different event types
        if event_type == 'checkout.session.completed':
            await handle_checkout_completed(data)
        
        elif event_type == 'invoice.paid':
            await handle_invoice_paid(data)
        
        elif event_type == 'invoice.payment_failed':
            await handle_payment_failed(data)
        
        elif event_type == 'customer.subscription.deleted':
            await handle_subscription_deleted(data)
        
        elif event_type == 'customer.subscription.updated':
            await handle_subscription_updated(data)
        
        return {"status": "success", "event_type": event_type}
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Webhook error: {str(e)}")
        raise HTTPException(status_code=400, detail=str(e))


def _stripe_value(obj, key: str, default=None):
    """Read a key off an object returned by the Stripe SDK.

    stripe-python >= 12 hands back StripeObject, which supports `in` and `[]` but is
    not a dict: `.get()` raises AttributeError rather than returning the default.
    Webhook payloads arrive as plain dicts, which this handles too.
    """
    if obj is None:
        return default
    return obj[key] if key in obj else default


def _stripe_subscription_period_fields(stripe_subscription_id: Optional[str]) -> dict:
    """
    Load billing period, price id, and interval from Stripe for Firestore subscription docs.
    Required when upgrading an existing sub (e.g. trial → Pro); otherwise old trial end dates remain.
    """
    if not stripe_subscription_id:
        return {}
    try:
        sub = stripe.Subscription.retrieve(
            stripe_subscription_id,
            expand=["items.data.price"],
        )
        period_start, period_end = subscription_period(sub)
        out: dict = {"cancelAtPeriodEnd": _stripe_value(sub, "cancel_at_period_end", False)}
        if period_start:
            out["currentPeriodStart"] = datetime.fromtimestamp(period_start, tz=timezone.utc)
        if period_end:
            out["currentPeriodEnd"] = datetime.fromtimestamp(period_end, tz=timezone.utc)
        items = _stripe_value(_stripe_value(sub, "items"), "data") or []
        if items:
            price_obj = _stripe_value(items[0], "price")
            if _stripe_value(price_obj, "id"):
                out["stripePriceId"] = price_obj["id"]
            interval = _stripe_value(_stripe_value(price_obj, "recurring"), "interval")
            if interval == "month":
                out["period"] = "monthly"
            elif interval == "year":
                out["period"] = "yearly"
        return out
    except Exception as e:
        logger.error(
            "Could not load Stripe subscription %s for period fields: %s",
            stripe_subscription_id,
            e,
        )
        return {}


async def _activate_layer_pack(session: dict, metadata: dict, org_id: str) -> None:
    """Record a paid layer pack on the organization's wallet.

    The pack is its own Stripe subscription, so the wallet keeps the subscription id
    and we can later match webhooks back to the pack that owns them.
    """
    pack_id = metadata.get('pack_id')
    billing_option = metadata.get('billing_option')

    if pack_id not in lp.PAID_PACKS or billing_option not in lp.BILLING_OPTIONS:
        logger.error(
            f"Layer pack checkout {session.get('id')} has unusable metadata: "
            f"pack_id={pack_id}, billing_option={billing_option}"
        )
        return

    stripe_subscription_id = session.get('subscription')
    period = _stripe_subscription_period_fields(stripe_subscription_id)
    period_start = period.get('currentPeriodStart') or datetime.now(timezone.utc)

    layer_pack_service.save_pack(
        org_id,
        pack_id,
        {
            'status': 'active',
            'billingOption': billing_option,
            'stripeSubscriptionId': stripe_subscription_id,
            'stripePriceId': period.get('stripePriceId'),
            'currentPeriodStart': period_start,
            'currentPeriodEnd': period.get('currentPeriodEnd'),
            'commitmentEndsAt': layer_pack_service.commitment_end(period_start, billing_option),
            'cancelAtPeriodEnd': period.get('cancelAtPeriodEnd', False),
        },
    )
    logger.info(f"Activated layer pack {pack_id} ({billing_option}) for org {org_id}")


async def _sync_layer_pack_from_subscription(subscription: dict, *, cancelled: bool) -> bool:
    """Update a pack from a subscription webhook. True when one was matched."""
    sub_metadata = subscription.get('metadata') or {}
    if sub_metadata.get('payment_type') != 'layer_pack':
        return False

    org_id = sub_metadata.get('organization_id')
    pack_id = sub_metadata.get('pack_id')
    subscription_id = subscription.get('id')

    if not org_id:
        logger.error(f"Layer pack subscription {subscription_id} has no organization_id")
        return True  # still a pack event; do not fall through to plan handling
    if pack_id not in lp.PAID_PACKS:
        pack_id = layer_pack_service.find_pack_by_subscription(org_id, subscription_id)
    if not pack_id:
        logger.error(f"Could not match layer pack subscription {subscription_id} to a pack")
        return True

    if cancelled:
        layer_pack_service.set_pack_status(org_id, pack_id, 'cancelled')
        logger.info(f"Layer pack {pack_id} cancelled for org {org_id}")
        return True

    stripe_status = str(subscription.get('status') or '').lower()
    status = {
        'active': 'active',
        'trialing': 'active',
        'past_due': 'past_due',
        'unpaid': 'past_due',
    }.get(stripe_status, 'cancelled')

    fields: dict = {'cancelAtPeriodEnd': subscription.get('cancel_at_period_end', False)}
    period_end = subscription_period(subscription)[1]
    if period_end:
        fields['currentPeriodEnd'] = datetime.fromtimestamp(period_end, tz=timezone.utc)
    layer_pack_service.set_pack_status(org_id, pack_id, status, **fields)
    logger.info(f"Layer pack {pack_id} for org {org_id} is now {status}")
    return True


async def handle_checkout_completed(session: dict):
    """Handle checkout.session.completed event"""
    try:
        import uuid

        metadata = session.get('metadata', {})
        org_id = metadata.get('organization_id')
        payment_type = metadata.get('payment_type')
        session_id = session.get('id')

        # Find and update transaction using Firestore directly for reliability
        from firebase_admin import firestore
        db = firestore.client()
        
        transactions = db.collection('transactions').where(
            'stripeCheckoutSessionId', '==', session_id
        ).limit(1).stream()
        
        transaction_updated = False
        fallback_org_id: Optional[str] = None
        for trans_doc in transactions:
            trans_data = trans_doc.to_dict()
            fallback_org_id = trans_data.get('organizationId')
            update_data = {
                'status': 'completed',
                'stripePaymentIntentId': session.get('payment_intent'),
                'updatedAt': firestore.SERVER_TIMESTAMP
            }
            # Store invoice ID and URL if invoice was created
            if session.get('invoice'):
                invoice_id = session.get('invoice')
                update_data['stripeInvoiceId'] = invoice_id
                # Fetch invoice URL from Stripe
                try:
                    invoice = stripe.Invoice.retrieve(invoice_id)
                    if invoice.hosted_invoice_url:
                        update_data['stripeInvoiceUrl'] = invoice.hosted_invoice_url
                        logger.info(f"Stored invoice URL for transaction {trans_doc.id}")
                except Exception as e:
                    logger.warning(f"Could not fetch invoice URL for {invoice_id}: {str(e)}")
                logger.info(f"Invoice {invoice_id} created for transaction {trans_doc.id}")
            # Set projectNo if missing (use reportId)
            if trans_data.get('reportId') and not trans_data.get('projectNo'):
                update_data['projectNo'] = trans_data.get('reportId')
                logger.info(f"Setting projectNo={trans_data.get('reportId')} for transaction {trans_doc.id}")
            
            trans_doc.reference.update(update_data)
            transaction_updated = True
            logger.info(f"Updated transaction {trans_doc.id} to completed status for session {session_id}")
            break
        
        if not transaction_updated:
            logger.warning(f"No transaction found for session {session_id}, trying fallback lookup")
            # Fallback: Try to find transaction by org_id and report_id (for report_purchase)
            # This handles cases where session_id wasn't stored in transaction
            if payment_type == 'report_purchase':
                report_id = metadata.get('report_id')
                if report_id and org_id:
                    logger.info(f"Trying fallback lookup: org_id={org_id}, report_id={report_id}")
                    fallback_transactions = db.collection('transactions').where(
                        'organizationId', '==', org_id
                    ).where(
                        'type', '==', 'report_purchase'
                    ).where(
                        'reportId', '==', report_id
                    ).where(
                        'status', '==', 'pending'
                    ).limit(1).stream()
                    
                    for trans_doc in fallback_transactions:
                        trans_data = trans_doc.to_dict()
                        update_data = {
                            'status': 'completed',
                            'stripePaymentIntentId': session.get('payment_intent'),
                            'stripeCheckoutSessionId': session_id,  # Store session_id now
                            'updatedAt': firestore.SERVER_TIMESTAMP
                        }
                        # Store invoice ID if invoice was created
                        if session.get('invoice'):
                            update_data['stripeInvoiceId'] = session.get('invoice')
                            logger.info(f"Invoice {session.get('invoice')} created for transaction {trans_doc.id} (fallback)")
                        # Set projectNo if missing (use reportId)
                        if trans_data.get('reportId') and not trans_data.get('projectNo'):
                            update_data['projectNo'] = trans_data.get('reportId')
                        trans_doc.reference.update(update_data)
                        transaction_updated = True
                        logger.info(f"Updated transaction {trans_doc.id} via fallback lookup for session {session_id}")
                        break

        # Recover org_id if Stripe metadata did not include it
        if not org_id:
            org_id = fallback_org_id
            if org_id:
                logger.warning(
                    f"Recovered missing organization_id from transaction for session {session_id}: org_id={org_id}"
                )
            else:
                logger.warning(
                    f"No organization_id in checkout session {session_id} and no fallback transaction org"
                )
                return
        
        # Handle based on payment type.
        # Layer packs come first: they run in subscription mode, which the Premium
        # branch below would otherwise claim via its mode == 'subscription' fallback.
        if payment_type == 'layer_pack':
            await _activate_layer_pack(session, metadata, org_id)

        elif payment_type == 'credit_topup':
            # Add credits to wallet
            credit_count = int(metadata.get('credit_count', 0))
            if credit_count > 0:
                await wallet_service.add_credits(
                    org_id=org_id,
                    credits=credit_count,
                    reason=f"Credit top-up: {credit_count} credits",
                    stripe_payment_id=session.get('payment_intent'),
                    grant_key=f"checkout_{session_id}",
                )
                logger.info(f"Added {credit_count} top-up credits to org {org_id}")
        
        elif payment_type == 'report_purchase':
            # For Basic plan - payment completed, report can be generated
            # Ensure transaction is updated (fallback in case it wasn't updated above)
            if not transaction_updated:
                logger.warning(f"Transaction not updated in initial step, trying again for report_purchase")
                transactions_retry = db.collection('transactions').where(
                    'stripeCheckoutSessionId', '==', session_id
                ).limit(1).stream()
                
                for trans_doc in transactions_retry:
                    trans_data = trans_doc.to_dict()
                    update_data = {
                        'status': 'completed',
                        'stripePaymentIntentId': session.get('payment_intent'),
                        'updatedAt': firestore.SERVER_TIMESTAMP
                    }
                    # Set projectNo if missing (use reportId)
                    if trans_data.get('reportId') and not trans_data.get('projectNo'):
                        update_data['projectNo'] = trans_data.get('reportId')
                    trans_doc.reference.update(update_data)
                    transaction_updated = True
                    logger.info(f"Updated transaction {trans_doc.id} to completed in report_purchase branch")
            
            logger.info(f"Report payment completed for org {org_id}, transaction_updated={transaction_updated}")
        
        elif metadata.get('plan_type') == PlanType.PRO or metadata.get('plan_type') == 'pro' or payment_type == 'pro_subscription':
            # Pro subscription started - detect by metadata or payment_type
            stripe_subscription_id = session.get('subscription')
            credits_to_add = int(metadata.get('credits_to_add', 180))  # Default fallback, but will use plan config
            is_new_user = metadata.get('is_new_user') == 'true'
            user_id = metadata.get('user_id')
            
            # Get Pro plan configuration for pricing and credits
            pro_plan = await plan_config_service.get_plan_config('pro')
            if pro_plan:
                # Use plan config values instead of metadata defaults
                credits_to_add = pro_plan.creditsIncluded
                plan_price = pro_plan.price
                plan_report_limit = pro_plan.reportLimit
                plan_member_limit = pro_plan.memberLimit
            else:
                # Fallback to defaults if plan config not found
                logger.warning("Pro plan config not found, using defaults")
                plan_price = 499900  # $4,999 in cents
                plan_report_limit = 180
                plan_member_limit = 5
            
            logger.info(f"Processing Pro subscription: org_id={org_id}, subscription_id={stripe_subscription_id}, credits={credits_to_add}")
            
            # Get existing subscription if any
            existing_subscription_id = None
            org_doc = db.collection('organizations').document(org_id).get()
            if org_doc.exists:
                org_data = org_doc.to_dict()
                existing_subscription_id = org_data.get('subscriptionId')
                org_status = org_data.get('status', 'active')
                org_is_active = org_data.get('isActive', True)
            else:
                org_status = 'pending'
                org_is_active = False
            
            # Get or create subscription
            stripe_extra = _stripe_subscription_period_fields(stripe_subscription_id)
            if not stripe_extra.get("currentPeriodEnd"):
                now = datetime.now(timezone.utc)
                stripe_extra["currentPeriodStart"] = stripe_extra.get("currentPeriodStart") or now
                stripe_extra["currentPeriodEnd"] = now + timedelta(days=365)
            if not stripe_extra.get("period"):
                stripe_extra["period"] = "yearly"

            if existing_subscription_id:
                updated_sub = await subscription_service.update_subscription(
                    existing_subscription_id,
                    SubscriptionUpdate(
                        planType="pro",
                        stripeSubscriptionId=stripe_subscription_id,
                        billingStatus="active",
                        price=plan_price,
                        totalReportLimit=plan_report_limit,
                        memberLimit=plan_member_limit,
                        isTrial=False,
                        isAutoRenew=True,
                        currentPeriodStart=stripe_extra.get("currentPeriodStart"),
                        currentPeriodEnd=stripe_extra.get("currentPeriodEnd"),
                        stripePriceId=stripe_extra.get("stripePriceId"),
                        period=stripe_extra.get("period"),
                        cancelAtPeriodEnd=stripe_extra.get("cancelAtPeriodEnd", False),
                    ),
                )
                if not updated_sub:
                    logger.error(
                        "Pro checkout: subscription %s not found; org %s",
                        existing_subscription_id,
                        org_id,
                    )
                else:
                    logger.info(f"Updated existing subscription for org {org_id}")
            else:
                # Create new subscription
                subscription_id = str(uuid.uuid4())
                sub_data = {
                    'organizationId': org_id,
                    'planType': 'pro',
                    'billingStatus': 'active',
                    'stripeSubscriptionId': stripe_subscription_id,
                    'price': plan_price,
                    'period': stripe_extra.get("period") or 'yearly',
                    'memberLimit': plan_member_limit,
                    'totalReportLimit': plan_report_limit,
                    'usedReportLimit': 0,
                    'currentPeriodStart': stripe_extra.get("currentPeriodStart"),
                    'currentPeriodEnd': stripe_extra.get("currentPeriodEnd"),
                    'stripePriceId': stripe_extra.get("stripePriceId"),
                    'isAutoRenew': True,
                    'isTrial': False,
                    'createdAt': firestore.SERVER_TIMESTAMP,
                    'updatedAt': firestore.SERVER_TIMESTAMP
                }
                db.collection('subscriptions').document(subscription_id).set(sub_data)
                
                # Update organization with subscription ID and activate
                db.collection('organizations').document(org_id).update({
                    'subscriptionId': subscription_id,
                    'status': 'active',
                    'isActive': True,
                    'updatedAt': firestore.SERVER_TIMESTAMP
                })
                
                logger.info(f"Created Pro subscription {subscription_id} for org {org_id}")
            
            # Activate organization if pending or inactive
            if org_status == 'pending' or not org_is_active:
                db.collection('organizations').document(org_id).update({
                    'status': 'active',
                    'isActive': True,
                    'updatedAt': firestore.SERVER_TIMESTAMP
                })
                logger.info(f"Activated organization {org_id} after Pro payment")
            
            # Add credits to wallet
            await wallet_service.add_credits(
                org_id=org_id,
                credits=credits_to_add,
                reason=f"Pro Plan Subscription - {credits_to_add} credits",
                stripe_payment_id=session.get('payment_intent'),
                grant_key=f"checkout_{session_id}",
            )
            
            # Activate user if new user
            if is_new_user and user_id:
                try:
                    user_doc = db.collection('users').document(user_id).get()
                    if user_doc.exists:
                        user_data = user_doc.to_dict()
                        if user_data.get('role') == 'default':
                            db.collection('users').document(user_id).update({
                                'role': 'admin',
                                'updatedAt': firestore.SERVER_TIMESTAMP
                            })
                            logger.info(f"Activated new user {user_id} after Pro payment")
                except Exception as e:
                    logger.error(f"Error activating user {user_id}: {str(e)}")
            
            logger.info(f"Pro subscription activated for org {org_id}")
        
        elif metadata.get('plan_type') == PlanType.PREMIUM or metadata.get('plan_type') == 'premium' or payment_type == 'premium_subscription' or (session.get('mode') == 'subscription' and session.get('subscription') and metadata.get('plan_type') != PlanType.PRO):
            # Premium subscription started - detect by metadata, payment_type, or subscription mode (but not Pro)
            stripe_subscription_id = session.get('subscription')
            credits_to_add = int(metadata.get('credits_to_add', 360))  # Default fallback, but will use plan config
            is_new_user = metadata.get('is_new_user') == 'true'
            user_id = metadata.get('user_id')
            
            # Get Premium plan configuration for pricing and credits
            premium_plan = await plan_config_service.get_plan_config('premium')
            if premium_plan:
                # Use plan config values instead of metadata defaults
                credits_to_add = premium_plan.creditsIncluded
                plan_price = premium_plan.price
                plan_report_limit = premium_plan.reportLimit
                plan_member_limit = premium_plan.memberLimit
            else:
                # Fallback to defaults if plan config not found
                logger.warning("Premium plan config not found, using defaults")
                plan_price = 999900  # $9,999 in cents
                plan_report_limit = 360
                plan_member_limit = 1
            
            logger.info(f"Processing Premium subscription: org_id={org_id}, subscription_id={stripe_subscription_id}, credits={credits_to_add}")
            
            db = firestore.client()
            
            # Get organization directly from Firestore to check status
            org_doc = db.collection('organizations').document(org_id).get()
            if not org_doc.exists:
                logger.error(f"Organization {org_id} not found in Firestore")
                raise Exception(f"Organization {org_id} not found")
            
            org_data = org_doc.to_dict()
            existing_subscription_id = org_data.get('subscriptionId')
            org_status = org_data.get('status', 'active')  # Get status from Firestore, default to 'active'
            org_is_active = org_data.get('isActive', True)  # Also check isActive field
            
            # Get or create subscription
            stripe_extra = _stripe_subscription_period_fields(stripe_subscription_id)
            if not stripe_extra.get("currentPeriodEnd"):
                now = datetime.now(timezone.utc)
                stripe_extra["currentPeriodStart"] = stripe_extra.get("currentPeriodStart") or now
                stripe_extra["currentPeriodEnd"] = now + timedelta(days=365)
            if not stripe_extra.get("period"):
                stripe_extra["period"] = "yearly"

            if existing_subscription_id:
                updated_sub = await subscription_service.update_subscription(
                    existing_subscription_id,
                    SubscriptionUpdate(
                        planType="premium",
                        stripeSubscriptionId=stripe_subscription_id,
                        billingStatus="active",
                        price=plan_price,
                        totalReportLimit=plan_report_limit,
                        memberLimit=plan_member_limit,
                        isTrial=False,
                        isAutoRenew=True,
                        currentPeriodStart=stripe_extra.get("currentPeriodStart"),
                        currentPeriodEnd=stripe_extra.get("currentPeriodEnd"),
                        stripePriceId=stripe_extra.get("stripePriceId"),
                        period=stripe_extra.get("period"),
                        cancelAtPeriodEnd=stripe_extra.get("cancelAtPeriodEnd", False),
                    ),
                )
                if not updated_sub:
                    logger.error(
                        "Premium checkout: subscription %s not found; org %s",
                        existing_subscription_id,
                        org_id,
                    )
                else:
                    logger.info(f"Updated existing subscription for org {org_id}")
            else:
                # Create new subscription
                subscription_id = str(uuid.uuid4())
                sub_data = {
                    'organizationId': org_id,
                    'planType': 'premium',
                    'billingStatus': 'active',
                    'stripeSubscriptionId': stripe_subscription_id,
                    'price': plan_price,
                    'period': stripe_extra.get("period") or 'yearly',
                    'memberLimit': plan_member_limit,
                    'totalReportLimit': plan_report_limit,
                    'usedReportLimit': 0,
                    'currentPeriodStart': stripe_extra.get("currentPeriodStart"),
                    'currentPeriodEnd': stripe_extra.get("currentPeriodEnd"),
                    'stripePriceId': stripe_extra.get("stripePriceId"),
                    'isAutoRenew': True,
                    'isTrial': False,
                    'createdAt': firestore.SERVER_TIMESTAMP,
                    'updatedAt': firestore.SERVER_TIMESTAMP
                }
                db.collection('subscriptions').document(subscription_id).set(sub_data)
                
                # Update organization with subscription ID and activate
                db.collection('organizations').document(org_id).update({
                    'subscriptionId': subscription_id,
                    'status': 'active',
                    'isActive': True,
                    'updatedAt': firestore.SERVER_TIMESTAMP
                })
                
                logger.info(f"Created Premium subscription {subscription_id} for org {org_id}")
            
            # Activate organization if pending or inactive
            if org_status == 'pending' or not org_is_active:
                db.collection('organizations').document(org_id).update({
                    'status': 'active',
                    'isActive': True,
                    'updatedAt': firestore.SERVER_TIMESTAMP
                })
                logger.info(f"Activated pending/inactive organization {org_id}")
            
            # Activate user if new
            if is_new_user and user_id:
                db.collection('users').document(user_id).update({
                    'role': 'orgAdmin',
                    'status': 'active',
                    'updatedAt': firestore.SERVER_TIMESTAMP
                })
                logger.info(f"Activated new user {user_id} after Premium payment")
            
            # Add credits to wallet automatically - THIS IS CRITICAL
            try:
                wallet = await wallet_service.add_credits(
                    org_id=org_id,
                    credits=credits_to_add,
                    reason=f"Pro Plan Subscription - {credits_to_add} credits",
                    stripe_payment_id=session.get('payment_intent'),
                    grant_key=f"checkout_{session_id}",
                )
                logger.info(f"Successfully added {credits_to_add} credits to org {org_id}. New balance: {wallet.credits}")
            except Exception as e:
                logger.error(f"CRITICAL: Failed to add credits to org {org_id}: {str(e)}")
                # Re-raise to ensure we know about this critical error
                raise Exception(f"Failed to add credits to wallet: {str(e)}")
            
            logger.info(f"Premium subscription activated for org {org_id}")
        
    except Exception as e:
        logger.error(f"Error handling checkout completed: {str(e)}")
        raise


async def handle_invoice_paid(invoice: dict):
    """Handle invoice.paid event (subscription renewals)"""
    try:
        metadata = invoice.get('metadata', {}) or {}
        # Get subscription_id - it might be None for send_invoice subscriptions initially
        subscription_id = invoice.get('subscription')
        invoice_id = invoice.get('id')
        
        # If subscription_id is None, try to get it from the subscription field (different format)
        if not subscription_id and 'subscription' in invoice:
            subscription_id = invoice['subscription'] if isinstance(invoice['subscription'], str) else invoice['subscription'].get('id') if isinstance(invoice['subscription'], dict) else None
        
        logger.info(f"Processing invoice.paid webhook: invoice_id={invoice_id}, subscription_id={subscription_id}, invoice_keys={list(invoice.keys())[:10]}")
        
        # Track if subscription was found and processed
        sub_found = False
        
        # Try to get subscription_id from different invoice fields
        # Sometimes it's in 'subscription' field, sometimes it might be None for send_invoice subscriptions
        if not subscription_id and invoice.get('subscription'):
            subscription_id = invoice.get('subscription')
            logger.info(f"Found subscription_id from invoice.subscription field: {subscription_id}")
        
        # For subscription renewals, get org_id from subscription metadata
        if subscription_id:
            subscription = await stripe_service.get_subscription_details(subscription_id)
            if subscription:
                # Find subscription in Firestore by Stripe ID
                from firebase_admin import firestore
                db = firestore.client()
                
                logger.info(f"Looking up subscription in Firestore with stripeSubscriptionId={subscription_id}")
                subs = db.collection('subscriptions').where(
                    'stripeSubscriptionId', '==', subscription_id
                ).limit(1).stream()
                
                for sub_doc in subs:
                    sub_found = True
                    sub_found = True
                    sub_data = sub_doc.to_dict()
                    org_id = sub_data.get('organizationId')
                    plan_type = sub_data.get('planType')
                    
                    billing_reason = invoice.get('billing_reason') or ''
                    if billing_reason == 'subscription_update':
                        logger.info(
                            "Skipping renewal credits for proration/update invoice %s",
                            invoice_id,
                        )
                        continue
                    
                    # Handle Pro plan renewals
                    if org_id and (plan_type == PlanType.PRO or plan_type == 'pro'):
                        # Get Pro plan configuration for renewal credits and pricing
                        pro_plan = await plan_config_service.get_plan_config('pro')
                        if pro_plan:
                            renewal_credits = pro_plan.creditsIncluded
                            renewal_price = pro_plan.price / 100  # Convert cents to dollars
                        else:
                            # Fallback to defaults
                            renewal_credits = 180
                            renewal_price = 4999
                            logger.warning("Pro plan config not found for renewal, using defaults")
                        
                        # Renewal - add credits automatically
                        try:
                            wallet = await wallet_service.add_credits(
                                org_id=org_id,
                                credits=renewal_credits,
                                reason=f"Pro Plan Renewal - {renewal_credits} credits",
                                stripe_invoice_id=invoice.get('id')
                            )
                            logger.info(f"Successfully added {renewal_credits} renewal credits to org {org_id}. New balance: {wallet.credits}")
                        except Exception as e:
                            logger.error(f"Failed to add renewal credits to org {org_id}: {str(e)}")
                            # Continue processing even if credit addition fails
                        
                        # Get invoice URL from Stripe
                        invoice_url = None
                        if invoice.get('id'):
                            try:
                                stripe_invoice = stripe.Invoice.retrieve(invoice.get('id'))
                                if stripe_invoice.hosted_invoice_url:
                                    invoice_url = stripe_invoice.hosted_invoice_url
                                    logger.info(f"Retrieved invoice URL for renewal: {invoice_url}")
                            except Exception as e:
                                logger.warning(f"Could not fetch invoice URL for {invoice.get('id')}: {str(e)}")
                        
                        # Create transaction record
                        await transaction_service.create_transaction(
                            TransactionCreate(
                                organizationId=org_id,
                                type=TransactionType.SUBSCRIPTION,
                                amount=renewal_price,
                                credits=renewal_credits,
                                description="Pro Plan Renewal",
                                stripeInvoiceId=invoice.get('id'),
                                stripeInvoiceUrl=invoice_url,  # Store hosted invoice URL
                                status=TransactionStatus.COMPLETED
                            )
                        )
                        
                        logger.info(f"Pro subscription renewed for org {org_id}")
                    
                    # Handle Premium plan renewals
                    elif org_id and (plan_type == PlanType.PREMIUM or plan_type == 'premium'):
                        # Get Premium plan configuration for renewal credits and pricing
                        premium_plan = await plan_config_service.get_plan_config('premium')
                        if premium_plan:
                            renewal_credits = premium_plan.creditsIncluded
                            renewal_price = premium_plan.price / 100  # Convert cents to dollars
                        else:
                            # Fallback to defaults
                            renewal_credits = 360
                            renewal_price = 9999
                            logger.warning("Premium plan config not found for renewal, using defaults")
                        
                        # Renewal - add credits automatically
                        try:
                            wallet = await wallet_service.add_credits(
                                org_id=org_id,
                                credits=renewal_credits,
                                reason=f"Premium Plan Renewal - {renewal_credits} credits",
                                stripe_invoice_id=invoice.get('id')
                            )
                            logger.info(f"Successfully added {renewal_credits} renewal credits to org {org_id}. New balance: {wallet.credits}")
                        except Exception as e:
                            logger.error(f"Failed to add renewal credits to org {org_id}: {str(e)}")
                            # Continue processing even if credit addition fails
                        
                        # Get invoice URL from Stripe
                        invoice_url = None
                        if invoice.get('id'):
                            try:
                                stripe_invoice = stripe.Invoice.retrieve(invoice.get('id'))
                                if stripe_invoice.hosted_invoice_url:
                                    invoice_url = stripe_invoice.hosted_invoice_url
                                    logger.info(f"Retrieved invoice URL for renewal: {invoice_url}")
                            except Exception as e:
                                logger.warning(f"Could not fetch invoice URL for {invoice.get('id')}: {str(e)}")
                        
                        # Create transaction record
                        await transaction_service.create_transaction(
                            TransactionCreate(
                                organizationId=org_id,
                                type=TransactionType.SUBSCRIPTION,
                                amount=renewal_price,
                                credits=renewal_credits,
                                description="Premium Plan Renewal",
                                stripeInvoiceId=invoice.get('id'),
                                stripeInvoiceUrl=invoice_url,  # Store hosted invoice URL
                                status=TransactionStatus.COMPLETED
                            )
                        )
                        
                        logger.info(f"Premium subscription renewed for org {org_id}")
                    
                    # Handle Enterprise subscription payments (both initial and renewals)
                    elif org_id and (plan_type == PlanType.ENTERPRISE or plan_type == 'enterprise'):
                        # Get credits from subscription data
                        credits = int(sub_data.get('customCredits', 0) or metadata.get('credits', 0))
                        renewal_price = sub_data.get('customPrice', 0) / 100 if sub_data.get('customPrice') else 0
                        invoice_id = invoice.get('id')
                        
                        # Check if this is initial payment or renewal by checking subscription billing status
                        # Compare with string value since Firestore stores strings
                        try:
                            is_initial_payment = sub_data.get('billingStatus') == BillingStatus.PENDING.value or sub_data.get('billingStatus') == 'pending'
                        except AttributeError:
                            # Fallback if PENDING enum doesn't exist
                            is_initial_payment = sub_data.get('billingStatus') == 'pending'
                        
                        if credits > 0:
                            # Add credits (for both initial payment and renewals)
                            try:
                                wallet = await wallet_service.add_credits(
                                    org_id=org_id,
                                    credits=credits,
                                    reason=f"Enterprise Plan {'Initial Payment' if is_initial_payment else 'Renewal'} - {credits} credits",
                                    stripe_invoice_id=invoice_id
                                )
                                logger.info(f"Successfully added {credits} credits to org {org_id}. New balance: {wallet.credits}")
                            except Exception as e:
                                logger.error(f"Failed to add credits to org {org_id}: {str(e)}")
                                # Continue processing even if credit addition fails
                            
                            # Get invoice URL from Stripe
                            invoice_url = None
                            if invoice_id:
                                try:
                                    import stripe
                                    stripe_invoice = stripe.Invoice.retrieve(invoice_id)
                                    if stripe_invoice.hosted_invoice_url:
                                        invoice_url = stripe_invoice.hosted_invoice_url
                                        logger.info(f"Retrieved invoice URL for Enterprise payment: {invoice_url}")
                                except Exception as e:
                                    logger.warning(f"Could not fetch invoice URL for {invoice_id}: {str(e)}")
                            
                            # Update existing transaction if it exists (for initial payment)
                            # Otherwise create new transaction (for renewals)
                            db = firestore.client()
                            # Use string value for status comparison
                            transactions = db.collection('transactions').where(
                                filter=firestore.FieldFilter('stripeInvoiceId', '==', invoice_id)
                            ).where(
                                filter=firestore.FieldFilter('status', '==', 'pending')
                            ).limit(1).stream()
                            
                            transaction_updated = False
                            for trans_doc in transactions:
                                # Update existing pending transaction
                                update_data = {
                                    'status': TransactionStatus.COMPLETED,
                                    'updatedAt': firestore.SERVER_TIMESTAMP
                                }
                                if invoice_url:
                                    update_data['stripeInvoiceUrl'] = invoice_url
                                
                                trans_doc.reference.update(update_data)
                                transaction_updated = True
                                logger.info(f"Updated transaction {trans_doc.id} to completed for Enterprise invoice {invoice_id}")
                                break
                            
                            # If no existing transaction found, create new one (for renewals)
                            if not transaction_updated:
                                await transaction_service.create_transaction(
                                    TransactionCreate(
                                        organizationId=org_id,
                                        type=TransactionType.SUBSCRIPTION,
                                        amount=renewal_price,
                                        credits=credits,
                                        description="Enterprise Plan Renewal",
                                        stripeInvoiceId=invoice_id,
                                        stripeInvoiceUrl=invoice_url,
                                        status=TransactionStatus.COMPLETED
                                    )
                                )
                                logger.info(f"Created new transaction for Enterprise renewal for org {org_id}")
                            
                            # Update subscription billing status to ACTIVE if it was PENDING (initial payment)
                            if is_initial_payment:
                                sub_doc.reference.update({
                                    'billingStatus': BillingStatus.ACTIVE,
                                    'updatedAt': firestore.SERVER_TIMESTAMP
                                })
                                logger.info(f"Updated Enterprise subscription {sub_doc.id} billing status to ACTIVE after initial payment")
                                
                                # Also activate the organization
                                org_ref = db.collection('organizations').document(org_id)
                                org_ref.update({
                                    'status': 'active',
                                    'isActive': True,
                                    'updatedAt': firestore.SERVER_TIMESTAMP
                                })
                                logger.info(f"Activated organization {org_id} after Enterprise payment confirmation")
                            
                            logger.info(f"Enterprise subscription {'activated' if is_initial_payment else 'renewed'} for org {org_id}")
                
                if not sub_found:
                    logger.warning(f"No subscription found in Firestore with stripeSubscriptionId={subscription_id}")
            else:
                logger.warning(f"Could not retrieve subscription details from Stripe for subscription_id={subscription_id}")
        else:
            logger.info(f"No subscription_id in invoice, checking for legacy Enterprise invoice payment")
        
        # Handle Enterprise invoice payment (legacy - for old invoices created before subscription support)
        # Also handle case where subscription_id exists but subscription wasn't found in Firestore
        # Try to find transaction by invoice ID and update subscription from there
        # Only run fallback if subscription wasn't found via subscription_id lookup
        if not sub_found:
            invoice_id = invoice.get('id')
            logger.info(f"Attempting fallback: finding transaction by invoice_id={invoice_id}")
            
            from firebase_admin import firestore
            db = firestore.client()
            
            # Find transaction by invoice ID
            # Use string value for status comparison
            transactions = db.collection('transactions').where(
                filter=firestore.FieldFilter('stripeInvoiceId', '==', invoice_id)
            ).where(
                filter=firestore.FieldFilter('status', '==', 'pending')
            ).limit(1).stream()
            
            for trans_doc in transactions:
                trans_data = trans_doc.to_dict()
                org_id = trans_data.get('organizationId')
                
                if org_id:
                    logger.info(f"Found pending transaction for org {org_id}, updating subscription and organization")
                    
                    # Get organization to find subscription
                    org_ref = db.collection('organizations').document(org_id)
                    org_doc = org_ref.get()
                    
                    if org_doc.exists:
                        org_data = org_doc.to_dict()
                        subscription_id_firestore = org_data.get('subscriptionId')
                        
                        if subscription_id_firestore:
                            sub_ref = db.collection('subscriptions').document(subscription_id_firestore)
                            sub_doc = sub_ref.get()
                            
                            if sub_doc.exists:
                                sub_data = sub_doc.to_dict()
                                plan_type = sub_data.get('planType')
                                
                                # Only process Enterprise plans
                                if plan_type == PlanType.ENTERPRISE or plan_type == 'enterprise':
                                    credits = int(sub_data.get('customCredits', 0) or trans_data.get('credits', 0))
                                    try:
                                        is_initial_payment = sub_data.get('billingStatus') == BillingStatus.PENDING.value or sub_data.get('billingStatus') == 'pending'
                                    except AttributeError:
                                        # Fallback if PENDING enum doesn't exist
                                        is_initial_payment = sub_data.get('billingStatus') == 'pending'
                                    
                                    # Add credits
                                    if credits > 0:
                                        try:
                                            wallet = await wallet_service.add_credits(
                                                org_id=org_id,
                                                credits=credits,
                                                reason=f"Enterprise Plan {'Initial Payment' if is_initial_payment else 'Renewal'} - {credits} credits",
                                                stripe_invoice_id=invoice_id
                                            )
                                            logger.info(f"Successfully added {credits} credits to org {org_id}. New balance: {wallet.credits}")
                                        except Exception as e:
                                            logger.error(f"Failed to add credits to org {org_id}: {str(e)}")
                                    
                                    # Get invoice URL
                                    invoice_url = None
                                    try:
                                        import stripe
                                        stripe_invoice = stripe.Invoice.retrieve(invoice_id)
                                        if stripe_invoice.hosted_invoice_url:
                                            invoice_url = stripe_invoice.hosted_invoice_url
                                    except Exception as e:
                                        logger.warning(f"Could not fetch invoice URL for {invoice_id}: {str(e)}")
                                    
                                    # Update transaction
                                    update_data = {
                                        'status': TransactionStatus.COMPLETED,
                                        'updatedAt': firestore.SERVER_TIMESTAMP
                                    }
                                    if invoice_url:
                                        update_data['stripeInvoiceUrl'] = invoice_url
                                    
                                    trans_doc.reference.update(update_data)
                                    logger.info(f"Updated transaction {trans_doc.id} to completed for Enterprise invoice {invoice_id}")
                                    
                                    # Update subscription and organization if initial payment
                                    if is_initial_payment:
                                        sub_ref.update({
                                            'billingStatus': BillingStatus.ACTIVE.value,
                                            'updatedAt': firestore.SERVER_TIMESTAMP
                                        })
                                        logger.info(f"Updated Enterprise subscription {subscription_id_firestore} billing status to ACTIVE")
                                        
                                        org_ref.update({
                                            'status': 'active',
                                            'isActive': True,
                                            'updatedAt': firestore.SERVER_TIMESTAMP
                                        })
                                        logger.info(f"Activated organization {org_id} after Enterprise payment confirmation")
                                    
                                    break  # Found and processed, exit loop
        
        # Handle Enterprise invoice payment (legacy - for old invoices created before subscription support)
        if metadata.get('plan_type') == PlanType.ENTERPRISE:
            org_id = metadata.get('organization_id')
            credits = int(metadata.get('credits', 0))
            invoice_id = invoice.get('id')
            
            if org_id and credits and invoice_id:
                # Add credits to wallet
                await wallet_service.add_credits(
                    org_id=org_id,
                    credits=credits,
                    reason=f"Enterprise Invoice Payment - {credits} credits",
                    stripe_invoice_id=invoice_id
                )
                
                logger.info(f"Enterprise credits added for org {org_id}")
                
                # Update transaction status to COMPLETED
                from firebase_admin import firestore
                db = firestore.client()
                
                # Find transaction by invoice ID
                transactions = db.collection('transactions').where(
                    filter=firestore.FieldFilter('stripeInvoiceId', '==', invoice_id)
                ).where(
                    filter=firestore.FieldFilter('status', '==', TransactionStatus.PENDING.value)
                ).limit(1).stream()
                
                transaction_updated = False
                for trans_doc in transactions:
                    trans_data = trans_doc.to_dict()
                    
                    # Get invoice URL from Stripe
                    invoice_url = None
                    try:
                        import stripe
                        stripe_invoice = stripe.Invoice.retrieve(invoice_id)
                        if stripe_invoice.hosted_invoice_url:
                            invoice_url = stripe_invoice.hosted_invoice_url
                    except Exception as e:
                        logger.warning(f"Could not fetch invoice URL for {invoice_id}: {str(e)}")
                    
                    # Update transaction
                    update_data = {
                        'status': TransactionStatus.COMPLETED,
                        'updatedAt': firestore.SERVER_TIMESTAMP
                    }
                    if invoice_url:
                        update_data['stripeInvoiceUrl'] = invoice_url
                    
                    trans_doc.reference.update(update_data)
                    transaction_updated = True
                    logger.info(f"Updated transaction {trans_doc.id} to completed status for Enterprise invoice {invoice_id}")
                    break
                
                if not transaction_updated:
                    logger.warning(f"No pending transaction found for Enterprise invoice {invoice_id}")
                
                # Update subscription billing status to ACTIVE if needed
                org_ref = db.collection('organizations').document(org_id)
                org_doc = org_ref.get()
                if org_doc.exists:
                    org_data = org_doc.to_dict()
                    subscription_id = org_data.get('subscriptionId')
                    
                    if subscription_id:
                        sub_ref = db.collection('subscriptions').document(subscription_id)
                        sub_doc = sub_ref.get()
                        if sub_doc.exists:
                            sub_data = sub_doc.to_dict()
                            if sub_data.get('billingStatus') != BillingStatus.ACTIVE.value and sub_data.get('billingStatus') != 'active':
                                sub_ref.update({
                                    'billingStatus': BillingStatus.ACTIVE.value,
                                    'updatedAt': firestore.SERVER_TIMESTAMP
                                })
                                logger.info(f"Updated subscription {subscription_id} billing status to ACTIVE")
        
    except Exception as e:
        logger.error(f"Error handling invoice paid: {str(e)}")
        raise


async def handle_payment_failed(invoice: dict):
    """Handle invoice.payment_failed event"""
    try:
        subscription_id = invoice.get('subscription')
        
        if subscription_id:
            from firebase_admin import firestore
            db = firestore.client()
            
            subs = db.collection('subscriptions').where(
                'stripeSubscriptionId', '==', subscription_id
            ).limit(1).stream()
            
            for sub_doc in subs:
                sub_doc.reference.update({
                    'billingStatus': 'past_due',
                    'updatedAt': firestore.SERVER_TIMESTAMP
                })
                
                logger.warning(f"Payment failed for subscription {subscription_id}")
        
    except Exception as e:
        logger.error(f"Error handling payment failed: {str(e)}")
        raise


def _archive_and_remove_subscription_doc(
    db: firestore.client,
    sub_doc,
    stripe_sub_id: Optional[str],
    archive_reason: str
) -> dict:
    """Archive a subscription doc, delete live doc, and clear org subscriptionId."""
    sub_dict = sub_doc.to_dict() or {}
    org_id = sub_dict.get('organizationId')
    firestore_sub_id = sub_doc.id

    archive_ref = db.collection('subscription_archives').document()
    archive_payload = dict(sub_dict)
    archive_payload['archivedAt'] = firestore.SERVER_TIMESTAMP
    archive_payload['archivedReason'] = archive_reason
    archive_payload['originalSubscriptionId'] = firestore_sub_id
    archive_payload['stripeSubscriptionId'] = stripe_sub_id

    batch = db.batch()
    batch.set(archive_ref, archive_payload)
    batch.delete(sub_doc.reference)
    if org_id:
        org_ref = db.collection('organizations').document(org_id)
        batch.update(org_ref, {
            'subscriptionId': DELETE_FIELD,
            'updatedAt': firestore.SERVER_TIMESTAMP,
        })
    batch.commit()

    return {
        "archived_subscription_id": archive_ref.id,
        "deleted_subscription_id": firestore_sub_id,
        "organization_id": org_id,
    }


async def handle_subscription_deleted(subscription: dict):
    """
    Handle customer.subscription.deleted: archive the Firestore subscription document,
    delete it from `subscriptions`, and clear the organization's subscriptionId so the
    org has no active subscription until they choose a plan again.
    """
    try:
        stripe_sub_id = subscription.get('id')
        if not stripe_sub_id:
            logger.warning("customer.subscription.deleted: missing subscription id")
            return

        # Layer packs live on the wallet, not in `subscriptions`.
        if await _sync_layer_pack_from_subscription(subscription, cancelled=True):
            return

        db = firestore.client()
        sub_docs = list(
            db.collection('subscriptions')
            .where('stripeSubscriptionId', '==', stripe_sub_id)
            .limit(1)
            .stream()
        )

        if not sub_docs:
            logger.warning(
                f"No Firestore subscription found for Stripe subscription {stripe_sub_id}"
            )
            return

        result = _archive_and_remove_subscription_doc(
            db=db,
            sub_doc=sub_docs[0],
            stripe_sub_id=stripe_sub_id,
            archive_reason='stripe_customer_subscription_deleted'
        )

        logger.info(
            f"Archived subscription {result['deleted_subscription_id']} -> {result['archived_subscription_id']}, "
            f"removed live doc; org {result['organization_id']} subscriptionId cleared (Stripe {stripe_sub_id} deleted)"
        )

    except Exception as e:
        logger.error(f"Error handling subscription deleted: {str(e)}")
        raise


async def handle_subscription_updated(subscription: dict):
    """Handle customer.subscription.updated event"""
    try:
        subscription_id = subscription.get('id')
        cancel_at_period_end = subscription.get('cancel_at_period_end', False)
        status = subscription.get('status')

        # Layer packs live on the wallet, not in `subscriptions`.
        if await _sync_layer_pack_from_subscription(subscription, cancelled=False):
            return

        from firebase_admin import firestore
        db = firestore.client()
        
        subs = db.collection('subscriptions').where(
            'stripeSubscriptionId', '==', subscription_id
        ).limit(1).stream()
        
        for sub_doc in subs:
            sub_data = sub_doc.to_dict() or {}
            existing_plan = (sub_data.get('planType') or '').lower()

            update_data = {
                'cancelAtPeriodEnd': cancel_at_period_end,
                'billingStatus': status,
                'updatedAt': firestore.SERVER_TIMESTAMP
            }
            
            # Update period dates (top-level on old API versions, on items since basil)
            period_start, period_end = subscription_period(subscription)
            if period_start:
                update_data['currentPeriodStart'] = datetime.fromtimestamp(period_start)
            if period_end:
                update_data['currentPeriodEnd'] = datetime.fromtimestamp(period_end)
            
            items = subscription.get('items', {}).get('data', [])
            if items:
                price_obj = items[0].get('price') or {}
                price_id = price_obj.get('id')
                unit_amount = price_obj.get('unit_amount')
                recurring = price_obj.get('recurring') or {}
                interval = recurring.get('interval')
                stripe_period = None
                if interval == 'month':
                    stripe_period = 'monthly'
                elif interval == 'year':
                    stripe_period = 'yearly'
                resolved = stripe_service.resolve_plan_type_from_stripe_price_id(price_id)
                # Never map catalog Pro/Premium onto Enterprise/Trial (custom Stripe Prices).
                if resolved and existing_plan not in ('enterprise', 'trial'):
                    pc = await plan_config_service.get_plan_config(resolved)
                    if pc:
                        update_data['planType'] = resolved
                        update_data['price'] = unit_amount if unit_amount is not None else pc.price
                        update_data['totalReportLimit'] = pc.reportLimit
                        update_data['memberLimit'] = pc.memberLimit
                        update_data['stripePriceId'] = price_id
                        if stripe_period:
                            update_data['period'] = stripe_period
                elif price_id and unit_amount is not None and existing_plan == 'enterprise':
                    # Still sync amount and Stripe price id for enterprise custom subscriptions.
                    update_data['price'] = unit_amount
                    update_data['stripePriceId'] = price_id
                    if stripe_period:
                        update_data['period'] = stripe_period
            
            sub_doc.reference.update(update_data)
            
            logger.info(f"Subscription {subscription_id} updated")
        
    except Exception as e:
        logger.error(f"Error handling subscription updated: {str(e)}")
        raise


# ==================== Admin Endpoints ====================

@router.get("/subscriptions", dependencies=[Depends(check_superadmin)])
async def list_all_subscriptions():
    """List all subscriptions with Stripe data (superadmin only)"""
    try:
        subscriptions = await subscription_service.list_subscriptions()

        if not subscriptions:
            return []

        db = firestore.client()
        org_ids = list({sub.organizationId for sub in subscriptions if sub.organizationId})

        # Bulk fetch organizations and wallets instead of N+1 per-subscription queries
        org_refs = [db.collection('organizations').document(org_id) for org_id in org_ids]
        wallet_refs = [db.collection('wallets').document(org_id) for org_id in org_ids]

        org_docs = list(db.get_all(org_refs)) if org_refs else []
        wallet_docs = list(db.get_all(wallet_refs)) if wallet_refs else []

        org_map = {
            doc.id: (doc.to_dict() or {}).get('name', 'Unknown')
            for doc in org_docs if doc.exists
        }
        wallet_map = {
            doc.id: (doc.to_dict() or {}).get('credits', 0)
            for doc in wallet_docs if doc.exists
        }

        result = []
        for sub in subscriptions:
            result.append({
                **sub.dict(),
                'organizationName': org_map.get(sub.organizationId, 'Unknown'),
                'creditsRemaining': wallet_map.get(sub.organizationId, 0)
            })

        return result
        
    except Exception as e:
        logger.error(f"Error listing subscriptions: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))


@router.put("/subscriptions/{subscription_id}/cancel", dependencies=[Depends(check_superadmin)])
async def cancel_subscription(
    subscription_id: str,
    immediate: bool = False
):
    """Cancel a subscription (superadmin only)"""
    try:
        sub = await subscription_service.get_subscription(subscription_id)
        if not sub:
            raise HTTPException(status_code=404, detail="Subscription not found")
        
        if sub.stripeSubscriptionId:
            # Cancel in Stripe
            result = await stripe_service.cancel_subscription(
                sub.stripeSubscriptionId,
                immediate=immediate
            )
            
            # Update local record
            await subscription_service.update_subscription(
                subscription_id,
                SubscriptionUpdate(
                    cancelAtPeriodEnd=not immediate,
                    billingStatus='cancelled' if immediate else 'active'
                )
            )
            
            return {
                "message": "Subscription cancelled",
                "immediate": immediate,
                "stripe_result": result
            }
        else:
            # No Stripe subscription (Basic plan or manual)
            await subscription_service.update_subscription(
                subscription_id,
                SubscriptionUpdate(billingStatus='cancelled')
            )
            return {"message": "Subscription cancelled (no Stripe subscription)"}
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error cancelling subscription: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))


@router.delete("/subscriptions/{subscription_id}", dependencies=[Depends(check_superadmin)])
async def delete_subscription(subscription_id: str):
    """
    Permanently remove a subscription from active records:
    1) Delete/cancel in Stripe (when stripeSubscriptionId exists)
    2) Archive Firestore subscription doc
    3) Delete live subscription doc and clear org.subscriptionId
    """
    try:
        sub = await subscription_service.get_subscription(subscription_id)
        if not sub:
            raise HTTPException(status_code=404, detail="Subscription not found")

        stripe_result = None
        if sub.stripeSubscriptionId:
            stripe_result = await stripe_service.cancel_subscription(
                sub.stripeSubscriptionId,
                immediate=True
            )

        db = firestore.client()
        sub_doc = db.collection('subscriptions').document(subscription_id).get()
        if not sub_doc.exists:
            raise HTTPException(status_code=404, detail="Subscription document not found")

        archive_result = _archive_and_remove_subscription_doc(
            db=db,
            sub_doc=sub_doc,
            stripe_sub_id=sub.stripeSubscriptionId,
            archive_reason='superadmin_manual_delete'
        )

        logger.info(
            f"Superadmin deleted subscription {subscription_id}; archived as {archive_result['archived_subscription_id']}"
        )

        return {
            "message": "Subscription deleted and archived",
            "subscriptionId": subscription_id,
            "archiveId": archive_result["archived_subscription_id"],
            "organizationId": archive_result["organization_id"],
            "stripe_result": stripe_result,
        }

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error deleting subscription: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/subscriptions/{subscription_id}/sync", dependencies=[Depends(check_superadmin)])
async def sync_subscription_from_stripe(subscription_id: str):
    """Sync a subscription record from Stripe source-of-truth (superadmin only)."""
    try:
        sub = await subscription_service.get_subscription(subscription_id)
        if not sub:
            raise HTTPException(status_code=404, detail="Subscription not found")

        if not sub.stripeSubscriptionId:
            return {
                "message": "No Stripe subscription linked; nothing to sync",
                "subscription": sub.dict()
            }

        # Plain dict: the code below uses .get, which stripe-python 15 objects lack.
        stripe_sub = stripe.Subscription.retrieve(
            sub.stripeSubscriptionId,
            expand=["items.data.price"]
        ).to_dict()
        period_start, period_end = subscription_period(stripe_sub)

        stripe_price = None
        stripe_period = None
        stripe_price_id = None
        resolved_plan = None
        if stripe_sub.get("items") and stripe_sub["items"].get("data"):
            first_item = stripe_sub["items"]["data"][0]
            price_obj = first_item.get("price") or {}
            stripe_price = price_obj.get("unit_amount")
            stripe_price_id = price_obj.get("id")
            recurring = price_obj.get("recurring") or {}
            interval = recurring.get("interval")
            if interval == "month":
                stripe_period = "monthly"
            elif interval == "year":
                stripe_period = "yearly"
            resolved_plan = stripe_service.resolve_plan_type_from_stripe_price_id(stripe_price_id)

        # Enterprise / Trial use custom Stripe Prices or non-catalog terms — never overwrite
        # planType or catalog limits from Pro/Premium price ID resolution.
        existing_plan = (sub.planType or "").lower()
        plan_update: dict = {}
        if resolved_plan and existing_plan not in ("enterprise", "trial"):
            plan_update["planType"] = resolved_plan
            pc = await plan_config_service.get_plan_config(resolved_plan)
            if pc:
                plan_update["totalReportLimit"] = pc.reportLimit
                plan_update["memberLimit"] = pc.memberLimit

        update_payload = SubscriptionUpdate(
            billingStatus=stripe_sub.get("status") or sub.billingStatus,
            isAutoRenew=not stripe_sub.get("cancel_at_period_end", False),
            cancelAtPeriodEnd=stripe_sub.get("cancel_at_period_end", False),
            currentPeriodStart=datetime.fromtimestamp(period_start) if period_start else sub.currentPeriodStart,
            currentPeriodEnd=datetime.fromtimestamp(period_end) if period_end else sub.currentPeriodEnd,
            period=stripe_period or sub.period,
            price=stripe_price if stripe_price is not None else sub.price,
            stripePriceId=stripe_price_id if stripe_price_id else sub.stripePriceId,
            planType=plan_update.get("planType") if plan_update.get("planType") else None,
            totalReportLimit=plan_update.get("totalReportLimit") if plan_update.get("totalReportLimit") is not None else None,
            memberLimit=plan_update.get("memberLimit") if plan_update.get("memberLimit") is not None else None,
        )

        updated = await subscription_service.update_subscription(subscription_id, update_payload)
        return {
            "message": "Subscription synced from Stripe",
            "subscription": updated.dict() if updated else sub.dict()
        }

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error syncing subscription from Stripe: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/enterprise/create-invoice", dependencies=[Depends(check_superadmin)])
async def create_enterprise_invoice(request: EnterpriseInvoiceRequest):
    """Create Enterprise billing via Stripe Subscription + hosted invoice (superadmin only)."""
    import uuid as uuid_lib

    try:
        # Get organization
        org = await organization_service.get_organization(request.organizationId)
        if not org:
            raise HTTPException(status_code=404, detail="Organization not found")

        # Get or create Stripe customer
        customer_id = await stripe_service.get_or_create_customer(
            org_id=request.organizationId,
            email=org.contactEmail or '',
            name=org.name
        )

        # Stripe Subscription with custom Price (shows as recurring in Stripe; invoice for collection)
        result = await stripe_service.create_enterprise_subscription(
            org_id=request.organizationId,
            customer_id=customer_id,
            amount_cents=request.amount,
            credits=request.credits,
            period=request.period,
            description=request.description,
        )

        db = firestore.client()
        invoice_id = result.get("invoice_id")
        hosted_url = result.get("invoice_url")
        stripe_sub_id = result.get("subscription_id")
        stripe_price_id = result.get("price_id")
        period = request.period or "yearly"
        is_auto_renew = period != "one-time"

        # Subscription stays pending until invoice.paid webhook completes payment
        pending_update = SubscriptionUpdate(
            planType=PlanType.ENTERPRISE,
            customPrice=request.amount,
            customCredits=request.credits,
            memberLimit=request.memberLimit,
            billingStatus=BillingStatus.PENDING.value,
        )

        if org.subscriptionId:
            updated = await subscription_service.update_subscription(
                org.subscriptionId,
                pending_update,
            )
            if not updated:
                logger.error(
                    "Enterprise invoice: subscription %s not found for org %s",
                    org.subscriptionId,
                    request.organizationId,
                )
                raise HTTPException(status_code=404, detail="Subscription record not found")
            sub_ref = db.collection("subscriptions").document(org.subscriptionId)
            sub_ref.update({
                "stripeCustomerId": customer_id,
                "stripeSubscriptionId": stripe_sub_id,
                "stripePriceId": stripe_price_id,
                "stripeInvoiceId": invoice_id,
                "stripeInvoiceUrl": hosted_url,
                "period": period,
                "isAutoRenew": is_auto_renew,
                "cancelAtPeriodEnd": period == "one-time",
                "updatedAt": firestore.SERVER_TIMESTAMP,
            })
            db.collection("organizations").document(request.organizationId).update({
                "stripeCustomerId": customer_id,
                "updatedAt": firestore.SERVER_TIMESTAMP,
            })
        else:
            subscription_id = str(uuid_lib.uuid4())
            sub_data = {
                "organizationId": request.organizationId,
                "planType": str(PlanType.ENTERPRISE.value),
                "billingStatus": BillingStatus.PENDING.value,
                "price": request.amount,
                "customPrice": request.amount,
                "customCredits": request.credits,
                "memberLimit": request.memberLimit,
                "period": period,
                "totalReportLimit": 0,
                "usedReportLimit": 0,
                "stripeSubscriptionId": stripe_sub_id,
                "stripePriceId": stripe_price_id,
                "stripeInvoiceId": invoice_id,
                "stripeInvoiceUrl": hosted_url,
                "isAutoRenew": is_auto_renew,
                "cancelAtPeriodEnd": period == "one-time",
                "isTrial": False,
                "createdAt": firestore.SERVER_TIMESTAMP,
                "updatedAt": firestore.SERVER_TIMESTAMP,
            }
            db.collection("subscriptions").document(subscription_id).set(sub_data)
            db.collection("organizations").document(request.organizationId).update({
                "subscriptionId": subscription_id,
                "stripeCustomerId": customer_id,
                "updatedAt": firestore.SERVER_TIMESTAMP,
            })
            logger.info(
                "Created pending Enterprise subscription %s for org %s (Stripe sub %s, invoice %s)",
                subscription_id,
                request.organizationId,
                stripe_sub_id,
                invoice_id,
            )

        # Create transaction record
        await transaction_service.create_transaction(
            TransactionCreate(
                organizationId=request.organizationId,
                type=TransactionType.SUBSCRIPTION,
                amount=request.amount / 100,  # Convert cents to dollars
                credits=request.credits,
                description=f"Enterprise Subscription: {request.description}",
                stripeInvoiceId=invoice_id,
                stripeInvoiceUrl=hosted_url,
                status=TransactionStatus.PENDING  # Will be completed when paid
            )
        )

        return {
            "invoice_id": invoice_id,
            "invoice_url": hosted_url,
            "subscription_id": stripe_sub_id,
            "price_id": stripe_price_id,
            "amount": result.get("amount"),
            "credits": result.get("credits"),
            "status": result.get("status"),
            "organizationId": request.organizationId,
        }

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error creating Enterprise invoice: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/invoices/{invoice_id}/hosted-url", dependencies=[Depends(check_superadmin)])
async def get_stripe_invoice_hosted_url(invoice_id: str):
    """
    Superadmin: fetch the hosted invoice / payment page URL from Stripe.
    Use when the invoice was created but the link was not copied (older rows may lack URL in Firestore).
    """
    try:
        inv = stripe.Invoice.retrieve(invoice_id)
        return {
            "invoice_id": inv.id,
            "hosted_invoice_url": inv.hosted_invoice_url,
            "invoice_pdf": inv.invoice_pdf,
            "status": inv.status,
        }
    except stripe.error.InvalidRequestError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        logger.error(f"Error retrieving Stripe invoice {invoice_id}: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/wallets", dependencies=[Depends(check_superadmin)])
async def list_all_wallets(
    page: Optional[int] = None,
    page_size: int = 20
):
    """List all organization wallets (superadmin only)"""
    try:
        if page is not None and page < 1:
            raise HTTPException(status_code=400, detail="page must be >= 1")
        if page_size < 1 or page_size > 200:
            raise HTTPException(status_code=400, detail="page_size must be between 1 and 200")

        wallets = await wallet_service.list_wallets()

        # Enrich with organization names in bulk
        db = firestore.client()
        org_ids = list({wallet.organizationId for wallet in wallets if wallet.organizationId})
        org_refs = [db.collection('organizations').document(org_id) for org_id in org_ids]
        org_docs = list(db.get_all(org_refs)) if org_refs else []
        org_map = {
            doc.id: (doc.to_dict() or {}).get('name', 'Unknown')
            for doc in org_docs if doc.exists
        }

        enriched_wallets = [{
            **wallet.dict(),
            'organizationName': org_map.get(wallet.organizationId, 'Unknown')
        } for wallet in wallets]

        # Sort by recently updated/created first
        enriched_wallets.sort(
            key=lambda w: (w.get('updatedAt') or w.get('createdAt') or datetime.min),
            reverse=True
        )

        # Backward compatibility: if page is not requested, return plain list
        if page is None:
            return enriched_wallets

        total = len(enriched_wallets)
        total_pages = max(1, (total + page_size - 1) // page_size)
        current_page = min(page, total_pages)
        start_idx = (current_page - 1) * page_size
        end_idx = start_idx + page_size

        return {
            "items": enriched_wallets[start_idx:end_idx],
            "page": current_page,
            "page_size": page_size,
            "total": total,
            "total_pages": total_pages
        }
        
    except Exception as e:
        logger.error(f"Error listing wallets: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/wallets/{org_id}", dependencies=[Depends(check_superadmin)])
async def get_wallet(org_id: str):
    """Get wallet for specific organization (superadmin only)"""
    try:
        wallet = await wallet_service.get_or_create_wallet(org_id)
        org = await organization_service.get_organization(org_id)
        
        return {
            **wallet.dict(),
            'organizationName': org.name if org else 'Unknown'
        }
        
    except Exception as e:
        logger.error(f"Error getting wallet: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/wallets/{org_id}/add-credits", dependencies=[Depends(check_superadmin)])
async def admin_add_credits(
    org_id: str,
    credits: int,
    reason: str = "Manual adjustment by admin"
):
    """Manually add credits to organization wallet (superadmin only)"""
    try:
        wallet = await wallet_service.add_credits(
            org_id=org_id,
            credits=credits,
            reason=reason
        )
        
        # Create transaction record
        await transaction_service.create_transaction(
            TransactionCreate(
                organizationId=org_id,
                type=TransactionType.MANUAL_ADJUSTMENT,
                amount=0,
                credits=credits,
                description=reason,
                status=TransactionStatus.COMPLETED
            )
        )
        
        return {
            "message": f"Added {credits} credits to organization",
            "new_balance": wallet.credits
        }
        
    except Exception as e:
        logger.error(f"Error adding credits: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/trial/create", dependencies=[Depends(check_superadmin)])
async def create_trial_subscription(request: TrialSubscriptionRequest):
    """
    Create a trial subscription for an organization (superadmin only).
    Used for onboarding new customers after demo calls.
    """
    from firebase_admin import firestore
    from datetime import datetime, timedelta
    import uuid
    
    try:
        # Get organization
        org = await organization_service.get_organization(request.organizationId)
        if not org:
            raise HTTPException(status_code=404, detail="Organization not found")
        
        # Calculate trial end date
        from datetime import timezone
        start_date = datetime.now(timezone.utc)
        end_date = start_date + timedelta(days=request.days)
        
        # Create or update subscription
        subscription_id = org.subscriptionId
        if not subscription_id:
            subscription_id = str(uuid.uuid4())
        
        subscription_data = {
            'organizationId': request.organizationId,
            'planType': PlanType.TRIAL.value,  # Use string value for Firestore
            'billingStatus': BillingStatus.TRIALING.value,  # Use string value for Firestore
            'isTrial': True,
            'isAutoRenew': False,  # Trials don't auto-renew
            'price': 0,  # Free trial
            'totalReportLimit': request.credits,
            'usedReportLimit': 0,
            'memberLimit': request.memberLimit,
            'period': 'trial',
            'currentPeriodStart': start_date,
            'currentPeriodEnd': end_date,
            'cancelAtPeriodEnd': True,  # Auto-cancel at end of trial
            'createdAt': firestore.SERVER_TIMESTAMP,
            'updatedAt': firestore.SERVER_TIMESTAMP
        }
        
        db = firestore.client()
        db.collection('subscriptions').document(subscription_id).set(subscription_data)
        
        # Update organization with subscription ID
        db.collection('organizations').document(request.organizationId).update({
            'subscriptionId': subscription_id,
            'status': 'active',
            'isActive': True,  # Ensure isActive is set for Organization model
            'updatedAt': firestore.SERVER_TIMESTAMP
        })
        
        # Create wallet and add trial credits (get_or_create_wallet handles creation if needed)
        await wallet_service.get_or_create_wallet(request.organizationId)
        
        await wallet_service.add_credits(
            org_id=request.organizationId,
            credits=request.credits,
            reason=f"Trial subscription: {request.description or f'{request.days} days trial with {request.credits} credits'}"
        )
        
        # Create transaction record
        await transaction_service.create_transaction(
            TransactionCreate(
                organizationId=request.organizationId,
                type=TransactionType.MANUAL_ADJUSTMENT,
                amount=0,
                credits=request.credits,
                description=f"Trial Subscription: {request.description or f'{request.days} days, {request.credits} credits'}",
                status=TransactionStatus.COMPLETED
            )
        )
        
        logger.info(f"Created trial subscription {subscription_id} for org {request.organizationId}: {request.days} days, {request.credits} credits")
        
        return {
            "subscriptionId": subscription_id,
            "organizationId": request.organizationId,
            "planType": "trial",
            "credits": request.credits,
            "days": request.days,
            "startDate": start_date.isoformat(),
            "endDate": end_date.isoformat(),
            "message": f"Trial subscription created: {request.days} days with {request.credits} credits"
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error creating trial subscription: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/custom-plan/create", dependencies=[Depends(check_superadmin)])
async def create_custom_plan(request: CustomPlanRequest):
    """
    Create a custom plan for an organization (superadmin only).
    Used for creating tailored plans based on customer needs after demo calls.
    """
    from firebase_admin import firestore
    from datetime import datetime, timedelta
    import uuid
    
    try:
        # Get organization
        org = await organization_service.get_organization(request.organizationId)
        if not org:
            raise HTTPException(status_code=404, detail="Organization not found")
        
        # Calculate dates
        from datetime import timezone
        start_date = request.startDate or datetime.now(timezone.utc)
        if request.endDate:
            end_date = request.endDate
        elif request.period == "yearly":
            end_date = start_date + timedelta(days=365)
        elif request.period == "monthly":
            end_date = start_date + timedelta(days=30)
        else:  # one-time
            end_date = None
        
        # Get or create Stripe customer (if price > 0)
        stripe_customer_id = None
        stripe_subscription_id = None
        stripe_price_id = None
        stripe_invoice_id = None
        stripe_invoice_url = None

        if request.price > 0:
            # Get organization contact email and name
            org_email = org.contactEmail or ''
            org_name = org.name
            
            # Get or create Stripe customer
            stripe_customer_id = await stripe_service.get_or_create_customer(
                org_id=request.organizationId,
                email=org_email,
                name=org_name
            )
            
            # Create Stripe subscription (like Premium plan)
            subscription_description = f"Custom Plan: {request.planName} - {request.description or f'{request.credits} credits, {request.period} period'}"
            subscription_result = await stripe_service.create_enterprise_subscription(
                org_id=request.organizationId,
                customer_id=stripe_customer_id,
                amount_cents=request.price,
                credits=request.credits,
                period=request.period,
                description=subscription_description
            )
            
            stripe_subscription_id = subscription_result['subscription_id']
            stripe_price_id = subscription_result['price_id']
            stripe_invoice_id = subscription_result.get('invoice_id')
            stripe_invoice_url = subscription_result.get('invoice_url')
        
        # Create or update subscription
        subscription_id = org.subscriptionId
        if not subscription_id:
            subscription_id = str(uuid.uuid4())
        
        # Set billing status based on whether payment is required
        # If price > 0, set to PENDING until payment is confirmed
        # If price == 0, set to ACTIVE immediately (free plan)
        # Use try-except to handle cases where PENDING might not be available in production
        try:
            initial_billing_status = BillingStatus.ACTIVE.value if request.price == 0 else BillingStatus.PENDING.value
        except AttributeError:
            # Fallback to string literals if enum value doesn't exist (e.g., in older production builds)
            initial_billing_status = "active" if request.price == 0 else "pending"
            logger.warning(f"BillingStatus.PENDING not found, using string literal 'pending'")
        
        # Ensure all values are serializable for Firestore
        # Convert enums to strings, handle None values, etc.
        subscription_data = {
            'organizationId': str(request.organizationId),
            'planType': str(PlanType.ENTERPRISE.value),  # Use string value for Firestore
            'billingStatus': str(initial_billing_status),  # PENDING until payment confirmed - ensure it's a string
            'isTrial': False,
            'isAutoRenew': bool(request.period != "one-time"),
            'price': int(request.price),
            'customPrice': int(request.price),
            'customCredits': int(request.credits),
            'totalReportLimit': int(request.credits),
            'usedReportLimit': 0,
            'memberLimit': int(request.memberLimit),
            'period': str(request.period),
            'currentPeriodStart': start_date,
            'currentPeriodEnd': end_date if end_date else None,
            'cancelAtPeriodEnd': bool(request.period == "one-time"),  # Auto-cancel if one-time
            'createdAt': firestore.SERVER_TIMESTAMP,
            'updatedAt': firestore.SERVER_TIMESTAMP
        }
        
        # Add Stripe IDs only if they exist
        if stripe_customer_id:
            subscription_data['stripeCustomerId'] = str(stripe_customer_id)
        if stripe_subscription_id:
            subscription_data['stripeSubscriptionId'] = str(stripe_subscription_id)
        if stripe_price_id:
            subscription_data['stripePriceId'] = str(stripe_price_id)
        if stripe_invoice_id:
            subscription_data['stripeInvoiceId'] = str(stripe_invoice_id)
        if stripe_invoice_url:
            subscription_data['stripeInvoiceUrl'] = str(stripe_invoice_url)

        db = firestore.client()
        try:
            db.collection('subscriptions').document(subscription_id).set(subscription_data)
        except Exception as e:
            logger.error(f"Error setting subscription data to Firestore: {str(e)}")
            logger.error(f"Subscription data: {subscription_data}")
            raise
        
        # Update organization with subscription ID and Stripe customer ID
        # Only activate organization if it's a free plan (price == 0)
        # For paid plans, organization will be activated when payment is confirmed
        org_update_data = {
            'subscriptionId': subscription_id,
            'updatedAt': firestore.SERVER_TIMESTAMP
        }
        if request.price == 0:
            # Free plan - activate immediately
            org_update_data['status'] = 'active'
            org_update_data['isActive'] = True
        else:
            # Paid plan - keep inactive until payment confirmed
            # Don't set status to 'pending' - just keep isActive as False
            # The status field might not be validated, so we'll only update isActive
            org_update_data['isActive'] = False
        if stripe_customer_id:
            org_update_data['stripeCustomerId'] = stripe_customer_id
        
        db.collection('organizations').document(request.organizationId).update(org_update_data)
        
        # Get organization admin user ID to assign as org admin
        org_doc = db.collection('organizations').document(request.organizationId).get()
        if org_doc.exists:
            org_data = org_doc.to_dict()
            admin_user_id = org_data.get('adminUserId')
            
            # If there's an admin user, assign them as org admin
            if admin_user_id:
                # Add to orgAdmins array
                await organization_service.add_org_admin(request.organizationId, admin_user_id)
                
                # Update user role to orgAdmin (camelCase to match frontend)
                user_ref = db.collection('users').document(admin_user_id)
                user_doc = user_ref.get()
                if user_doc.exists:
                    user_data = user_doc.to_dict()
                    current_role = user_data.get('role', 'default')
                    
                    # Update role to orgAdmin if not already superadmin
                    if current_role != 'orgAdmin' and current_role != 'superadmin':
                        user_ref.update({
                            'role': 'orgAdmin',
                            'updatedAt': firestore.SERVER_TIMESTAMP
                        })
                        logger.info(f"Assigned user {admin_user_id} as org admin for Enterprise plan")
        
        # Create wallet (get_or_create_wallet handles creation if needed)
        await wallet_service.get_or_create_wallet(request.organizationId)
        
        # Only add credits immediately if it's a free plan (price == 0)
        # For paid plans, credits will be added when invoice is paid (via webhook)
        if request.price == 0:
            await wallet_service.add_credits(
                org_id=request.organizationId,
                credits=request.credits,
                reason=f"Custom Plan: {request.planName} - {request.description or 'Free custom plan credits'}"
            )
        
        # Create transaction record
        if request.price > 0:
            # Transaction is PENDING until subscription payment is confirmed
            try:
                transaction = await transaction_service.create_transaction(
                    TransactionCreate(
                        organizationId=request.organizationId,
                        type=TransactionType.SUBSCRIPTION,
                        amount=request.price / 100,  # Convert cents to dollars
                        credits=request.credits,
                        description=f"Custom Plan: {request.planName} - {request.description or ''}",
                        status=TransactionStatus.PENDING,  # Will be completed when subscription is active
                        stripeInvoiceId=stripe_invoice_id,
                        stripeInvoiceUrl=stripe_invoice_url
                    )
                )
            except Exception as trans_error:
                logger.error(f"Error creating transaction: {str(trans_error)}")
                logger.error(f"Transaction error type: {type(trans_error)}")
                logger.error(f"Transaction error details: {trans_error}")
                # Don't fail the whole operation if transaction creation fails
                # The subscription is already created, transaction can be created later
                logger.warning("Continuing despite transaction creation error")
        else:
            # Free custom plan
            await transaction_service.create_transaction(
                TransactionCreate(
                    organizationId=request.organizationId,
                    type=TransactionType.MANUAL_ADJUSTMENT,
                    amount=0,
                    credits=request.credits,
                    description=f"Custom Plan: {request.planName} - {request.description or 'Free custom plan'}",
                    status=TransactionStatus.COMPLETED
                )
            )
        
        logger.info(f"Created custom plan {subscription_id} for org {request.organizationId}: {request.planName}, {request.credits} credits, ${request.price/100}")
        
        return {
            "subscriptionId": subscription_id,
            "organizationId": request.organizationId,
            "planName": request.planName,
            "planType": "enterprise",
            "credits": request.credits,
            "price": request.price,
            "period": request.period,
            "startDate": start_date.isoformat(),
            "endDate": end_date.isoformat() if end_date else None,
            "stripeCustomerId": stripe_customer_id,
            "stripeSubscriptionId": stripe_subscription_id,
            "stripePriceId": stripe_price_id,
            "invoice_id": stripe_invoice_id,
            "invoice_url": stripe_invoice_url,
            "message": f"Custom plan '{request.planName}' created successfully as subscription"
        }
        
    except HTTPException:
        raise
    except Exception as e:
        import traceback
        error_traceback = traceback.format_exc()
        logger.error(f"Error creating custom plan: {str(e)}")
        logger.error(f"Error type: {type(e)}")
        logger.error(f"Error details: {repr(e)}")
        logger.error(f"Traceback: {error_traceback}")
        # Ensure error detail is a string, not an enum
        error_detail = str(e) if not isinstance(e, Enum) else str(e.value) if hasattr(e, 'value') else str(e)
        raise HTTPException(status_code=500, detail=error_detail)


@router.post("/invoice/{invoice_id}/mark-paid", dependencies=[Depends(check_superadmin)])
async def mark_invoice_paid(invoice_id: str):
    """
    Mark an invoice as paid manually (for cash payments or manual processing).
    Updates transaction status and subscription billing status.
    """
    from firebase_admin import firestore
    from datetime import timezone
    import stripe
    
    try:
        db = firestore.client()
        
        # Find transaction by invoice ID
        transactions = db.collection('transactions').where(
            'stripeInvoiceId', '==', invoice_id
        ).limit(1).stream()
        
        transaction_doc = None
        transaction_data = None
        for trans_doc in transactions:
            transaction_doc = trans_doc
            transaction_data = trans_doc.to_dict()
            break
        
        if not transaction_doc or not transaction_data:
            raise HTTPException(status_code=404, detail="Transaction not found for this invoice")
        
        org_id = transaction_data.get('organizationId')
        if not org_id:
            raise HTTPException(status_code=400, detail="Transaction missing organizationId")
        
        # Update transaction status to COMPLETED
        transaction_doc.reference.update({
            'status': TransactionStatus.COMPLETED,
            'updatedAt': firestore.SERVER_TIMESTAMP
        })
        
        # Update subscription billing status to ACTIVE
        org_ref = db.collection('organizations').document(org_id)
        org_doc = org_ref.get()
        if org_doc.exists:
            org_data = org_doc.to_dict()
            subscription_id = org_data.get('subscriptionId')
            
            if subscription_id:
                sub_ref = db.collection('subscriptions').document(subscription_id)
                sub_doc = sub_ref.get()
                if sub_doc.exists:
                    sub_ref.update({
                        'billingStatus': BillingStatus.ACTIVE,
                        'updatedAt': firestore.SERVER_TIMESTAMP
                    })
                    logger.info(f"Updated subscription {subscription_id} billing status to ACTIVE")
        
        # Optionally void the Stripe invoice to indicate it was handled outside Stripe
        try:
            invoice = stripe.Invoice.retrieve(invoice_id)
            if invoice.status == 'open' or invoice.status == 'draft':
                # Void the invoice to indicate it was handled outside Stripe
                stripe.Invoice.void_invoice(invoice_id)
                logger.info(f"Voided Stripe invoice {invoice_id} (handled outside Stripe)")
        except Exception as e:
            logger.warning(f"Could not void Stripe invoice {invoice_id}: {str(e)}")
            # Continue even if Stripe operation fails
        
        logger.info(f"Marked invoice {invoice_id} as paid for org {org_id}")
        
        return {
            "success": True,
            "invoiceId": invoice_id,
            "transactionId": transaction_doc.id,
            "organizationId": org_id,
            "message": "Invoice marked as paid successfully"
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error marking invoice as paid: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/invoice/{invoice_id}/sync-status")
async def sync_invoice_status(invoice_id: str, current_user=Depends(get_current_user)):
    """
    Manually sync invoice payment status from Stripe.
    Useful if webhook hasn't fired yet or to refresh status.
    """
    from firebase_admin import firestore
    import stripe
    
    try:
        db = firestore.client()
        
        # Find transaction by invoice ID
        transactions = db.collection('transactions').where(
            'stripeInvoiceId', '==', invoice_id
        ).limit(1).stream()
        
        transaction_doc = None
        transaction_data = None
        for trans_doc in transactions:
            transaction_doc = trans_doc
            transaction_data = trans_doc.to_dict()
            break
        
        if not transaction_doc:
            raise HTTPException(status_code=404, detail="Transaction not found for this invoice")
        
        org_id = transaction_data.get('organizationId')
        if not org_id:
            raise HTTPException(status_code=400, detail="Transaction missing organizationId")
        _require_org_access(db, current_user.userId, org_id)
        
        # Retrieve invoice from Stripe
        stripe_invoice = stripe.Invoice.retrieve(invoice_id)
        
        # Check if invoice is paid
        if stripe_invoice.status == 'paid':
            # Update transaction status to COMPLETED if it's still pending
            if transaction_data.get('status') != TransactionStatus.COMPLETED:
                update_data = {
                    'status': TransactionStatus.COMPLETED,
                    'updatedAt': firestore.SERVER_TIMESTAMP
                }
                
                # Store invoice URL if available
                if stripe_invoice.hosted_invoice_url:
                    update_data['stripeInvoiceUrl'] = stripe_invoice.hosted_invoice_url
                
                transaction_doc.reference.update(update_data)
                
                # Update subscription billing status to ACTIVE
                org_ref = db.collection('organizations').document(org_id)
                org_doc = org_ref.get()
                if org_doc.exists:
                    org_data = org_doc.to_dict()
                    subscription_id = org_data.get('subscriptionId')
                    
                    if subscription_id:
                        sub_ref = db.collection('subscriptions').document(subscription_id)
                        sub_doc = sub_ref.get()
                        if sub_doc.exists:
                            sub_data = sub_doc.to_dict()
                            if sub_data.get('billingStatus') != BillingStatus.ACTIVE:
                                sub_ref.update({
                                    'billingStatus': BillingStatus.ACTIVE,
                                    'updatedAt': firestore.SERVER_TIMESTAMP
                                })
                
                logger.info(f"Synced invoice {invoice_id} status: paid. Updated transaction {transaction_doc.id}")
                return {
                    "success": True,
                    "invoiceId": invoice_id,
                    "status": "paid",
                    "transactionUpdated": True,
                    "message": "Invoice is paid and transaction has been updated"
                }
        else:
            return {
                "success": True,
                "invoiceId": invoice_id,
                "status": stripe_invoice.status,
                "transactionUpdated": False,
                "message": f"Invoice status is {stripe_invoice.status}, not paid yet"
            }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error syncing invoice status: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/transactions", dependencies=[Depends(check_superadmin)])
async def list_transactions(
    org_id: Optional[str] = None,
    type: Optional[str] = None,
    limit: int = 100,
    page: Optional[int] = None,
    page_size: int = 20
):
    """List all transactions (superadmin only)"""
    try:
        if page is not None and page < 1:
            raise HTTPException(status_code=400, detail="page must be >= 1")
        if page_size < 1 or page_size > 200:
            raise HTTPException(status_code=400, detail="page_size must be between 1 and 200")

        fetch_limit = limit if page is None else max(limit, 5000)
        transactions = await transaction_service.get_transactions_with_org_names(
            org_id=org_id,
            transaction_type=type,
            limit=fetch_limit
        )

        # Backward compatibility: if page is not requested, return plain list
        if page is None:
            return transactions

        total = len(transactions)
        total_pages = max(1, (total + page_size - 1) // page_size)
        current_page = min(page, total_pages)
        start_idx = (current_page - 1) * page_size
        end_idx = start_idx + page_size

        return {
            "items": transactions[start_idx:end_idx],
            "page": current_page,
            "page_size": page_size,
            "total": total,
            "total_pages": total_pages
        }
        
    except Exception as e:
        logger.error(f"Error listing transactions: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/analytics", dependencies=[Depends(check_superadmin)])
async def get_analytics(days: int = 30):
    """Get revenue analytics (superadmin only)"""
    try:
        if days < 1 or days > 365:
            raise HTTPException(status_code=400, detail="days must be between 1 and 365")

        cache_entry = _analytics_cache.get(days)
        now_ts = datetime.utcnow().timestamp()
        if cache_entry and (now_ts - cache_entry["timestamp"]) < ANALYTICS_CACHE_TTL_SECONDS:
            return cache_entry["payload"]

        end_date = datetime.utcnow()
        start_date = end_date - timedelta(days=days)
        previous_start = start_date - timedelta(days=days)
        previous_end = start_date

        mrr_data, revenue_summary, previous_revenue_summary, top_organizations, subscription_health = await asyncio.gather(
            transaction_service.get_monthly_recurring_revenue(),
            transaction_service.get_revenue_summary(start_date=start_date, end_date=end_date),
            transaction_service.get_revenue_summary(start_date=previous_start, end_date=previous_end),
            transaction_service.get_top_organizations_by_revenue(start_date=start_date, end_date=end_date, top_n=5),
            transaction_service.get_subscription_health_metrics(),
        )

        current_total = revenue_summary["revenue"]["total"]
        previous_total = previous_revenue_summary["revenue"]["total"]
        if previous_total > 0:
            growth_percent = round(((current_total - previous_total) / previous_total) * 100, 2)
        else:
            growth_percent = 100.0 if current_total > 0 else 0.0
        
        payload = {
            "mrr": mrr_data,
            "revenue_summary": revenue_summary,
            "previous_period_revenue_summary": previous_revenue_summary,
            "growth": {
                "revenue_growth_percent": growth_percent
            },
            "top_organizations": top_organizations,
            "subscription_health": subscription_health,
        }

        _analytics_cache[days] = {
            "timestamp": now_ts,
            "payload": payload
        }

        return payload
        
    except Exception as e:
        logger.error(f"Error getting analytics: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/cleanup-pending-transactions", dependencies=[Depends(check_superadmin)])
async def cleanup_pending_transactions(hours_old: int = 24):
    """
    Mark old pending transactions as failed.
    Admin endpoint to clean up transactions that were never completed.
    """
    from firebase_admin import firestore
    from datetime import datetime, timedelta
    
    try:
        db = firestore.client()
        cutoff_time = datetime.utcnow() - timedelta(hours=hours_old)
        
        # Find all pending transactions older than cutoff_time
        transactions = db.collection('transactions').where(
            'status', '==', 'pending'
        ).stream()
        
        updated_count = 0
        for trans_doc in transactions:
            trans_data = trans_doc.to_dict()
            created_at = trans_data.get('createdAt')
            
            # Check if transaction is old enough
            if created_at:
                # Convert Firestore timestamp to datetime if needed
                if hasattr(created_at, 'to_datetime'):
                    created_dt = created_at.to_datetime()
                elif isinstance(created_at, datetime):
                    created_dt = created_at
                else:
                    continue
                
                if created_dt < cutoff_time:
                    # Check if it has a Stripe session ID
                    session_id = trans_data.get('stripeCheckoutSessionId')
                    if session_id:
                        try:
                            # Check Stripe session status
                            session = stripe.checkout.Session.retrieve(session_id)
                            if session.payment_status != 'paid':
                                # Mark as failed
                                trans_doc.reference.update({
                                    'status': 'failed',
                                    'description': f"{trans_data.get('description', '')} - Payment not completed within {hours_old} hours",
                                    'updatedAt': firestore.SERVER_TIMESTAMP
                                })
                                updated_count += 1
                                logger.info(f"Marked transaction {trans_doc.id} as failed (old pending)")
                        except stripe.error.StripeError as e:
                            # If session doesn't exist or error, mark as failed
                            trans_doc.reference.update({
                                'status': 'failed',
                                'description': f"{trans_data.get('description', '')} - Session expired or invalid",
                                'updatedAt': firestore.SERVER_TIMESTAMP
                            })
                            updated_count += 1
                            logger.info(f"Marked transaction {trans_doc.id} as failed (session error: {str(e)})")
        
        return {
            "status": "success",
            "message": f"Marked {updated_count} old pending transactions as failed",
            "updated_count": updated_count
        }
        
    except Exception as e:
        logger.error(f"Error cleaning up pending transactions: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))


# ==================== User Endpoints ====================

@router.post("/activate-basic")
async def activate_basic_plan(current_user = Depends(get_current_user)):
    """
    Activate Basic plan for a new user.
    Creates organization and subscription if needed, sets user role.
    """
    from firebase_admin import firestore
    from datetime import datetime, timedelta
    import uuid
    
    try:
        user_id = current_user.userId
        user_email = current_user.email or ''
        
        if not user_id:
            raise HTTPException(status_code=400, detail="User ID not found")
        
        db = firestore.client()
        
        # Get user document
        user_ref = db.collection('users').document(user_id)
        user_doc = user_ref.get()
        
        if not user_doc.exists:
            raise HTTPException(status_code=404, detail="User not found")
        
        user_data = user_doc.to_dict()
        org_id = user_data.get('organizationId')
        user_name = f"{user_data.get('firstName', '')} {user_data.get('lastName', '')}".strip()
        user_org_name = user_data.get('organizationName', '')  # Get user's provided org name

        if user_data.get('status') in ('inactive', 'suspended'):
            raise HTTPException(status_code=403, detail="This account is not active.")

        if user_has_pending_org_join(user_data):
            raise HTTPException(
                status_code=409,
                detail="Organization join request is pending admin approval.",
            )
        
        # If user doesn't have an organization, create one
        created_org = False
        if not org_id:
            _ensure_org_email_for_existing_org_name(db, user_email, user_org_name)
            # First try to match an existing organization (avoid duplicates)
            org_candidates = _list_org_candidates(db)
            member_domain_map = OrgMatchingService.fetch_member_domain_org_map(db)
            match = OrgMatchingService.match_existing_org(
                user_email=user_email,
                user_org_name=user_org_name,
                organizations=org_candidates,
                member_domain_org_map=member_domain_map,
            )
            if match:
                matched_org_doc = db.collection("organizations").document(match.organization_id).get()
                matched_org_data = matched_org_doc.to_dict() if matched_org_doc.exists else {}
                if match.is_generic_email_domain:
                    raise HTTPException(
                        status_code=400,
                        detail=f"Organization '{match.organization_name}' already exists. Please sign in with your organization email (not {user_email.split('@')[-1]}) to request access.",
                    )
                # An unverified email can't prove membership: no join request
                # until it's verified (/auth/sync-email-verification applies it).
                if not getattr(current_user, "email_verified", False):
                    raise HTTPException(status_code=403, detail=_VERIFY_BEFORE_ORG_JOIN)

                user_ref.update({
                    **pending_org_user_fields(match.organization_id, match.organization_name),
                    "updatedAt": firestore.SERVER_TIMESTAMP,
                })
                await notify_pending_org_join_request(
                    db=db,
                    org_id=match.organization_id,
                    org_data=matched_org_data,
                    user_email=user_email,
                    user_name=user_name,
                )
                raise HTTPException(
                    status_code=409,
                    detail="Organization match found; pending org admin approval.",
                )

            org_id = str(uuid.uuid4())
            # Use user's provided organization name, or fallback to generated name
            if user_org_name:
                org_name = user_org_name
                logger.info(f"Using user's provided organization name: {org_name}")
            else:
                org_name = f"{user_name or user_email.split('@')[0]}'s Organization"
                logger.info(f"Using generated organization name: {org_name}")
            
            # Create organization
            org_data = {
                'name': org_name,
                'normalizedName': normalize_org_name(org_name),
                'status': 'active',
                'contactEmail': user_email,
                'contactPhone': user_data.get('phoneNumber', ''),
                'adminUserId': user_id,
                'memberCount': 1,
                'createdAt': firestore.SERVER_TIMESTAMP,
                'updatedAt': firestore.SERVER_TIMESTAMP
            }
            db.collection('organizations').document(org_id).set(org_data)
            
            # Update user with organization ID
            user_ref.update({
                'organizationId': org_id,
                'updatedAt': firestore.SERVER_TIMESTAMP
            })
            
            created_org = True
            logger.info(f"Created organization {org_id} for user {user_id}")
        
        # Get organization
        org_ref = db.collection('organizations').document(org_id)
        org_doc = org_ref.get()
        org_data = org_doc.to_dict() if org_doc.exists else {}
        
        # Only someone setting up their own organization may activate it here; an
        # existing member must not change their role or status through this route.
        subscription_id = org_data.get('subscriptionId')
        if not created_org:
            if subscription_id:
                raise HTTPException(status_code=409, detail="Your organization already has a plan.")
            owners = {org_data.get('adminUserId'), *(org_data.get('orgAdmins') or [])}
            if user_id not in owners:
                raise HTTPException(
                    status_code=409,
                    detail="Only your organization's admin can choose its plan.",
                )

        # Create subscription if not exists
        if not subscription_id:
            subscription_id = str(uuid.uuid4())
            now = datetime.utcnow()
            end_date = now + timedelta(days=365)  # 1 year validity
            
            sub_data = {
                'organizationId': org_id,
                'planType': 'basic',
                'billingStatus': 'active',
                'price': 0,
                'period': 'year',
                'memberLimit': 1,
                'totalReportLimit': 0,  # No free reports for Basic
                'usedReportLimit': 0,
                'currentPeriodStart': now,
                'currentPeriodEnd': end_date,
                'isAutoRenew': True,
                'isTrial': False,
                'createdAt': firestore.SERVER_TIMESTAMP,
                'updatedAt': firestore.SERVER_TIMESTAMP
            }
            db.collection('subscriptions').document(subscription_id).set(sub_data)
            
            # Update organization with subscription ID
            org_ref.update({
                'subscriptionId': subscription_id,
                'updatedAt': firestore.SERVER_TIMESTAMP
            })
            
            logger.info(f"Created Basic subscription {subscription_id} for org {org_id}")
        
        # The creator joins as a member and asks for org admin, which only a
        # superadmin grants (by setting the role). Superadmins and existing org
        # admins keep their role.
        user_updates = {'status': 'active', 'updatedAt': firestore.SERVER_TIMESTAMP}
        org_admin_requested = parse_role(user_data.get('role'), user_id) not in (
            UserRole.SUPERADMIN,
            UserRole.ORG_ADMIN,
        )
        if org_admin_requested:
            user_updates['role'] = 'member'
            user_updates['orgAdminRequest'] = {
                'status': 'pending',
                'organizationId': org_id,
                'requestedAt': firestore.SERVER_TIMESTAMP,
            }
        user_ref.update(user_updates)
        
        logger.info(f"Activated Basic plan for user {user_id}")
        
        return {
            "message": "Basic plan activated successfully",
            "organizationId": org_id,
            "subscriptionId": subscription_id,
            "planType": "basic",
            "orgAdminRequest": "pending" if org_admin_requested else None,
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error activating Basic plan: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/my-wallet")
async def get_my_wallet(current_user = Depends(get_current_user)):
    """Get current user's organization wallet"""
    from firebase_admin import firestore
    try:
        db = firestore.client()
        user_doc = db.collection('users').document(current_user.userId).get()
        user_data = user_doc.to_dict() if user_doc.exists else {}
        org_id = user_data.get('organizationId')
        
        if not org_id:
            raise HTTPException(status_code=400, detail="User not associated with an organization")
        
        wallet = await wallet_service.get_or_create_wallet(org_id)
        return wallet
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error getting user wallet: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/my-transactions")
async def get_my_transactions(
    current_user = Depends(get_current_user),
    limit: int = 50
):
    """Get current user's organization transactions"""
    from firebase_admin import firestore
    try:
        db = firestore.client()
        user_doc = db.collection('users').document(current_user.userId).get()
        user_data = user_doc.to_dict() if user_doc.exists else {}
        org_id = user_data.get('organizationId')
        
        if not org_id:
            raise HTTPException(status_code=400, detail="User not associated with an organization")
        
        transactions = await transaction_service.get_transactions(
            org_id=org_id,
            limit=limit
        )
        return transactions
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error getting user transactions: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/my-transactions-paginated")
async def get_my_transactions_paginated(
    current_user = Depends(get_current_user),
    page: int = 1,
    page_size: int = 10
):
    """Get current user's organization transactions with server-side pagination."""
    from firebase_admin import firestore
    try:
        page = max(1, int(page))
        page_size = max(1, min(int(page_size), 100))

        db = firestore.client()
        user_doc = db.collection('users').document(current_user.userId).get()
        user_data = user_doc.to_dict() if user_doc.exists else {}
        org_id = user_data.get('organizationId')

        if not org_id:
            raise HTTPException(status_code=400, detail="User not associated with an organization")

        # Fetch enough rows once, then slice server-side.
        # (Firestore where+order_by can require composite indexes here.)
        transactions = await transaction_service.get_transactions(
            org_id=org_id,
            limit=5000
        )

        total_records = len(transactions)
        total_pages = (total_records + page_size - 1) // page_size if total_records > 0 else 0
        start = (page - 1) * page_size
        end = start + page_size
        paged_items = transactions[start:end]

        return {
            "items": paged_items,
            "pagination": {
                "page": page,
                "page_size": page_size,
                "total_records": total_records,
                "total_pages": total_pages,
            }
        }

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error getting paginated user transactions: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/check-report-access")
async def check_report_access(
    current_user = Depends(get_current_user),
    subscription_info: dict = Depends(check_subscription_or_basic)
):
    """
    Check if user's organization can generate a report.
    Returns info about whether payment is required.
    """
    from firebase_admin import firestore
    try:
        db = firestore.client()
        user_doc = db.collection('users').document(current_user.userId).get()
        user_data = user_doc.to_dict() if user_doc.exists else {}
        org_id = user_data.get('organizationId')
        
        if not org_id:
            raise HTTPException(status_code=400, detail="User not associated with an organization")
        
        # Get subscription
        org = await organization_service.get_organization(org_id)
        plan_type = PlanType.BASIC
        
        if org and org.subscriptionId:
            sub = await subscription_service.get_subscription(org.subscriptionId)
            if sub:
                plan_type = sub.planType
        
        can_generate, message, info = await wallet_service.can_generate_report(
            org_id=org_id,
            plan_type=plan_type
        )
        
        return {
            "can_generate": can_generate,
            "message": message,
            **info
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error checking report access: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/cancel-session/{session_id}")
async def cancel_checkout_session(session_id: str, current_user=Depends(get_current_user)):
    """
    Mark a checkout session as cancelled when user cancels payment.
    Updates transaction status to 'cancelled'.
    """
    from firebase_admin import firestore
    
    try:
        db = firestore.client()
        
        # Find transaction by session ID
        transactions = db.collection('transactions').where(
            'stripeCheckoutSessionId', '==', session_id
        ).limit(1).stream()
        
        for trans_doc in transactions:
            trans_data = trans_doc.to_dict()
            _require_org_access(db, current_user.userId, trans_data.get('organizationId'))
            current_status = trans_data.get('status', 'pending')
            
            # Only update if still pending
            if current_status == 'pending':
                trans_doc.reference.update({
                    'status': 'cancelled',
                    'updatedAt': firestore.SERVER_TIMESTAMP
                })
                logger.info(f"Marked transaction {trans_doc.id} as cancelled for session {session_id}")
                return {
                    "status": "success",
                    "message": "Transaction marked as cancelled",
                    "transaction_id": trans_doc.id
                }
            else:
                logger.info(f"Transaction {trans_doc.id} already has status {current_status}, not updating")
                return {
                    "status": "info",
                    "message": f"Transaction already has status: {current_status}",
                    "transaction_id": trans_doc.id
                }
        
        logger.warning(f"No transaction found with session_id {session_id}")
        return {
            "status": "error",
            "message": "Transaction not found"
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error cancelling session {session_id}: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/verify-session/{session_id}")
async def verify_checkout_session(session_id: str, current_user=Depends(get_current_user)):
    """
    Verify a Stripe checkout session and manually process if webhook hasn't fired yet.
    Useful for testing or when webhooks aren't configured.
    """
    from firebase_admin import firestore
    from datetime import datetime, timedelta
    import uuid
    
    try:
        # Retrieve the session from Stripe
        session = stripe.checkout.Session.retrieve(session_id)
        
        db = firestore.client()
        
        # The org this session pays for: our own metadata on the Stripe session,
        # else the pending transaction we stored for it. Caller must belong to it.
        session_org_id = (session.metadata.to_dict() if session.metadata else {}).get('organization_id')
        if not session_org_id:
            for trans_doc in db.collection('transactions').where(
                'stripeCheckoutSessionId', '==', session_id
            ).limit(1).stream():
                session_org_id = trans_doc.to_dict().get('organizationId')
        _require_org_access(db, current_user.userId, session_org_id)

        # Check if session is expired (Stripe sessions expire after 24 hours)
        expires_at = session.expires_at
        if expires_at and datetime.utcnow().timestamp() > expires_at:
            # Mark transaction as failed if expired
            transactions = db.collection('transactions').where(
                'stripeCheckoutSessionId', '==', session_id
            ).where('status', '==', 'pending').limit(1).stream()
            
            for trans_doc in transactions:
                trans_doc.reference.update({
                    'status': 'failed',
                    'description': f"{trans_doc.to_dict().get('description', '')} - Session expired",
                    'updatedAt': firestore.SERVER_TIMESTAMP
                })
                logger.info(f"Marked transaction {trans_doc.id} as failed - session expired")
            
            return {
                "status": "expired",
                "payment_status": session.payment_status,
                "message": "Checkout session has expired"
            }
        
        # Check payment status
        if session.payment_status == 'unpaid' and session.status == 'expired':
            # Mark transaction as failed
            transactions = db.collection('transactions').where(
                'stripeCheckoutSessionId', '==', session_id
            ).where('status', '==', 'pending').limit(1).stream()
            
            for trans_doc in transactions:
                trans_doc.reference.update({
                    'status': 'failed',
                    'description': f"{trans_doc.to_dict().get('description', '')} - Payment not completed",
                    'updatedAt': firestore.SERVER_TIMESTAMP
                })
                logger.info(f"Marked transaction {trans_doc.id} as failed - payment not completed")
            
            return {
                "status": "failed",
                "payment_status": session.payment_status,
                "message": "Payment was not completed"
            }
        
        if session.payment_status != 'paid':
            # Check if it's been a while since creation (more than 1 hour) and still unpaid
            created_at = session.created
            if created_at:
                hours_since_creation = (datetime.utcnow().timestamp() - created_at) / 3600
                if hours_since_creation > 1:
                    # Likely abandoned, mark as failed
                    transactions = db.collection('transactions').where(
                        'stripeCheckoutSessionId', '==', session_id
                    ).where('status', '==', 'pending').limit(1).stream()
                    
                    for trans_doc in transactions:
                        trans_doc.reference.update({
                            'status': 'failed',
                            'description': f"{trans_doc.to_dict().get('description', '')} - Payment abandoned",
                            'updatedAt': firestore.SERVER_TIMESTAMP
                        })
                        logger.info(f"Marked transaction {trans_doc.id} as failed - payment abandoned")
                    
                    return {
                        "status": "failed",
                        "payment_status": session.payment_status,
                        "message": "Payment was not completed within reasonable time"
                    }
            
            return {
                "status": "pending",
                "payment_status": session.payment_status,
                "message": "Payment not yet completed"
            }
        
        # Get metadata
        metadata = session.metadata or {}
        metadata = metadata.to_dict()
        org_id = metadata.get('organization_id',None)
        payment_type = metadata.get('payment_type',None)
        plan_type = metadata.get('plan_type',None)
        
        logger.info(f"Verifying session {session_id}: org_id={org_id}, payment_type={payment_type}, plan_type={plan_type}")
        
        if not org_id:
            logger.error(f"No organization_id in session metadata: {metadata}")
            return {
                "status": "error",
                "message": "No organization ID in session metadata"
            }
        
        db = firestore.client()
        
        # Check if already processed (look for completed transaction)
        transactions = db.collection('transactions').where(
            'stripeCheckoutSessionId', '==', session_id
        ).where('status', '==', 'completed').limit(1).stream()
        
        already_processed = any(True for _ in transactions)
        
        if already_processed:
            logger.info(f"Session {session_id} already processed")
            return {
                "status": "success",
                "message": "Payment already processed",
                "organization_id": org_id
            }
        
        # Manually process the payment (same logic as webhook).
        # Layer packs first: they are subscription-mode sessions, which the Premium
        # test below would otherwise claim and upgrade the org with.
        if payment_type == 'layer_pack':
            await _activate_layer_pack(
                {'id': session_id, 'subscription': session.subscription},
                metadata,
                org_id,
            )
            # Settle the pending transaction here too: the webhook normally does it,
            # but this path also runs when the webhook is slow or never arrives.
            for trans_doc in db.collection('transactions').where(
                'stripeCheckoutSessionId', '==', session_id
            ).limit(1).stream():
                trans_doc.reference.update({
                    'status': 'completed',
                    'updatedAt': firestore.SERVER_TIMESTAMP,
                })
            return {
                "status": "success",
                "message": f"{lp.PACK_NAMES.get(metadata.get('pack_id'), 'Layer')} pack activated",
                "organization_id": org_id,
                "payment_type": payment_type,
            }

        # Check for Premium subscription - use both payment_type and plan_type checks
        is_premium_subscription = (
            payment_type == 'premium_subscription' or
            plan_type == PlanType.PREMIUM or 
            plan_type == 'premium' or
            (session.mode == 'subscription' and session.subscription is not None)
        )
        
        logger.info(f"Processing payment: is_premium_subscription={is_premium_subscription}, mode={session.mode}")
        
        if is_premium_subscription:
            # Process Premium subscription
            stripe_subscription_id = session.subscription
            credits_to_add = int(metadata.get('credits_to_add', 360))  # Default fallback
            is_new_user = metadata.get('is_new_user') == 'true'
            user_id = metadata.get('user_id')
            
            # Get Premium plan configuration for pricing and credits
            premium_plan = await plan_config_service.get_plan_config('premium')
            if premium_plan:
                credits_to_add = premium_plan.creditsIncluded
                plan_price = premium_plan.price
                plan_report_limit = premium_plan.reportLimit
                plan_member_limit = premium_plan.memberLimit
            else:
                # Fallback to defaults
                plan_price = 999900
                plan_report_limit = 360
                plan_member_limit = 1
                logger.warning("Premium plan config not found, using defaults")
            
            logger.info(f"Processing Premium subscription: org_id={org_id}, user_id={user_id}, is_new_user={is_new_user}, credits={credits_to_add}")
            
            # Get organization directly from Firestore
            org_doc = db.collection('organizations').document(org_id).get()
            if not org_doc.exists:
                logger.error(f"Organization {org_id} not found in Firestore")
                raise HTTPException(status_code=404, detail=f"Organization {org_id} not found")
            
            org_data = org_doc.to_dict()
            existing_subscription_id = org_data.get('subscriptionId')
            org_status = org_data.get('status', 'pending')
            
            logger.info(f"Organization {org_id}: status={org_status}, existing_subscription_id={existing_subscription_id}")
            
            # Handle subscription
            if existing_subscription_id:
                # Update existing subscription
                logger.info(f"Updating existing subscription {existing_subscription_id}")
                await subscription_service.update_subscription(
                    existing_subscription_id,
                    SubscriptionUpdate(
                        planType=PlanType.PREMIUM,
                        stripeSubscriptionId=stripe_subscription_id,
                        billingStatus='active',
                        price=plan_price,
                        totalReportLimit=plan_report_limit
                    )
                )
            else:
                # Create new subscription
                subscription_id = str(uuid.uuid4())
                now = datetime.utcnow()
                end_date = now + timedelta(days=365)
                
                logger.info(f"Creating new subscription {subscription_id} for org {org_id}")
                
                sub_data = {
                    'organizationId': org_id,
                    'planType': 'premium',
                    'billingStatus': 'active',
                    'stripeSubscriptionId': stripe_subscription_id,
                    'price': plan_price,
                    'period': 'year',
                    'memberLimit': plan_member_limit,
                    'totalReportLimit': plan_report_limit,
                    'usedReportLimit': 0,
                    'currentPeriodStart': now,
                    'currentPeriodEnd': end_date,
                    'isAutoRenew': True,
                    'isTrial': False,
                    'createdAt': firestore.SERVER_TIMESTAMP,
                    'updatedAt': firestore.SERVER_TIMESTAMP
                }
                db.collection('subscriptions').document(subscription_id).set(sub_data)
                
                # Update organization with subscription ID and activate
                db.collection('organizations').document(org_id).update({
                    'subscriptionId': subscription_id,
                    'status': 'active',
                    'updatedAt': firestore.SERVER_TIMESTAMP
                })
                logger.info(f"Created subscription {subscription_id} and activated organization {org_id}")
            
            # Activate organization if still pending or inactive
            org_is_active = org_data.get('isActive', True)
            if org_status == 'pending' or not org_is_active:
                logger.info(f"Activating pending/inactive organization {org_id}")
                db.collection('organizations').document(org_id).update({
                    'status': 'active',
                    'isActive': True,
                    'updatedAt': firestore.SERVER_TIMESTAMP
                })
            
            # Get user_id from metadata or organization's adminUserId
            if not user_id:
                user_id = org_data.get('adminUserId')
                logger.info(f"User ID not in metadata, using adminUserId from org: {user_id}")
            
            # Activate user if new or if role is still 'default'
            if user_id:
                user_doc = db.collection('users').document(user_id).get()
                if user_doc.exists:
                    user_data = user_doc.to_dict()
                    current_role = user_data.get('role', 'default')
                    logger.info(f"User {user_id} current role: {current_role}")
                    
                    # Update role if it's 'default' or if it's a new user
                    if is_new_user or current_role == 'default':
                        db.collection('users').document(user_id).update({
                            'role': 'orgAdmin',
                            'status': 'active',
                            'updatedAt': firestore.SERVER_TIMESTAMP
                        })
                        logger.info(f"Updated user {user_id} role from {current_role} to orgAdmin after Premium payment")
                    else:
                        logger.info(f"User {user_id} already has role {current_role}, skipping update")
                else:
                    logger.warning(f"User document {user_id} not found in Firestore")
            else:
                logger.warning(f"No user_id found in metadata or organization adminUserId")
            
            # Add credits to wallet automatically when payment is successful
            try:
                wallet = await wallet_service.add_credits(
                    org_id=org_id,
                    credits=credits_to_add,
                    reason=f"Pro Plan Subscription - {credits_to_add} credits",
                    stripe_payment_id=session.payment_intent,
                    grant_key=f"checkout_{session_id}",
                )
                logger.info(f"Successfully added {credits_to_add} credits to org {org_id}. New balance: {wallet.credits}")
            except Exception as e:
                logger.error(f"Failed to add credits to org {org_id}: {str(e)}")
                # Don't raise - subscription is still valid, but log the error
                # Credits can be added manually if needed, but this should not fail
            
            # Update transaction status
            transactions = db.collection('transactions').where(
                'stripeCheckoutSessionId', '==', session_id
            ).limit(1).stream()
            
            transaction_updated = False
            for trans_doc in transactions:
                trans_doc.reference.update({
                    'status': 'completed',
                    'stripePaymentIntentId': session.payment_intent,
                    'updatedAt': firestore.SERVER_TIMESTAMP
                })
                transaction_updated = True
                logger.info(f"Updated transaction {trans_doc.id} to completed")
            
            if not transaction_updated:
                logger.warning(f"No transaction found with session_id {session_id}")
            
            logger.info(f"Successfully processed Premium subscription for org {org_id}, user {user_id}")
            
            return {
                "status": "success",
                "message": "Payment processed successfully",
                "organization_id": org_id,
                "user_id": user_id,
                "payment_type": payment_type,
                "subscription_created": not existing_subscription_id,
                "user_role_updated": True
            }
        elif payment_type == 'report_purchase':
            # Handle Basic plan report payment
            logger.info(f"Processing report purchase payment for org {org_id}")
            
            # Update transaction status
            transactions = db.collection('transactions').where(
                'stripeCheckoutSessionId', '==', session_id
            ).limit(1).stream()
            
            transaction_updated = False
            report_id = None
            for trans_doc in transactions:
                trans_data = trans_doc.to_dict()
                report_id = trans_data.get('reportId')
                update_data = {
                    'status': 'completed',
                    'stripePaymentIntentId': session.payment_intent,
                    'updatedAt': firestore.SERVER_TIMESTAMP
                }
                # Store invoice ID and URL if invoice was created
                if hasattr(session, 'invoice') and session.invoice:
                    invoice_id = session.invoice
                    update_data['stripeInvoiceId'] = invoice_id
                    # Fetch invoice URL from Stripe
                    try:
                        invoice = stripe.Invoice.retrieve(invoice_id)
                        if invoice.hosted_invoice_url:
                            update_data['stripeInvoiceUrl'] = invoice.hosted_invoice_url
                            logger.info(f"Stored invoice URL for transaction {trans_doc.id}")
                    except Exception as e:
                        logger.warning(f"Could not fetch invoice URL for {invoice_id}: {str(e)}")
                    logger.info(f"Invoice {invoice_id} created for transaction {trans_doc.id}")
                # Set projectNo if missing (use reportId)
                if report_id and not trans_data.get('projectNo'):
                    update_data['projectNo'] = report_id
                trans_doc.reference.update(update_data)
                transaction_updated = True
                logger.info(f"Updated report purchase transaction {trans_doc.id} to completed for report {report_id}")
            
            if not transaction_updated:
                logger.warning(f"No transaction found with session_id {session_id} for report purchase, trying fallback")
                # Fallback: Try to find transaction by org_id and report_id
                report_id_from_metadata = metadata.get('report_id')
                if report_id_from_metadata and org_id:
                    logger.info(f"Trying fallback lookup: org_id={org_id}, report_id={report_id_from_metadata}")
                    fallback_transactions = db.collection('transactions').where(
                        'organizationId', '==', org_id
                    ).where(
                        'type', '==', 'report_purchase'
                    ).where(
                        'reportId', '==', report_id_from_metadata
                    ).where(
                        'status', '==', 'pending'
                    ).limit(1).stream()
                    
                    for trans_doc in fallback_transactions:
                        trans_data = trans_doc.to_dict()
                        report_id = trans_data.get('reportId')
                        update_data = {
                            'status': 'completed',
                            'stripePaymentIntentId': session.payment_intent,
                            'stripeCheckoutSessionId': session_id,  # Store session_id now
                            'updatedAt': firestore.SERVER_TIMESTAMP
                        }
                        # Store invoice ID and URL if invoice was created
                        if hasattr(session, 'invoice') and session.invoice:
                            invoice_id = session.invoice
                            update_data['stripeInvoiceId'] = invoice_id
                            # Fetch invoice URL from Stripe
                            try:
                                invoice = stripe.Invoice.retrieve(invoice_id)
                                if invoice.hosted_invoice_url:
                                    update_data['stripeInvoiceUrl'] = invoice.hosted_invoice_url
                                    logger.info(f"Stored invoice URL for transaction {trans_doc.id} (fallback)")
                            except Exception as e:
                                logger.warning(f"Could not fetch invoice URL for {invoice_id}: {str(e)}")
                            logger.info(f"Invoice {invoice_id} created for transaction {trans_doc.id} (fallback)")
                        # Set projectNo if missing (use reportId)
                        if report_id and not trans_data.get('projectNo'):
                            update_data['projectNo'] = report_id
                        trans_doc.reference.update(update_data)
                        transaction_updated = True
                        report_id = report_id
                        logger.info(f"Updated transaction {trans_doc.id} via fallback lookup for session {session_id}")
                        break
            
            return {
                "status": "success",
                "message": "Report payment processed successfully",
                "organization_id": org_id,
                "payment_type": payment_type,
                "report_id": report_id,
                "transaction_updated": transaction_updated
            }
        elif payment_type == 'credit_topup':
            # Handle credit top-up
            credit_count = int(metadata.get('credit_count', 0))
            logger.info(f"Processing credit top-up for org {org_id}, credits={credit_count}")
            
            if credit_count > 0:
                await wallet_service.add_credits(
                    org_id=org_id,
                    credits=credit_count,
                    reason=f"Credit Top-up: {credit_count} credits",
                    stripe_payment_id=session.payment_intent,
                    grant_key=f"checkout_{session_id}",
                )
                logger.info(f"Added {credit_count} top-up credits to org {org_id}")
            
            # Update transaction status
            transactions = db.collection('transactions').where(
                'stripeCheckoutSessionId', '==', session_id
            ).limit(1).stream()
            
            transaction_updated = False
            for trans_doc in transactions:
                trans_doc.reference.update({
                    'status': 'completed',
                    'stripePaymentIntentId': session.payment_intent,
                    'updatedAt': firestore.SERVER_TIMESTAMP
                })
                transaction_updated = True
                logger.info(f"Updated credit top-up transaction {trans_doc.id} to completed")
            
            return {
                "status": "success",
                "message": "Credit top-up processed successfully",
                "organization_id": org_id,
                "payment_type": payment_type,
                "credits_added": credit_count,
                "transaction_updated": transaction_updated
            }
        else:
            logger.warning(f"Payment type {payment_type} or plan type {plan_type} not recognized")
            return {
                "status": "error",
                "message": f"Unsupported payment type: {payment_type}",
                "organization_id": org_id
            }
        
    except HTTPException:
        raise
    except stripe.error.StripeError as e:
        logger.error(f"Stripe error verifying session: {str(e)}")
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logger.error(f"Error verifying session: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))

