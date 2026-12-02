from fastapi import APIRouter, HTTPException, Depends
from typing import List
from app.models.subscription import Subscription, SubscriptionCreate, SubscriptionUpdate
from app.services.subscription_service import SubscriptionService
from app.api.dependencies import check_superadmin

router = APIRouter()
subscription_service = SubscriptionService()

@router.post("/", response_model=Subscription, dependencies=[Depends(check_superadmin)])
async def create_subscription(subscription: SubscriptionCreate):
    """Create a new subscription"""
    try:
        return await subscription_service.create_subscription(subscription)
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@router.get("/{subscription_id}", response_model=Subscription, dependencies=[Depends(check_superadmin)])
async def get_subscription(subscription_id: str):
    """Get a subscription by ID"""
    subscription = await subscription_service.get_subscription(subscription_id)
    if not subscription:
        raise HTTPException(status_code=404, detail="Subscription not found")
    return subscription

@router.get("/", response_model=List[Subscription], dependencies=[Depends(check_superadmin)])
async def list_subscriptions():
    """List all subscriptions"""
    return await subscription_service.list_subscriptions()

@router.put("/{subscription_id}", response_model=Subscription, dependencies=[Depends(check_superadmin)])
async def update_subscription(subscription_id: str, subscription: SubscriptionUpdate):
    """Update a subscription"""
    updated = await subscription_service.update_subscription(subscription_id, subscription)
    if not updated:
        raise HTTPException(status_code=404, detail="Subscription not found")
    return updated

@router.delete("/{subscription_id}", dependencies=[Depends(check_superadmin)])
async def delete_subscription(subscription_id: str):
    """Delete a subscription"""
    success = await subscription_service.delete_subscription(subscription_id)
    if not success:
        raise HTTPException(status_code=404, detail="Subscription not found")
    return {"message": "Subscription deleted successfully"}
