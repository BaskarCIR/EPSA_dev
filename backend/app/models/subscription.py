from pydantic import BaseModel, root_validator
from typing import Optional, Literal
from datetime import datetime
from enum import Enum


class PlanType(str, Enum):
    BASIC = "basic"  # Free signup, $999 per report
    PRO = "pro"  # $4,999/year, 180 credits included
    PREMIUM = "premium"  # $9,999/year, 360 credits included
    ENTERPRISE = "enterprise"  # Custom pricing, custom credits
    TRIAL = "trial"  # Trial plan with limited duration and credits


class BillingStatus(str, Enum):
    ACTIVE = "active"
    PAST_DUE = "past_due"
    CANCELLED = "cancelled"
    TRIALING = "trialing"
    INCOMPLETE = "incomplete"
    UNPAID = "unpaid"
    PENDING = "pending"  # Payment pending (for Enterprise plans awaiting invoice payment)


class SubscriptionBase(BaseModel):
    billingStatus: str = "active"
    isAutoRenew: bool = True
    isTrial: bool = False
    memberLimit: int = 1
    organizationId: str
    period: str = "yearly"
    price: int = 0  # Price in cents
    totalReportLimit: int = 0  # 0 for basic (pay per report), 360 for premium, custom for enterprise
    usedReportLimit: int = 0
    # Period: use currentPeriodStart/currentPeriodEnd only (startDate/endDate kept for reading legacy docs)
    startDate: Optional[datetime] = None  # deprecated, prefer currentPeriodStart
    endDate: Optional[datetime] = None  # deprecated, prefer currentPeriodEnd
    createdAt: Optional[datetime] = None
    updatedAt: Optional[datetime] = None
    
    # Plan type
    planType: str = PlanType.BASIC
    
    # Stripe integration fields
    stripeCustomerId: Optional[str] = None
    stripeSubscriptionId: Optional[str] = None  # Premium checkout subs; Enterprise custom plans use this too
    stripePriceId: Optional[str] = None
    
    # For Enterprise custom pricing
    customPrice: Optional[int] = None  # Custom annual price in cents
    customCredits: Optional[int] = None  # Custom credit allocation
    
    # Stripe subscription period tracking
    currentPeriodStart: Optional[datetime] = None
    currentPeriodEnd: Optional[datetime] = None
    cancelAtPeriodEnd: bool = False


class SubscriptionCreate(BaseModel):
    organizationId: str
    planType: str = PlanType.BASIC
    billingStatus: str = "active"
    isAutoRenew: bool = True
    isTrial: bool = False
    memberLimit: int = 1
    period: str = "yearly"
    price: int = 0
    totalReportLimit: int = 0
    startDate: Optional[datetime] = None
    endDate: Optional[datetime] = None
    stripeCustomerId: Optional[str] = None
    stripeSubscriptionId: Optional[str] = None
    stripePriceId: Optional[str] = None
    customPrice: Optional[int] = None
    customCredits: Optional[int] = None


class SubscriptionUpdate(BaseModel):
    billingStatus: Optional[str] = None
    isAutoRenew: Optional[bool] = None
    isTrial: Optional[bool] = None
    memberLimit: Optional[int] = None
    period: Optional[str] = None
    price: Optional[int] = None
    endDate: Optional[datetime] = None  # deprecated, use currentPeriodEnd
    totalReportLimit: Optional[int] = None
    usedReportLimit: Optional[int] = None
    planType: Optional[str] = None
    stripeCustomerId: Optional[str] = None
    stripeSubscriptionId: Optional[str] = None
    stripePriceId: Optional[str] = None
    customPrice: Optional[int] = None
    customCredits: Optional[int] = None
    currentPeriodStart: Optional[datetime] = None
    currentPeriodEnd: Optional[datetime] = None
    cancelAtPeriodEnd: Optional[bool] = None


class Subscription(SubscriptionBase):
    subscriptionId: str

    @root_validator(pre=True)
    def set_subscription_id(cls, values):
        if 'subscriptionId' not in values and 'id' in values:
            values['subscriptionId'] = values['id']
        # Set default datetime if not provided
        if 'createdAt' not in values or values['createdAt'] is None:
            values['createdAt'] = datetime.now()
        if 'updatedAt' not in values or values['updatedAt'] is None:
            values['updatedAt'] = datetime.now()
        return values

    class Config:
        from_attributes = True


# Response models
class SubscriptionResponse(BaseModel):
    subscriptionId: str
    organizationId: str
    organizationName: Optional[str] = None
    planType: str
    billingStatus: str
    price: int
    totalReportLimit: int
    usedReportLimit: int
    creditsRemaining: int = 0  # Calculated field
    memberLimit: int
    period: str
    isAutoRenew: bool
    isTrial: bool
    startDate: Optional[datetime] = None  # deprecated, use currentPeriodStart
    endDate: Optional[datetime] = None  # deprecated, use currentPeriodEnd
    currentPeriodStart: Optional[datetime] = None
    currentPeriodEnd: Optional[datetime] = None
    cancelAtPeriodEnd: bool
    stripeCustomerId: Optional[str]
    stripeSubscriptionId: Optional[str]
    createdAt: Optional[datetime]
    updatedAt: Optional[datetime]


class PremiumCheckoutRequest(BaseModel):
    """Request model for Premium plan checkout"""
    organizationId: str
    successUrl: str
    cancelUrl: str


class SubscriptionChangePlanRequest(BaseModel):
    """Change an existing Stripe subscription between Pro and Premium (prorated)."""
    organizationId: str
    targetPlan: Literal["pro", "premium"]


class EnterpriseInvoiceRequest(BaseModel):
    """Request model for creating Enterprise billing (Stripe Subscription + hosted invoice)."""
    organizationId: str
    amount: int  # Amount in cents
    credits: int  # Number of credits to allocate
    description: str
    memberLimit: int = 1
    period: str = "yearly"  # yearly | monthly | one-time — passed to Stripe Price recurring interval


class TrialSubscriptionRequest(BaseModel):
    """Request model for creating trial subscription"""
    organizationId: str
    credits: int  # Number of trial credits
    days: int  # Trial duration in days
    memberLimit: int = 1
    description: Optional[str] = None


class CustomPlanRequest(BaseModel):
    """Request model for creating custom organization plan"""
    organizationId: str
    planName: str  # Custom plan name
    credits: int  # Number of credits
    price: int  # Price in cents (0 for free)
    period: str = "yearly"  # yearly, monthly, or one-time
    memberLimit: int = 1
    description: Optional[str] = None
    startDate: Optional[datetime] = None
    endDate: Optional[datetime] = None
