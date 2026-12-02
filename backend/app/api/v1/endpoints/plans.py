"""
API endpoints for plan configurations.
These endpoints provide plan pricing and feature data from Firestore.
Plan information is public and does not require authentication.
"""
from fastapi import APIRouter, HTTPException
from typing import List
import logging

from app.services.plan_config_service import plan_config_service
from app.models.plan_config import PlanConfigResponse

router = APIRouter()
logger = logging.getLogger(__name__)


@router.get("/plans", response_model=List[PlanConfigResponse])
async def get_all_plans(active_only: bool = True):
    """
    Get all available plan configurations.
    Returns pricing, features, and Stripe configuration for each plan.
    """
    try:
        plans = await plan_config_service.get_all_plans(active_only=active_only)
        
        # Convert to response model
        response = []
        for plan in plans:
            response.append(PlanConfigResponse(
                planId=plan.planId,
                planName=plan.planName,
                planType=plan.planType,
                price=plan.price,
                priceDisplay=plan.priceDisplay,
                priceDetail=plan.priceDetail,
                period=plan.period,
                creditsIncluded=plan.creditsIncluded,
                creditTopUpPrice=plan.creditTopUpPrice,
                reportPrice=plan.reportPrice,
                features=plan.features,
                memberLimit=plan.memberLimit,
                reportLimit=plan.reportLimit,
                isActive=plan.isActive,
                isRecommended=plan.isRecommended,
                description=plan.description
            ))
        
        return response
        
    except Exception as e:
        logger.error(f"Error fetching plans: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/plans/{plan_id}", response_model=PlanConfigResponse)
async def get_plan(plan_id: str):
    """
    Get a specific plan configuration by plan ID (basic, premium, enterprise).
    """
    try:
        plan = await plan_config_service.get_plan_config(plan_id)
        
        if not plan:
            raise HTTPException(status_code=404, detail=f"Plan '{plan_id}' not found")
        
        return PlanConfigResponse(
            planId=plan.planId,
            planName=plan.planName,
            planType=plan.planType,
            price=plan.price,
            priceDisplay=plan.priceDisplay,
            priceDetail=plan.priceDetail,
            period=plan.period,
            creditsIncluded=plan.creditsIncluded,
            creditTopUpPrice=plan.creditTopUpPrice,
            reportPrice=plan.reportPrice,
            features=plan.features,
            memberLimit=plan.memberLimit,
            reportLimit=plan.reportLimit,
            isActive=plan.isActive,
            isRecommended=plan.isRecommended,
            description=plan.description
        )
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Error fetching plan {plan_id}: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))



