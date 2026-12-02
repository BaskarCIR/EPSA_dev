from pydantic import BaseModel, Field
from typing import Dict, Optional
from datetime import datetime
from enum import Enum


class TransactionType(str, Enum):
    SUBSCRIPTION = "subscription"  # Pro/Enterprise subscription payment
    REPORT_PURCHASE = "report_purchase"  # Basic plan $999 per report
    CREDIT_TOPUP = "credit_topup"  # Additional credits $25/each
    CREDIT_DEDUCTION = "credit_deduction"  # Credit used for report generation
    REFUND = "refund"  # Refund transaction
    MANUAL_ADJUSTMENT = "manual_adjustment"  # Admin manual credit adjustment
    LAYER_PACK = "layer_pack"  # Basic plan layer pack subscription


class TransactionStatus(str, Enum):
    PENDING = "pending"
    COMPLETED = "completed"
    FAILED = "failed"
    REFUNDED = "refunded"
    # Used when a user abandons/cancels Stripe Checkout before payment completes
    CANCELLED = "cancelled"


class LayerPackStatus(str, Enum):
    ACTIVE = "active"
    PAST_DUE = "past_due"
    CANCELLED = "cancelled"


class LayerPackEntitlement(BaseModel):
    """One purchased layer pack. Basic plan only; keyed by pack ID on the wallet."""
    packId: str  # explorer | infrastructure | market_intelligence
    billingOption: str  # monthly_commitment | annual_upfront | monthly_flexible
    status: str = LayerPackStatus.ACTIVE
    stripeSubscriptionId: Optional[str] = None
    stripePriceId: Optional[str] = None
    currentPeriodStart: Optional[datetime] = None
    currentPeriodEnd: Optional[datetime] = None
    # Set for monthly_commitment only: the earliest date the pack may be cancelled.
    commitmentEndsAt: Optional[datetime] = None
    cancelAtPeriodEnd: bool = False
    updatedAt: Optional[datetime] = None


class WalletBase(BaseModel):
    organizationId: str
    credits: int = 0  # Current credit balance
    totalCreditsEarned: int = 0  # Lifetime credits received
    totalCreditsUsed: int = 0  # Lifetime credits spent
    lastTopUp: Optional[datetime] = None
    # Layer packs held by this organization, keyed by pack ID. Empty for plans that
    # already have full layer access (pro, premium, enterprise, trial).
    layerPacks: Dict[str, LayerPackEntitlement] = Field(default_factory=dict)


class WalletCreate(BaseModel):
    organizationId: str
    credits: int = 0


class WalletUpdate(BaseModel):
    credits: Optional[int] = None
    totalCreditsEarned: Optional[int] = None
    totalCreditsUsed: Optional[int] = None
    lastTopUp: Optional[datetime] = None


class Wallet(WalletBase):
    walletId: str = Field(default="")
    createdAt: datetime = Field(default_factory=datetime.utcnow)
    updatedAt: datetime = Field(default_factory=datetime.utcnow)

    class Config:
        from_attributes = True


class TransactionBase(BaseModel):
    organizationId: str
    type: TransactionType
    amount: float = 0  # USD amount (in dollars) for payments, 0 for deductions
    credits: int = 0  # Credits affected (positive for additions, negative for deductions)
    description: str
    stripePaymentIntentId: Optional[str] = None
    stripeInvoiceId: Optional[str] = None
    stripeInvoiceUrl: Optional[str] = None  # Hosted invoice URL
    stripeCheckoutSessionId: Optional[str] = None
    reportId: Optional[str] = None  # For credit_deduction transactions
    reportJobId: Optional[str] = None  # Report job a credit was deducted for / refunded to
    projectName: Optional[str] = None  # For better transaction descriptions
    status: TransactionStatus = TransactionStatus.PENDING


class TransactionCreate(TransactionBase):
    pass


class TransactionUpdate(BaseModel):
    status: Optional[TransactionStatus] = None
    stripePaymentIntentId: Optional[str] = None
    stripeInvoiceId: Optional[str] = None
    stripeInvoiceUrl: Optional[str] = None  # Hosted invoice URL
    stripeCheckoutSessionId: Optional[str] = None
    projectNo: Optional[str] = None  # Allow updating projectNo if missing


class Transaction(TransactionBase):
    transactionId: str = Field(default="")
    createdAt: datetime = Field(default_factory=datetime.utcnow)
    updatedAt: datetime = Field(default_factory=datetime.utcnow)

    class Config:
        from_attributes = True


# Response models for API
class WalletResponse(BaseModel):
    walletId: str
    organizationId: str
    credits: int
    totalCreditsEarned: int
    totalCreditsUsed: int
    lastTopUp: Optional[datetime]
    layerPacks: Dict[str, LayerPackEntitlement] = Field(default_factory=dict)
    createdAt: datetime
    updatedAt: datetime


class TransactionResponse(BaseModel):
    transactionId: str
    organizationId: str
    organizationName: Optional[str] = None  # Populated from organization
    type: TransactionType
    amount: float
    credits: int
    description: str
    stripePaymentIntentId: Optional[str]
    stripeInvoiceId: Optional[str]
    stripeInvoiceUrl: Optional[str]
    reportId: Optional[str]
    projectName: Optional[str]
    status: TransactionStatus
    createdAt: datetime


class CreditDeductionRequest(BaseModel):
    """Request model for deducting credits when generating a report"""
    organizationId: str
    reportId: str
    projectName: Optional[str] = None


class LayerPackCheckoutRequest(BaseModel):
    """Request model for subscribing to one Basic-plan layer pack"""
    packId: str  # explorer | infrastructure | market_intelligence
    billingOption: str  # monthly_commitment | annual_upfront | monthly_flexible
    successUrl: str
    cancelUrl: str


class CreditTopUpRequest(BaseModel):
    """Request model for purchasing additional credits"""
    organizationId: str
    creditCount: int = Field(ge=1, description="Number of credits to purchase")
    successUrl: str
    cancelUrl: str


class ReportPaymentRequest(BaseModel):
    """Request model for Basic plan report payment ($999)"""
    organizationId: str
    reportId: str
    projectName: Optional[str] = None
    successUrl: str
    cancelUrl: str

# ------------------------------------------------------------------------------------------------
# Class for Embedded Checkout requests for top-up payments @ Map Page - GeneratedReportPanel.tsx
class CreditTopUpEmbeddedRequest(BaseModel):
    """Request model for purchasing additional credits via Embedded Checkout"""
    organizationId: str
    creditCount: int = Field(ge=1, description="Number of credits to purchase")
    returnUrl: str

# ------------------------------------------------------------------------------------------------
# Class for Embedded Checkout requests for one time report payments @ Map Page - GeneratedReportPanel.tsx
class ReportPaymentEmbeddedRequest(BaseModel):
    """Request model for Basic plan report payment ($999) via Embedded Checkout"""
    organizationId: str
    reportId: str
    projectName: Optional[str] = None
    returnUrl: str

