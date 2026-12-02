from pydantic import BaseModel
from typing import Optional, List
from datetime import datetime


class PlanFeature(BaseModel):
    """Feature included in a plan"""
    text: str
    included: bool


class PlanConfig(BaseModel):
    """Plan configuration stored in Firestore"""
    planId: str  # 'basic', 'premium', 'enterprise'
    planName: str  # Display name
    planType: str  # 'basic', 'premium', 'enterprise'
    
    # Pricing
    price: int  # Price in cents (0 for Basic, 999900 for Premium)
    priceDisplay: str  # Display string like "$9,999" or "Free"
    priceDetail: str  # Additional detail like "/year" or "per report"
    period: str  # 'year', 'month', 'one-time'
    
    # Credits
    creditsIncluded: int  # Credits included in plan (0 for Basic, 360 for Premium)
    creditTopUpPrice: int  # Price per credit for top-up in cents (2500 = $25)
    reportPrice: int  # Price per report in cents (99900 = $999) for Basic plan
    
    # Features
    features: List[PlanFeature]  # List of features
    
    # Limits
    memberLimit: int  # Maximum members (1 for Basic, 10 for Premium, custom for Enterprise). Default for new subscriptions is 1.
    reportLimit: int  # Maximum reports (0 = unlimited for Basic, 360 for Premium)
    
    # Metadata
    isActive: bool = True
    isRecommended: bool = False
    description: str = ""
    createdAt: Optional[datetime] = None
    updatedAt: Optional[datetime] = None


class PlanConfigResponse(BaseModel):
    """Response model for plan configuration"""
    planId: str
    planName: str
    planType: str
    price: int
    priceDisplay: str
    priceDetail: str
    period: str
    creditsIncluded: int
    creditTopUpPrice: int
    reportPrice: int
    features: List[PlanFeature]
    memberLimit: int
    reportLimit: int
    isActive: bool
    isRecommended: bool
    description: str

