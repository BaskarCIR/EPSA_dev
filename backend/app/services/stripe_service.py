import stripe
from typing import Optional, Dict, Any, List
from datetime import datetime
from firebase_admin import firestore
import logging
import os

from app.core.config import settings
from app.models.subscription import PlanType
from app.models.plan_config import PlanConfig
from app.services.plan_config_service import plan_config_service

logger = logging.getLogger(__name__)


def subscription_period(subscription) -> tuple:
    """
    (current_period_start, current_period_end) of a Stripe subscription as Unix seconds,
    either None when absent. Older API versions put them on the subscription; from
    2025-03-31.basil on they live on each subscription item. Accepts a StripeObject
    or the plain dict a webhook event carries (only `in` and `[]`, which both support).
    """
    def field(obj, key):
        return obj[key] if obj is not None and key in obj else None

    start = field(subscription, "current_period_start")
    end = field(subscription, "current_period_end")
    items = field(field(subscription, "items"), "data") or []
    if items:
        start = start or field(items[0], "current_period_start")
        end = end or field(items[0], "current_period_end")
    return start, end

# Stripe API key will be set dynamically based on environment
# stripe.api_key will be set in __init__ or when getting config


class StripeService:
    """Service for handling Stripe payment operations"""
    
    def __init__(self):
        self.db = firestore.client()
        self._stripe_initialized = False
        # Initialize Stripe API key based on environment
        self._initialize_stripe()
    
    def _initialize_stripe(self):
        """Initialize Stripe API key based on environment from settings"""
        env = settings.STRIPE_ENVIRONMENT.lower()
        
        if env == 'live':
            stripe.api_key = settings.STRIPE_SECRET_KEY_LIVE or settings.STRIPE_SECRET_KEY
        else:
            stripe.api_key = settings.STRIPE_SECRET_KEY
        
        if not stripe.api_key:
            logger.warning("Stripe API key not configured. Set STRIPE_SECRET_KEY or STRIPE_SECRET_KEY_LIVE in environment variables.")
        else:
            self._stripe_initialized = True
            logger.info(f"Stripe initialized for {env} environment")
    
    def _get_stripe_price_id(self, plan_config, price_type: str = 'subscription'):
        """
        Get the correct Stripe Price ID based on environment from settings.
        price_type: 'subscription' (for Pro/Premium plan), 'report' (for report payment), 'credit' (for top-up)
        plan_config: PlanConfig object to determine which plan (pro or premium)
        All Price IDs come from environment variables, not from plan configs.
        """
        env = settings.STRIPE_ENVIRONMENT.lower()
        
        if price_type == 'subscription':
            # Determine which plan based on plan_config
            plan_type = plan_config.planType.lower() if plan_config else 'premium'
            
            if plan_type == 'pro':
                # For Pro plan subscription
                if env == 'live':
                    return settings.STRIPE_PRO_PRICE_ID_LIVE or settings.STRIPE_PRO_PRICE_ID
                else:
                    return settings.STRIPE_PRO_PRICE_ID_SANDBOX or settings.STRIPE_PRO_PRICE_ID
            else:
                # For Premium plan subscription - use env vars only
                if env == 'live':
                    return settings.STRIPE_PREMIUM_PRICE_ID_LIVE or settings.STRIPE_PREMIUM_PRICE_ID
                else:
                    return settings.STRIPE_PREMIUM_PRICE_ID_SANDBOX or settings.STRIPE_PREMIUM_PRICE_ID
        elif price_type == 'report':
            # For report payment - use env vars only
            if env == 'live':
                return settings.STRIPE_REPORT_PRICE_ID_LIVE or settings.STRIPE_REPORT_PRICE_ID
            else:
                return settings.STRIPE_REPORT_PRICE_ID_SANDBOX or settings.STRIPE_REPORT_PRICE_ID
        elif price_type == 'credit':
            # For credit top-up - use env vars only
            if env == 'live':
                return settings.STRIPE_CREDIT_PRICE_ID_LIVE or settings.STRIPE_CREDIT_PRICE_ID
            else:
                return settings.STRIPE_CREDIT_PRICE_ID_SANDBOX or settings.STRIPE_CREDIT_PRICE_ID
        
        return None
    
    def _get_layer_pack_price_id(self, pack_id: str, billing_option: str) -> Optional[str]:
        """Stripe Price ID for a Basic-plan layer pack, by environment.

        Nine pack/option pairs, so the Settings attribute is looked up by name
        rather than spelled out as an eighteen-branch tree.
        """
        from app.core import layer_packs as lp

        attr = lp.price_env_var(pack_id, billing_option, settings.STRIPE_ENVIRONMENT)
        if not attr:
            return None
        return getattr(settings, attr, "") or None

    def _get_webhook_secret(self):
        """Get Stripe webhook secret based on environment"""
        env = settings.STRIPE_ENVIRONMENT.lower()
        if env == 'live':
            return settings.STRIPE_WEBHOOK_SECRET_LIVE or settings.STRIPE_WEBHOOK_SECRET
        else:
            return settings.STRIPE_WEBHOOK_SECRET

    def _append_checkout_session_id(self, success_url: str) -> str:
        """Append Stripe checkout session placeholder while preserving existing query params."""
        if "session_id=" in success_url:
            return success_url
        separator = "&" if "?" in success_url else "?"
        return f"{success_url}{separator}session_id={{CHECKOUT_SESSION_ID}}"

    def _launch_checkout_discounts(self, *, user_id: Optional[str] = None, email: Optional[str] = None, organization_id: Optional[str] = None):
        coupon = (getattr(settings, "STRIPE_LAUNCH_COUPON_ID", None) or "").strip()
        if not coupon or not user_id:
            return None
        from app.services.entitlement_service import entitlement_service

        if not entitlement_service.user_has_launch_offer(
            user_id=user_id, email=email, organization_id=organization_id
        ):
            return None
        return [{"coupon": coupon}]
    
    # ==================== Customer Management ====================
    
    async def get_or_create_customer(
        self, 
        org_id: str, 
        email: str, 
        name: str
    ) -> str:
        """
        Get existing Stripe customer or create a new one for the organization.
        Returns the Stripe customer ID.
        """
        try:
            # Check if organization already has a Stripe customer ID
            org_ref = self.db.collection('organizations').document(org_id)
            org_doc = org_ref.get()
            
            if org_doc.exists:
                org_data = org_doc.to_dict()
                existing_customer_id = org_data.get('stripeCustomerId')
                
                if existing_customer_id:
                    # Verify customer still exists in Stripe
                    try:
                        customer = stripe.Customer.retrieve(existing_customer_id)
                        if not hasattr(customer, "deleted") or not customer.deleted:
                            return existing_customer_id
                    except stripe.error.InvalidRequestError:
                        # Customer doesn't exist, will create new one
                        pass
            
            # Create new Stripe customer
            customer = stripe.Customer.create(
                email=email,
                name=name,
                metadata={
                    'organization_id': org_id,
                    'source': 'epsa_platform'
                }
            )
            
            # Update organization with Stripe customer ID
            org_ref.update({
                'stripeCustomerId': customer.id,
                'updatedAt': firestore.SERVER_TIMESTAMP
            })
            
            # Also update subscription if exists
            sub_query = self.db.collection('subscriptions').where(
                'organizationId', '==', org_id
            ).limit(1).stream()
            
            for sub_doc in sub_query:
                sub_doc.reference.update({
                    'stripeCustomerId': customer.id,
                    'updatedAt': firestore.SERVER_TIMESTAMP
                })
            
            logger.info(f"Created Stripe customer {customer.id} for org {org_id}")
            return customer.id
            
        except Exception as e:
            logger.error(f"Error creating Stripe customer: {str(e)}")
            raise
    
    # ==================== Pro Plan Subscription ====================
    
    async def create_pro_checkout_session(
        self,
        org_id: str,
        customer_id: str,
        success_url: str,
        cancel_url: str,
        metadata: Optional[Dict[str, Any]] = None
    ) -> Dict[str, Any]:
        """
        Create a Stripe Checkout Session for Pro plan subscription.
        Uses plan configuration from Firestore for pricing and credits.
        """
        try:
            # Get Pro plan configuration from database
            pro_plan = await plan_config_service.get_plan_config('pro')
            if not pro_plan:
                raise ValueError("Pro plan configuration not found in database")
            
            # Get Stripe Price ID based on environment
            stripe_price_id = self._get_stripe_price_id(pro_plan, 'subscription')
            if not stripe_price_id:
                raise ValueError("Stripe Price ID not configured for Pro plan")
            
            # Base metadata
            session_metadata = {
                'organization_id': org_id,
                'plan_type': PlanType.PRO,
                'credits_to_add': str(pro_plan.creditsIncluded),  # From plan config
                'payment_type': 'pro_subscription'
            }
            # Merge with additional metadata
            if metadata:
                session_metadata.update(metadata)
            
            session_kwargs = {
                'customer': customer_id,
                'line_items': [{
                    'price': stripe_price_id,
                    'quantity': 1,
                }],
                'mode': 'subscription',
                'success_url': self._append_checkout_session_id(success_url),
                'cancel_url': cancel_url,
                'metadata': session_metadata,
                'subscription_data': {
                    'metadata': {
                        'organization_id': org_id,
                        'plan_type': PlanType.PRO
                    }
                }
            }
            discounts = self._launch_checkout_discounts(
                user_id=(session_metadata or {}).get("user_id"),
                organization_id=org_id,
            )
            if discounts:
                session_kwargs['discounts'] = discounts
            session = stripe.checkout.Session.create(**session_kwargs)
            
            logger.info(f"Created Pro checkout session {session.id} for org {org_id} (price: ${pro_plan.price/100}, credits: {pro_plan.creditsIncluded})")
            return {
                'checkout_url': session.url,
                'session_id': session.id
            }
            
        except Exception as e:
            logger.error(f"Error creating Pro checkout session: {str(e)}")
            raise
    
    # ==================== Basic-plan Layer Packs ====================

    async def create_layer_pack_checkout_session(
        self,
        org_id: str,
        customer_id: str,
        pack_id: str,
        billing_option: str,
        success_url: str,
        cancel_url: str,
        metadata: Optional[Dict[str, Any]] = None
    ) -> Dict[str, Any]:
        """
        Create a Stripe Checkout Session for one Basic-plan layer pack.

        Each pack is its own subscription, so an organization can hold several at
        once and cancel them independently. The launch coupon is deliberately not
        applied here: it is a Pro/Premium offer.
        """
        from app.core import layer_packs as lp

        try:
            if pack_id not in lp.PAID_PACKS:
                raise ValueError(f"Unknown layer pack: {pack_id}")
            if billing_option not in lp.BILLING_OPTIONS:
                raise ValueError(f"Unknown billing option: {billing_option}")

            price_id = self._get_layer_pack_price_id(pack_id, billing_option)
            if not price_id:
                raise ValueError(
                    f"Stripe Price ID not configured for {pack_id}/{billing_option}. "
                    f"Set {lp.price_env_var(pack_id, billing_option, settings.STRIPE_ENVIRONMENT)}."
                )

            session_metadata = {
                'organization_id': org_id,
                'payment_type': 'layer_pack',
                'pack_id': pack_id,
                'billing_option': billing_option,
            }
            if metadata:
                session_metadata.update(metadata)

            session = stripe.checkout.Session.create(
                customer=customer_id,
                line_items=[{'price': price_id, 'quantity': 1}],
                mode='subscription',
                success_url=self._append_checkout_session_id(success_url),
                cancel_url=cancel_url,
                metadata=session_metadata,
                subscription_data={
                    'metadata': {
                        'organization_id': org_id,
                        'payment_type': 'layer_pack',
                        'pack_id': pack_id,
                        'billing_option': billing_option,
                    }
                },
            )

            logger.info(
                f"Created layer pack checkout session {session.id} for org {org_id} "
                f"({pack_id} / {billing_option})"
            )
            return {'checkout_url': session.url, 'session_id': session.id}

        except Exception as e:
            logger.error(f"Error creating layer pack checkout session: {str(e)}")
            raise

    # ==================== Premium Plan Subscription ====================
    
    async def create_premium_checkout_session(
        self,
        org_id: str,
        customer_id: str,
        success_url: str,
        cancel_url: str,
        metadata: Optional[Dict[str, Any]] = None
    ) -> Dict[str, Any]:
        """
        Create a Stripe Checkout Session for Premium plan subscription.
        Uses plan configuration from Firestore for pricing and credits.
        """
        try:
            # Get Premium plan configuration from database
            premium_plan = await plan_config_service.get_plan_config('premium')
            if not premium_plan:
                raise ValueError("Premium plan configuration not found in database")
            
            # Get Stripe Price ID based on environment
            stripe_price_id = self._get_stripe_price_id(premium_plan, 'subscription')
            if not stripe_price_id:
                raise ValueError("Stripe Price ID not configured for Premium plan")
            
            # Base metadata
            session_metadata = {
                'organization_id': org_id,
                'plan_type': PlanType.PREMIUM,
                'credits_to_add': str(premium_plan.creditsIncluded),  # From plan config
                'payment_type': 'premium_subscription'
            }
            # Merge with additional metadata
            if metadata:
                session_metadata.update(metadata)
            
            session_kwargs = {
                'customer': customer_id,
                'line_items': [{
                    'price': stripe_price_id,
                    'quantity': 1,
                }],
                'mode': 'subscription',
                'success_url': self._append_checkout_session_id(success_url),
                'cancel_url': cancel_url,
                'metadata': session_metadata,
                'subscription_data': {
                    'metadata': {
                        'organization_id': org_id,
                        'plan_type': PlanType.PREMIUM
                    }
                }
            }
            discounts = self._launch_checkout_discounts(
                user_id=(session_metadata or {}).get("user_id"),
                organization_id=org_id,
            )
            if discounts:
                session_kwargs['discounts'] = discounts
            session = stripe.checkout.Session.create(**session_kwargs)
            
            logger.info(f"Created Premium checkout session {session.id} for org {org_id} (price: ${premium_plan.price/100}, credits: {premium_plan.creditsIncluded})")
            return {
                'checkout_url': session.url,
                'session_id': session.id
            }
            
        except Exception as e:
            logger.error(f"Error creating Premium checkout session: {str(e)}")
            raise
    
    # ==================== Basic Plan Report Payment ====================
    
    async def create_report_payment_session(
        self,
        org_id: str,
        customer_id: str,
        report_id: str,
        project_name: str,
        success_url: str,
        cancel_url: str
    ) -> Dict[str, Any]:
        """
        Create a Stripe Checkout Session for Basic plan report payment.
        Uses plan configuration from Firestore for pricing.
        """
        try:
            # Get Basic plan configuration for report price
            basic_plan = await plan_config_service.get_plan_config('basic')
            if not basic_plan:
                raise ValueError("Basic plan configuration not found in database")
            
            # Get Stripe Price ID for report payment
            stripe_price_id = self._get_stripe_price_id(basic_plan, 'report')
            if not stripe_price_id:
                raise ValueError("Stripe Price ID not configured for report payment")
            
            session = stripe.checkout.Session.create(
                customer=customer_id,
                line_items=[{
                    'price': stripe_price_id,
                    'quantity': 1,
                }],
                mode='payment',
                invoice_creation={'enabled': True},  # Automatically create invoice for this payment
                success_url=self._append_checkout_session_id(success_url),
                cancel_url=cancel_url,
                metadata={
                    'organization_id': org_id,
                    'report_id': report_id,
                    'project_name': project_name,
                    'payment_type': 'report_purchase'
                }
            )
            
            logger.info(f"Created report payment session {session.id} for report {report_id} (price: ${basic_plan.reportPrice/100})")
            return {
                'checkout_url': session.url,
                'session_id': session.id
            }
            
        except Exception as e:
            logger.error(f"Error creating report payment session: {str(e)}")
            raise
    
    # ==================== Credit Top-up ====================
    
    async def create_topup_payment_session(
        self,
        org_id: str,
        customer_id: str,
        credit_count: int,
        success_url: str,
        cancel_url: str
    ) -> Dict[str, Any]:
        """
        Create a Stripe Checkout Session for credit top-up.
        Uses plan configuration from Firestore for pricing per credit.
        """
        try:
            # Get Premium plan configuration for credit top-up price (same for all plans)
            premium_plan = await plan_config_service.get_plan_config('premium')
            if not premium_plan:
                raise ValueError("Plan configuration not found in database")
            
            credit_price_per_unit = premium_plan.creditTopUpPrice  # Price per credit in cents
            
            # Get Stripe Price ID for credit top-up
            stripe_price_id = self._get_stripe_price_id(premium_plan, 'credit')
            if not stripe_price_id:
                raise ValueError("Stripe Price ID not configured for credit top-up")
            
            session = stripe.checkout.Session.create(
                customer=customer_id,
                line_items=[{
                    'price': stripe_price_id,
                    'quantity': credit_count,
                }],
                mode='payment',
                invoice_creation={'enabled': True},  # Automatically create invoice for this payment
                success_url=self._append_checkout_session_id(success_url),
                cancel_url=cancel_url,
                metadata={
                    'organization_id': org_id,
                    'payment_type': 'credit_topup',
                    'credit_count': str(credit_count)
                }
            )
            
            total_amount = credit_count * (credit_price_per_unit / 100)  # Convert cents to dollars
            logger.info(f"Created top-up session {session.id} for {credit_count} credits (${total_amount})")
            return {
                'checkout_url': session.url,
                'session_id': session.id,
                'credit_count': credit_count,
                'total_amount': total_amount
            }
            
        except Exception as e:
            logger.error(f"Error creating top-up payment session: {str(e)}")
            raise

    # ==================== Embedded Checkout (Report + Top-up) ====================

    async def create_report_payment_embedded_session(
        self,
        org_id: str,
        customer_id: str,
        report_id: str,
        project_name: str,
        return_url: str
    ) -> Dict[str, Any]:
        """
        Create a Stripe Embedded Checkout Session for Basic plan report payment.
        Returns a client_secret used by Stripe Embedded Checkout on the frontend.
        """
        try:
            basic_plan = await plan_config_service.get_plan_config('basic')
            if not basic_plan:
                raise ValueError("Basic plan configuration not found in database")

            stripe_price_id = self._get_stripe_price_id(basic_plan, 'report')
            if not stripe_price_id:
                raise ValueError("Stripe Price ID not configured for report payment")

            session = stripe.checkout.Session.create(
                customer=customer_id,
                ui_mode='embedded_page',
                line_items=[{
                    'price': stripe_price_id,
                    'quantity': 1,
                }],
                mode='payment',
                invoice_creation={'enabled': True},
                redirect_on_completion="never",
                metadata={
                    'organization_id': org_id,
                    'report_id': report_id,
                    'project_name': project_name,
                    'payment_type': 'report_purchase',
                    'plan_type': PlanType.BASIC
                }
            )

            client_secret = getattr(session, "client_secret", None) or session.get("client_secret")
            if not client_secret:
                raise ValueError("Stripe session missing client_secret for embedded checkout")

            logger.info(f"Created embedded report checkout session {session.id} for report {report_id}")
            return {
                'client_secret': client_secret,
                'session_id': session.id
            }

        except Exception as e:
            logger.error(f"Error creating embedded report payment session: {str(e)}")
            raise

    async def create_topup_payment_embedded_session(
        self,
        org_id: str,
        customer_id: str,
        credit_count: int,
        return_url: str,
        planType: str,
        plan: PlanConfig
    ) -> Dict[str, Any]:
        """
        Create a Stripe Embedded Checkout Session for credit top-up.
        Returns a client_secret used by Stripe Embedded Checkout on the frontend.
        """
        try:
            
            stripe_price_id = self._get_stripe_price_id(plan, 'credit')
            if not stripe_price_id:
                raise ValueError("Stripe Price ID not configured for credit top-up")

            session = stripe.checkout.Session.create(
                customer=customer_id,
                ui_mode='embedded_page',
                line_items=[{
                    'price': stripe_price_id,
                    'quantity': credit_count,
                }],
                mode='payment',
                invoice_creation={'enabled': True},
                redirect_on_completion="never",
                metadata={
                    'organization_id': org_id,
                    'payment_type': 'credit_topup',
                    'credit_count': str(credit_count),
                    'plan_type': planType
                }
            )

            client_secret = getattr(session, "client_secret", None) or session.get("client_secret")
            if not client_secret:
                raise ValueError("Stripe session missing client_secret for embedded checkout")

            logger.info(f"Created embedded top-up checkout session {session.id} for {credit_count} credits")
            return {
                'client_secret': client_secret,
                'session_id': session.id
            }

        except Exception as e:
            logger.error(f"Error creating embedded top-up payment session: {str(e)}")
            raise
    
    # ==================== Enterprise Custom Subscription ====================
    
    async def create_enterprise_subscription(
        self,
        org_id: str,
        customer_id: str,
        amount_cents: int,
        credits: int,
        period: str,  # 'yearly', 'monthly', or 'one-time'
        description: str
    ) -> Dict[str, Any]:
        """
        Create a Stripe subscription for Enterprise plan with custom pricing.
        For 'one-time' period, creates a subscription that doesn't auto-renew.
        """
        try:
            # Determine billing interval
            if period == 'yearly':
                interval = 'year'
            elif period == 'monthly':
                interval = 'month'
            else:  # one-time
                interval = 'year'  # Use year as base, but won't renew
            
            # Create a Price for this custom subscription
            price = stripe.Price.create(
                unit_amount=amount_cents,
                currency='usd',
                recurring={
                    'interval': interval,
                },
                product_data={
                    'name': f"Enterprise Plan - {description}",
                    'metadata': {
                        'organization_id': org_id,
                        'plan_type': PlanType.ENTERPRISE,
                        'credits': str(credits)
                    }
                },
                metadata={
                    'organization_id': org_id,
                    'plan_type': PlanType.ENTERPRISE,
                    'credits': str(credits),
                    'period': period
                }
            )
            
            logger.info(f"Created Stripe Price {price.id} for Enterprise plan: ${amount_cents/100}/{interval}")
            
            # Create subscription
            subscription_params = {
                'customer': customer_id,
                'items': [{
                    'price': price.id,
                }],
                'collection_method': 'send_invoice',  # Send invoice instead of charging immediately
                'days_until_due': 15,  # Give customer 15 days to pay
                'metadata': {
                    'organization_id': org_id,
                    'plan_type': PlanType.ENTERPRISE,
                    'credits': str(credits),
                    'period': period
                }
            }
            
            # For one-time payments, set subscription to cancel after first period
            if period == 'one-time':
                subscription_params['cancel_at_period_end'] = True
            else:
                subscription_params['cancel_at_period_end'] = False
            
            subscription = stripe.Subscription.create(**subscription_params)
            
            logger.info(f"Created Enterprise subscription {subscription.id} for org {org_id}, amount: ${amount_cents/100}/{interval}")
            
            # Get and finalize the invoice immediately (no draft)
            invoice_id = None
            invoice_url = None
            try:
                # Get the latest invoice for this subscription
                invoices = stripe.Invoice.list(subscription=subscription.id, limit=1)
                if invoices.data and len(invoices.data) > 0:
                    invoice = invoices.data[0]
                    invoice_id = invoice.id
                    
                    # Finalize the invoice if it's draft
                    if invoice.status == 'draft':
                        finalized_invoice = stripe.Invoice.finalize_invoice(invoice_id)
                        invoice_url = finalized_invoice.hosted_invoice_url
                        logger.info(f"Finalized invoice {invoice_id} for subscription {subscription.id}")
                    elif invoice.status == 'open':
                        invoice_url = invoice.hosted_invoice_url if hasattr(invoice, 'hosted_invoice_url') else None
                    else:
                        # Invoice might already be paid or finalized
                        invoice_url = invoice.hosted_invoice_url if hasattr(invoice, 'hosted_invoice_url') else None
            except Exception as e:
                logger.warning(f"Could not get/finalize invoice for subscription {subscription.id}: {str(e)}")
            
            return {
                'subscription_id': subscription.id,
                'price_id': price.id,
                'amount': amount_cents,
                'credits': credits,
                'period': period,
                'status': subscription.status,
                'current_period_end': subscription_period(subscription)[1],
                'invoice_id': invoice_id,
                'invoice_url': invoice_url
            }
            
        except Exception as e:
            logger.error(f"Error creating Enterprise subscription: {str(e)}")
            raise
    
    # ==================== Enterprise Custom Invoice (Legacy - for one-time payments) ====================
    
    async def create_enterprise_invoice(
        self,
        org_id: str,
        customer_id: str,
        amount_cents: int,
        credits: int,
        description: str
    ) -> Dict[str, Any]:
        """
        Create a custom invoice for Enterprise plan.
        Amount is in cents (e.g., 5000000 = $50,000).
        """
        try:
            # Create invoice item first
            invoice_item = stripe.InvoiceItem.create(
                customer=customer_id,
                amount=amount_cents,
                currency='usd',
                description=description,
                metadata={
                    'organization_id': org_id,
                    'plan_type': PlanType.ENTERPRISE,
                    'credits': str(credits)
                }
            )
            
            logger.info(f"Created invoice item {invoice_item.id} for customer {customer_id}, amount: ${amount_cents/100}")
            
            # Create invoice and explicitly include the invoice item
            # Use pending_invoice_items to ensure the item is included
            invoice = stripe.Invoice.create(
                customer=customer_id,
                auto_advance=False,  # Don't auto-finalize, we'll do it manually after verifying
                collection_method='send_invoice',
                days_until_due=30,
                pending_invoice_items_behavior='include',  # Include all pending invoice items
                metadata={
                    'organization_id': org_id,
                    'plan_type': PlanType.ENTERPRISE,
                    'credits': str(credits)
                }
            )
            
            # Verify invoice has the correct amount before finalizing
            # Refresh invoice to get latest data including invoice items
            invoice = stripe.Invoice.retrieve(invoice.id)
            
            # Check if invoice has the correct total
            if invoice.total == 0:
                logger.error(f"Invoice {invoice.id} has $0 total. Invoice items count: {len(invoice.lines.data)}")
                # If invoice is empty, try to add the invoice item explicitly
                if len(invoice.lines.data) == 0:
                    # The invoice item should be pending, but if it's not included, we need to add it
                    # Check if there are pending invoice items
                    pending_items = stripe.InvoiceItem.list(customer=customer_id, pending=True)
                    if pending_items.data:
                        logger.info(f"Found {len(pending_items.data)} pending invoice items, recreating invoice")
                        # Delete the empty invoice and create a new one
                        stripe.Invoice.delete(invoice.id)
                        # Create new invoice - it should now include the pending item
                        invoice = stripe.Invoice.create(
                            customer=customer_id,
                            auto_advance=False,
                            collection_method='send_invoice',
                            days_until_due=30,
                            pending_invoice_items_behavior='include',
                            metadata={
                                'organization_id': org_id,
                                'plan_type': PlanType.ENTERPRISE,
                                'credits': str(credits)
                            }
                        )
                        invoice = stripe.Invoice.retrieve(invoice.id)
            
            # Final check before finalizing
            if invoice.total != amount_cents:
                logger.error(f"Invoice {invoice.id} total is {invoice.total}, expected {amount_cents}. Cannot proceed with $0 invoice.")
                raise ValueError(f"Invoice amount mismatch: expected ${amount_cents/100}, got ${invoice.total/100}. Invoice has {len(invoice.lines.data)} items.")
            
            # Finalize the invoice
            invoice = stripe.Invoice.finalize_invoice(invoice.id)
            
            # Verify final amount
            if invoice.total != amount_cents:
                logger.error(f"Invoice {invoice.id} finalized with incorrect amount: {invoice.total} (expected {amount_cents})")
                raise ValueError(f"Invoice amount mismatch after finalization: expected ${amount_cents/100}, got ${invoice.total/100}")
            
            logger.info(f"Created Enterprise invoice {invoice.id} for org {org_id}, amount: ${invoice.total/100}")
            return {
                'invoice_id': invoice.id,
                'invoice_url': invoice.hosted_invoice_url,
                'invoice_pdf': invoice.invoice_pdf,
                'amount': invoice.total,  # Use actual invoice total
                'credits': credits,
                'status': invoice.status
            }
            
        except Exception as e:
            logger.error(f"Error creating Enterprise invoice: {str(e)}")
            raise
    
    # ==================== Subscription Management ====================
    
    async def get_subscription_details(
        self, 
        stripe_subscription_id: str
    ) -> Optional[Dict[str, Any]]:
        """Get subscription details from Stripe"""
        try:
            subscription = stripe.Subscription.retrieve(stripe_subscription_id)
            period_start, period_end = subscription_period(subscription)
            return {
                'id': subscription.id,
                'status': subscription.status,
                'current_period_start': datetime.fromtimestamp(period_start) if period_start else None,
                'current_period_end': datetime.fromtimestamp(period_end) if period_end else None,
                'cancel_at_period_end': subscription.cancel_at_period_end,
                'canceled_at': datetime.fromtimestamp(subscription.canceled_at) if subscription.canceled_at else None,
                'plan': {
                    'id': subscription['items']['data'][0]['price']['id'],
                    'amount': subscription['items']['data'][0]['price']['unit_amount'],
                    'interval': subscription['items']['data'][0]['price']['recurring']['interval']
                }
            }
        except stripe.error.InvalidRequestError:
            return None
        except Exception as e:
            logger.error(f"Error getting subscription details: {str(e)}")
            raise
    
    async def cancel_subscription(
        self, 
        stripe_subscription_id: str, 
        immediate: bool = False
    ) -> Dict[str, Any]:
        """
        Cancel a Stripe subscription.
        If immediate=False, cancels at period end.
        If immediate=True, cancels immediately.
        """
        try:
            if immediate:
                subscription = stripe.Subscription.delete(stripe_subscription_id)
            else:
                subscription = stripe.Subscription.modify(
                    stripe_subscription_id,
                    cancel_at_period_end=True
                )
            
            logger.info(f"Cancelled subscription {stripe_subscription_id}, immediate={immediate}")
            return {
                'id': subscription.id,
                'status': subscription.status,
                'cancel_at_period_end': subscription.cancel_at_period_end
            }
            
        except Exception as e:
            logger.error(f"Error cancelling subscription: {str(e)}")
            raise
    
    async def reactivate_subscription(
        self, 
        stripe_subscription_id: str
    ) -> Dict[str, Any]:
        """Reactivate a subscription that was set to cancel at period end"""
        try:
            subscription = stripe.Subscription.modify(
                stripe_subscription_id,
                cancel_at_period_end=False
            )
            
            logger.info(f"Reactivated subscription {stripe_subscription_id}")
            return {
                'id': subscription.id,
                'status': subscription.status,
                'cancel_at_period_end': subscription.cancel_at_period_end
            }
            
        except Exception as e:
            logger.error(f"Error reactivating subscription: {str(e)}")
            raise
    
    def resolve_plan_type_from_stripe_price_id(self, price_id: Optional[str]) -> Optional[str]:
        """Map configured Stripe price IDs to plan type (pro / premium)."""
        if not price_id:
            return None
        pro_ids = [
            settings.STRIPE_PRO_PRICE_ID,
            settings.STRIPE_PRO_PRICE_ID_SANDBOX,
            settings.STRIPE_PRO_PRICE_ID_LIVE,
        ]
        prem_ids = [
            settings.STRIPE_PREMIUM_PRICE_ID,
            settings.STRIPE_PREMIUM_PRICE_ID_SANDBOX,
            settings.STRIPE_PREMIUM_PRICE_ID_LIVE,
        ]
        pro_ids = [x for x in pro_ids if x]
        prem_ids = [x for x in prem_ids if x]
        if price_id in pro_ids:
            return "pro"
        if price_id in prem_ids:
            return "premium"
        return None
    
    async def change_subscription_plan(
        self,
        stripe_subscription_id: str,
        target_plan_type: str,
    ) -> Dict[str, Any]:
        """
        Swap an existing Stripe subscription to the Pro or Premium price (prorations created by Stripe).
        """
        target = target_plan_type.lower()
        if target not in ("pro", "premium"):
            raise ValueError("target_plan_type must be 'pro' or 'premium'")

        plan_config = await plan_config_service.get_plan_config(target)
        if not plan_config:
            raise ValueError(f"Plan configuration not found for {target}")

        new_price_id = self._get_stripe_price_id(plan_config, "subscription")
        if not new_price_id:
            raise ValueError("Stripe Price ID not configured for target plan")

        # stripe-python 15 objects are not dicts (no .get); read through to_dict().
        subscription = stripe.Subscription.retrieve(stripe_subscription_id).to_dict()
        items = (subscription.get("items") or {}).get("data") or []
        if not items:
            raise ValueError("Stripe subscription has no line items")

        subscription_item_id = items[0]["id"]

        existing_meta = dict(subscription.get("metadata") or {})
        existing_meta["plan_type"] = target

        updated = stripe.Subscription.modify(
            stripe_subscription_id,
            items=[{"id": subscription_item_id, "price": new_price_id}],
            proration_behavior="create_prorations",
            metadata=existing_meta,
        )

        logger.info(
            "Changed subscription %s to plan %s (price %s)",
            stripe_subscription_id,
            target,
            new_price_id,
        )
        period_start, period_end = subscription_period(updated)
        return {
            "id": updated.id,
            "status": updated.status,
            "current_period_end": period_end,
            "current_period_start": period_start,
            "plan_type": target,
            "stripe_price_id": new_price_id,
        }
    
    # ==================== Invoice/Payment History ====================
    
    async def get_customer_invoices(
        self, 
        customer_id: str, 
        limit: int = 100
    ) -> List[Dict[str, Any]]:
        """Get invoice history for a customer"""
        try:
            invoices = stripe.Invoice.list(
                customer=customer_id,
                limit=limit
            )
            
            return [{
                'id': inv.id,
                'amount_paid': inv.amount_paid,
                'amount_due': inv.amount_due,
                'currency': inv.currency,
                'status': inv.status,
                'created': datetime.fromtimestamp(inv.created),
                'invoice_url': inv.hosted_invoice_url,
                'invoice_pdf': inv.invoice_pdf,
                'description': inv.description
            } for inv in invoices.data]
            
        except Exception as e:
            logger.error(f"Error getting customer invoices: {str(e)}")
            raise
    
    async def get_payment_intents(
        self, 
        customer_id: str, 
        limit: int = 100
    ) -> List[Dict[str, Any]]:
        """Get payment intent history for a customer"""
        try:
            payments = stripe.PaymentIntent.list(
                customer=customer_id,
                limit=limit
            )
            
            return [{
                'id': pi.id,
                'amount': pi.amount,
                'currency': pi.currency,
                'status': pi.status,
                'created': datetime.fromtimestamp(pi.created),
                'description': pi.description,
                'metadata': pi.metadata
            } for pi in payments.data]
            
        except Exception as e:
            logger.error(f"Error getting payment intents: {str(e)}")
            raise
    
    # ==================== Checkout Session Retrieval ====================
    
    async def get_checkout_session(
        self, 
        session_id: str
    ) -> Optional[Dict[str, Any]]:
        """Retrieve checkout session details"""
        try:
            session = stripe.checkout.Session.retrieve(session_id)
            return {
                'id': session.id,
                'status': session.status,
                'payment_status': session.payment_status,
                'customer': session.customer,
                'subscription': session.subscription,
                'payment_intent': session.payment_intent,
                'amount_total': session.amount_total,
                'metadata': session.metadata
            }
        except stripe.error.InvalidRequestError:
            return None
        except Exception as e:
            logger.error(f"Error getting checkout session: {str(e)}")
            raise
    
    # ==================== Webhook Signature Verification ====================
    
    def verify_webhook_signature(
        self, 
        payload: bytes, 
        signature: str
    ) -> Dict[str, Any]:
        """
        Verify Stripe webhook signature.
        Uses webhook secret from environment variables (environment-specific).
        Returns the event if valid, raises exception if invalid.
        """
        try:
            webhook_secret = self._get_webhook_secret()
            
            if not webhook_secret:
                raise ValueError("Stripe webhook secret not configured. Set STRIPE_WEBHOOK_SECRET or STRIPE_WEBHOOK_SECRET_LIVE in environment variables.")
            
            event = stripe.Webhook.construct_event(
                payload,
                signature,
                webhook_secret
            )
            # Handlers read the payload with dict access (.get); stripe-python 15
            # objects are not dicts, so hand them a plain recursive dict.
            return event.to_dict()
        except ValueError as e:
            logger.error(f"Invalid payload or configuration: {str(e)}")
            raise
        except stripe.error.SignatureVerificationError as e:
            logger.error(f"Invalid signature: {str(e)}")
            raise


# Singleton instance
stripe_service = StripeService()

