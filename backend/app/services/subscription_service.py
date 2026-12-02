from firebase_admin import firestore
from datetime import datetime
from app.models.subscription import SubscriptionCreate, SubscriptionUpdate, Subscription
import logging

logger = logging.getLogger(__name__)

class SubscriptionService:
    def __init__(self):
        self.db = firestore.client()
        self.collection = self.db.collection('subscriptions')

    async def create_subscription(self, subscription: SubscriptionCreate) -> Subscription:
        try:
            # Create subscription document
            subscription_dict = subscription.model_dump()
            
            # Convert to camelCase
            subscription_data = {
                "subscriptionId": "",  # Will be updated after creation
                "organizationId": subscription_dict.get("org_id"),
                "type": subscription_dict.get("type", "basic"),
                "status": subscription_dict.get("status", "active"),
                "createdAt": firestore.SERVER_TIMESTAMP,
                "updatedAt": firestore.SERVER_TIMESTAMP,
                "expiresAt": subscription_dict.get("expires_at")
            }
            
            # Add to Firestore
            doc_ref = self.collection.document()
            subscription_data['subscriptionId'] = doc_ref.id
            doc_ref.set(subscription_data)
            
            # Update organization's subscription_id
            org_id = subscription_data.get('organizationId')
            if org_id:
                orgs_collection = self.db.collection('organizations')
                org_doc_ref = orgs_collection.document(org_id)
                org_doc_ref.update({
                    'subscriptionId': doc_ref.id,
                    'updatedAt': firestore.SERVER_TIMESTAMP
                })
            
            # Return created subscription
            return Subscription(
                id=doc_ref.id,
                **subscription_data
            )
        except Exception as e:
            logger.error(f"Error creating subscription: {str(e)}")
            raise

    async def get_subscription(self, subscription_id: str) -> Subscription | None:
        try:
            doc = self.collection.document(subscription_id).get()
            if not doc.exists:
                return None
            
            subscription_data = doc.to_dict()
            return Subscription(
                id=doc.id,
                **subscription_data
            )
        except Exception as e:
            logger.error(f"Error getting subscription: {str(e)}")
            raise

    async def list_subscriptions(self) -> list[Subscription]:
        try:
            docs = self.collection.stream()
            subscriptions = []
            for doc in docs:
                subscription_data = doc.to_dict()
                subscriptions.append(
                    Subscription(
                        id=doc.id,
                        **subscription_data
                    )
                )
            return subscriptions
        except Exception as e:
            logger.error(f"Error listing subscriptions: {str(e)}")
            raise

    async def update_subscription(self, subscription_id: str, subscription: SubscriptionUpdate) -> Subscription | None:
        try:
            doc_ref = self.collection.document(subscription_id)
            doc = doc_ref.get()
            
            if not doc.exists:
                return None
            
            # Get non-None values to update
            update_data = {k: v for k, v in subscription.model_dump().items() if v is not None}
            update_data['updatedAt'] = firestore.SERVER_TIMESTAMP
            
            # Update document
            doc_ref.update(update_data)
            
            # Get updated document
            updated_doc = doc_ref.get()
            subscription_data = updated_doc.to_dict()
            
            return Subscription(
                id=updated_doc.id,
                **subscription_data
            )
        except Exception as e:
            logger.error(f"Error updating subscription: {str(e)}")
            raise

    async def delete_subscription(self, subscription_id: str) -> bool:
        try:
            doc_ref = self.collection.document(subscription_id)
            doc = doc_ref.get()
            
            if not doc.exists:
                return False
            
            doc_ref.delete()
            return True
        except Exception as e:
            logger.error(f"Error deleting subscription: {str(e)}")
            raise