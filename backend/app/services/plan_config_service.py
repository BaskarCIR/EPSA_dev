"""
Service for managing plan configurations from Firestore.
This is the single source of truth for all plan pricing and features.
"""
import logging
from typing import Optional, List
from firebase_admin import firestore
from datetime import datetime

from app.models.plan_config import PlanConfig, PlanConfigResponse, PlanFeature

logger = logging.getLogger(__name__)


class PlanConfigService:
    """Service for fetching and managing plan configurations"""
    
    def __init__(self):
        self.plans_collection = 'plan_configs'
        self._cache: Optional[dict] = None
        self._cache_timestamp: Optional[datetime] = None
        self._cache_ttl = 300  # Cache for 5 minutes
    
    async def get_plan_config(self, plan_id: str, use_cache: bool = True) -> Optional[PlanConfig]:
        """
        Get plan configuration by plan ID (basic, premium, enterprise)
        """
        try:
            # Check cache first
            if use_cache and self._cache and self._cache_timestamp:
                age = (datetime.utcnow() - self._cache_timestamp).total_seconds()
                if age < self._cache_ttl and plan_id in self._cache:
                    return self._cache[plan_id]
            
            db = firestore.client()
            doc_ref = db.collection(self.plans_collection).document(plan_id)
            doc = doc_ref.get()
            
            if not doc.exists:
                logger.warning(f"Plan config not found for plan_id: {plan_id}")
                return None
            
            data = doc.to_dict()
            
            # Convert Firestore data to PlanConfig
            plan_config = PlanConfig(
                planId=plan_id,
                planName=data.get('planName', plan_id.capitalize()),
                planType=data.get('planType', plan_id),
                price=data.get('price', 0),
                priceDisplay=data.get('priceDisplay', 'Free'),
                priceDetail=data.get('priceDetail', ''),
                period=data.get('period', 'year'),
                creditsIncluded=data.get('creditsIncluded', 0),
                creditTopUpPrice=data.get('creditTopUpPrice', 2500),  # Default $25
                reportPrice=data.get('reportPrice', 99900),  # Default $999
                features=[PlanFeature(**f) if isinstance(f, dict) else f for f in data.get('features', [])],
                memberLimit=data.get('memberLimit', 1),
                reportLimit=data.get('reportLimit', 0),
                isActive=data.get('isActive', True),
                isRecommended=data.get('isRecommended', False),
                description=data.get('description', ''),
                createdAt=data.get('createdAt'),
                updatedAt=data.get('updatedAt')
            )
            
            # Update cache
            if not self._cache:
                self._cache = {}
            self._cache[plan_id] = plan_config
            self._cache_timestamp = datetime.utcnow()
            
            return plan_config
            
        except Exception as e:
            logger.error(f"Error fetching plan config for {plan_id}: {str(e)}")
            return None
    
    async def get_all_plans(self, active_only: bool = True) -> List[PlanConfig]:
        """
        Get all plan configurations
        """
        try:
            db = firestore.client()
            query = db.collection(self.plans_collection)
            
            if active_only:
                query = query.where('isActive', '==', True)
            
            docs = query.stream()
            plans = []
            
            for doc in docs:
                data = doc.to_dict()
                plan_config = PlanConfig(
                    planId=doc.id,
                    planName=data.get('planName', doc.id.capitalize()),
                    planType=data.get('planType', doc.id),
                    price=data.get('price', 0),
                    priceDisplay=data.get('priceDisplay', 'Free'),
                    priceDetail=data.get('priceDetail', ''),
                    period=data.get('period', 'year'),
                    creditsIncluded=data.get('creditsIncluded', 0),
                    creditTopUpPrice=data.get('creditTopUpPrice', 2500),
                    reportPrice=data.get('reportPrice', 99900),
                    features=[PlanFeature(**f) if isinstance(f, dict) else f for f in data.get('features', [])],
                    memberLimit=data.get('memberLimit', 1),
                    reportLimit=data.get('reportLimit', 0),
                    isActive=data.get('isActive', True),
                    isRecommended=data.get('isRecommended', False),
                    description=data.get('description', ''),
                    createdAt=data.get('createdAt'),
                    updatedAt=data.get('updatedAt')
                )
                plans.append(plan_config)
            
            return plans
            
        except Exception as e:
            logger.error(f"Error fetching all plans: {str(e)}")
            return []
    
    def clear_cache(self):
        """Clear the plan config cache"""
        self._cache = None
        self._cache_timestamp = None


# Singleton instance
plan_config_service = PlanConfigService()

