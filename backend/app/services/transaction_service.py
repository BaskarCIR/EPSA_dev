from firebase_admin import firestore
from datetime import datetime, timedelta, timezone
from typing import Optional, List, Dict, Any
import logging

from pydantic import ValidationError

from app.models.wallet import (
    Transaction, TransactionCreate, TransactionUpdate,
    TransactionType, TransactionStatus, TransactionResponse
)

logger = logging.getLogger(__name__)


class TransactionService:
    """Service for managing payment and credit transactions"""
    
    COLLECTION_NAME = "transactions"
    
    def __init__(self):
        self.db = firestore.client()
        self.collection = self.db.collection(self.COLLECTION_NAME)
    
    def new_record(self, data: TransactionCreate, doc_id: Optional[str] = None):
        """
        Document ref and fields for a transaction record, unwritten (for use inside a
        Firestore transaction). A fixed doc_id makes the record a one-per-key marker.
        """
        doc_ref = self.collection.document(doc_id) if doc_id else self.collection.document()
        return doc_ref, self._record_fields(doc_ref.id, data, datetime.now(timezone.utc))

    def to_transaction(self, transaction_data: dict) -> Transaction:
        return Transaction(
            transactionId=transaction_data['transactionId'],
            **{k: v for k, v in transaction_data.items() if k != 'transactionId'}
        )

    @staticmethod
    def _record_fields(transaction_id: str, data: TransactionCreate, now: datetime) -> dict:
        return {
            'transactionId': transaction_id,
            'organizationId': data.organizationId,
            'type': data.type.value if isinstance(data.type, TransactionType) else data.type,
            'amount': data.amount,
            'credits': data.credits,
            'description': data.description,
            'stripePaymentIntentId': data.stripePaymentIntentId,
            'stripeInvoiceId': data.stripeInvoiceId,
            'stripeInvoiceUrl': data.stripeInvoiceUrl,  # Hosted invoice URL
            'stripeCheckoutSessionId': data.stripeCheckoutSessionId,
            'reportId': data.reportId,
            'reportJobId': data.reportJobId,
            'projectNo': data.reportId,  # Also store as projectNo for easier querying
            'projectName': data.projectName,
            'status': data.status.value if isinstance(data.status, TransactionStatus) else data.status,
            'createdAt': now,
            'updatedAt': now
        }

    async def create_transaction(self, data: TransactionCreate) -> Transaction:
        """Create a new transaction record"""
        try:
            now = datetime.now(timezone.utc)
            
            # Create document
            doc_ref = self.collection.document()
            
            transaction_data = self._record_fields(doc_ref.id, data, now)
            
            doc_ref.set(transaction_data)
            
            logger.info(f"Created transaction {doc_ref.id} for org {data.organizationId}, type={data.type}")
            
            return Transaction(
                transactionId=doc_ref.id,
                **{k: v for k, v in transaction_data.items() if k != 'transactionId'}
            )
            
        except Exception as e:
            logger.error(f"Error creating transaction: {str(e)}")
            raise
    
    async def get_transaction(self, transaction_id: str) -> Optional[Transaction]:
        """Get transaction by ID"""
        try:
            doc = self.collection.document(transaction_id).get()
            
            if not doc.exists:
                return None
            
            data = doc.to_dict()
            return Transaction(
                transactionId=doc.id,
                organizationId=data.get('organizationId', ''),
                type=data.get('type', TransactionType.MANUAL_ADJUSTMENT),
                amount=data.get('amount', 0),
                credits=data.get('credits', 0),
                description=data.get('description', ''),
                stripePaymentIntentId=data.get('stripePaymentIntentId'),
                stripeInvoiceId=data.get('stripeInvoiceId'),
                stripeCheckoutSessionId=data.get('stripeCheckoutSessionId'),
                reportId=data.get('reportId'),
                projectName=data.get('projectName'),
                status=data.get('status', TransactionStatus.COMPLETED),
                createdAt=data.get('createdAt', datetime.now(timezone.utc)),
                updatedAt=data.get('updatedAt', datetime.now(timezone.utc))
            )
            
        except Exception as e:
            logger.error(f"Error getting transaction {transaction_id}: {str(e)}")
            raise
    
    async def update_transaction(
        self, 
        transaction_id: str, 
        update: TransactionUpdate
    ) -> Optional[Transaction]:
        """Update transaction status or add Stripe IDs"""
        try:
            doc_ref = self.collection.document(transaction_id)
            doc = doc_ref.get()
            
            if not doc.exists:
                return None
            
            update_data = {k: v for k, v in update.dict().items() if v is not None}
            
            # Convert enum to string
            if 'status' in update_data and isinstance(update_data['status'], TransactionStatus):
                update_data['status'] = update_data['status'].value
            
            # If transaction has reportId but no projectNo, set projectNo = reportId
            existing_data = doc.to_dict()
            if existing_data.get('reportId') and not existing_data.get('projectNo'):
                update_data['projectNo'] = existing_data.get('reportId')
                logger.info(f"Setting projectNo={existing_data.get('reportId')} for transaction {transaction_id}")
            
            update_data['updatedAt'] = datetime.now(timezone.utc)
            
            doc_ref.update(update_data)
            
            return await self.get_transaction(transaction_id)
            
        except Exception as e:
            logger.error(f"Error updating transaction {transaction_id}: {str(e)}")
            raise
    
    async def get_transactions(
        self,
        org_id: Optional[str] = None,
        transaction_type: Optional[TransactionType] = None,
        status: Optional[TransactionStatus] = None,
        start_date: Optional[datetime] = None,
        end_date: Optional[datetime] = None,
        limit: int = 100
    ) -> List[Transaction]:
        """
        Get transactions with optional filters.
        Results are ordered by createdAt descending.
        Note: Uses simple queries to avoid Firestore composite index requirements.
        Additional filtering is done in-memory when needed.
        """
        try:
            query = self.collection
            
            # When org_id is provided, we can't use order_by with where (requires composite index)
            # So we'll fetch all org transactions and sort in-memory
            if org_id:
                # Fetch all transactions for this org (we'll sort and limit in-memory)
                query = query.where('organizationId', '==', org_id)
                # Don't use order_by here - it requires composite index
                # Fetch more than needed, we'll sort and limit in-memory
                query = query.limit(limit * 2)  # Fetch more to account for filtering
            elif transaction_type:
                type_value = transaction_type.value if isinstance(transaction_type, TransactionType) else transaction_type
                query = query.where('type', '==', type_value)
                # Can use order_by when only filtering by type (no composite index needed)
                query = query.order_by('createdAt', direction=firestore.Query.DESCENDING)
                query = query.limit(limit)
            else:
                # No filters - can use order_by
                query = query.order_by('createdAt', direction=firestore.Query.DESCENDING)
                query = query.limit(limit)
            
            docs = query.stream()
            transactions = []
            
            for doc in docs:
                data = doc.to_dict()
                
                # Parse createdAt safely
                created_at = data.get('createdAt')
                if created_at is None:
                    created_at = datetime.now(timezone.utc)
                elif hasattr(created_at, 'seconds'):  # Firestore Timestamp
                    created_at = datetime.fromtimestamp(created_at.seconds, tz=timezone.utc)
                elif isinstance(created_at, datetime) and created_at.tzinfo is None:
                    created_at = created_at.replace(tzinfo=timezone.utc)
                
                updated_at = data.get('updatedAt')
                if updated_at is None:
                    updated_at = datetime.now(timezone.utc)
                elif hasattr(updated_at, 'seconds'):  # Firestore Timestamp
                    updated_at = datetime.fromtimestamp(updated_at.seconds, tz=timezone.utc)
                elif isinstance(updated_at, datetime) and updated_at.tzinfo is None:
                    updated_at = updated_at.replace(tzinfo=timezone.utc)
                
                try:
                    transactions.append(Transaction(
                        transactionId=doc.id,
                        organizationId=data.get('organizationId', ''),
                        type=data.get('type', TransactionType.MANUAL_ADJUSTMENT),
                        amount=data.get('amount', 0),
                        credits=data.get('credits', 0),
                        description=data.get('description', ''),
                        stripePaymentIntentId=data.get('stripePaymentIntentId'),
                        stripeInvoiceId=data.get('stripeInvoiceId'),
                        stripeInvoiceUrl=data.get('stripeInvoiceUrl'),  # Hosted invoice URL
                        stripeCheckoutSessionId=data.get('stripeCheckoutSessionId'),
                        reportId=data.get('reportId'),
                        projectName=data.get('projectName'),
                        status=data.get('status', TransactionStatus.COMPLETED),
                        createdAt=created_at,
                        updatedAt=updated_at
                    ))
                except ValidationError as e:
                    # A document written by a newer deployment (an unknown `type`, say)
                    # used to raise here and 500 the whole list. Skip the one row.
                    logger.warning(f"Skipping unreadable transaction {doc.id}: {e}")
                    continue
            
            # Apply additional filters in-memory (avoids composite index)
            if status:
                status_value = status.value if isinstance(status, TransactionStatus) else status
                transactions = [t for t in transactions if t.status == status_value or t.status == status]
            
            if start_date:
                transactions = [t for t in transactions if t.createdAt >= start_date]
            
            if end_date:
                transactions = [t for t in transactions if t.createdAt <= end_date]
            
            # If we filtered by type via query but also have org_id, filter org_id in-memory
            if org_id and transaction_type:
                transactions = [t for t in transactions if t.organizationId == org_id]
            
            # Sort by createdAt descending if we didn't use order_by in query
            if org_id:
                transactions.sort(key=lambda t: t.createdAt, reverse=True)
            
            # Apply limit after sorting
            if org_id:
                transactions = transactions[:limit]
            
            return transactions
            
        except Exception as e:
            logger.error(f"Error getting transactions: {str(e)}")
            raise
    
    async def get_transactions_with_org_names(
        self,
        org_id: Optional[str] = None,
        transaction_type: Optional[str] = None,
        limit: int = 100
    ) -> List[TransactionResponse]:
        """Get transactions with organization names populated"""
        try:
            transactions = await self.get_transactions(
                org_id=org_id,
                transaction_type=TransactionType(transaction_type) if transaction_type else None,
                limit=limit
            )
            
            # Get unique org IDs
            org_ids = list(set(t.organizationId for t in transactions))
            
            # Fetch org names
            org_names = {}
            for oid in org_ids:
                org_doc = self.db.collection('organizations').document(oid).get()
                if org_doc.exists:
                    org_names[oid] = org_doc.to_dict().get('name', 'Unknown')
                else:
                    org_names[oid] = 'Unknown'
            
            # Build response
            return [
                TransactionResponse(
                    transactionId=t.transactionId,
                    organizationId=t.organizationId,
                    organizationName=org_names.get(t.organizationId, 'Unknown'),
                    type=t.type,
                    amount=t.amount,
                    credits=t.credits,
                    description=t.description,
                    stripePaymentIntentId=t.stripePaymentIntentId,
                    stripeInvoiceId=t.stripeInvoiceId,
                    stripeInvoiceUrl=t.stripeInvoiceUrl,
                    reportId=t.reportId,
                    projectName=t.projectName,
                    status=t.status,
                    createdAt=t.createdAt
                )
                for t in transactions
            ]
            
        except Exception as e:
            logger.error(f"Error getting transactions with org names: {str(e)}")
            raise
    
    async def find_by_stripe_session(
        self, 
        session_id: str
    ) -> Optional[Transaction]:
        """Find transaction by Stripe checkout session ID"""
        try:
            docs = self.collection.where(
                'stripeCheckoutSessionId', '==', session_id
            ).limit(1).stream()
            
            for doc in docs:
                data = doc.to_dict()
                return Transaction(
                    transactionId=doc.id,
                    organizationId=data.get('organizationId', ''),
                    type=data.get('type', TransactionType.MANUAL_ADJUSTMENT),
                    amount=data.get('amount', 0),
                    credits=data.get('credits', 0),
                    description=data.get('description', ''),
                    stripePaymentIntentId=data.get('stripePaymentIntentId'),
                    stripeInvoiceId=data.get('stripeInvoiceId'),
                    stripeCheckoutSessionId=data.get('stripeCheckoutSessionId'),
                    reportId=data.get('reportId'),
                    projectName=data.get('projectName'),
                    status=data.get('status', TransactionStatus.COMPLETED),
                    createdAt=data.get('createdAt', datetime.now(timezone.utc)),
                    updatedAt=data.get('updatedAt', datetime.now(timezone.utc))
                )
            
            return None
            
        except Exception as e:
            logger.error(f"Error finding transaction by session {session_id}: {str(e)}")
            raise
    
    # ==================== Analytics ====================

    async def _get_completed_transactions_in_range(
        self,
        start_date: datetime,
        end_date: datetime
    ) -> List[Transaction]:
        """Fetch completed transactions in the given date range."""
        docs = self.collection.where('createdAt', '>=', start_date).where('createdAt', '<=', end_date).stream()
        transactions: List[Transaction] = []

        for doc in docs:
            data = doc.to_dict()
            status = data.get('status', TransactionStatus.COMPLETED)
            if status not in (TransactionStatus.COMPLETED, 'completed'):
                continue

            created_at = data.get('createdAt')
            if created_at is None:
                created_at = datetime.now(timezone.utc)
            elif hasattr(created_at, 'seconds'):
                created_at = datetime.fromtimestamp(created_at.seconds, tz=timezone.utc)
            elif isinstance(created_at, datetime) and created_at.tzinfo is None:
                created_at = created_at.replace(tzinfo=timezone.utc)

            updated_at = data.get('updatedAt')
            if updated_at is None:
                updated_at = datetime.now(timezone.utc)
            elif hasattr(updated_at, 'seconds'):
                updated_at = datetime.fromtimestamp(updated_at.seconds, tz=timezone.utc)
            elif isinstance(updated_at, datetime) and updated_at.tzinfo is None:
                updated_at = updated_at.replace(tzinfo=timezone.utc)

            transactions.append(Transaction(
                transactionId=doc.id,
                organizationId=data.get('organizationId', ''),
                type=data.get('type', TransactionType.MANUAL_ADJUSTMENT),
                amount=data.get('amount', 0),
                credits=data.get('credits', 0),
                description=data.get('description', ''),
                stripePaymentIntentId=data.get('stripePaymentIntentId'),
                stripeInvoiceId=data.get('stripeInvoiceId'),
                stripeCheckoutSessionId=data.get('stripeCheckoutSessionId'),
                reportId=data.get('reportId'),
                projectName=data.get('projectName'),
                status=status,
                createdAt=created_at,
                updatedAt=updated_at
            ))

        return transactions
    
    async def get_revenue_summary(
        self,
        start_date: Optional[datetime] = None,
        end_date: Optional[datetime] = None
    ) -> Dict[str, Any]:
        """
        Get revenue summary for a date range.
        Default is last 30 days.
        Note: Fetches all transactions and filters in-memory to avoid Firestore composite index requirement.
        """
        try:
            if not start_date:
                start_date = datetime.now(timezone.utc) - timedelta(days=30)
            if not end_date:
                end_date = datetime.now(timezone.utc)
            
            # Ensure dates are timezone-aware
            if start_date.tzinfo is None:
                start_date = start_date.replace(tzinfo=timezone.utc)
            if end_date.tzinfo is None:
                end_date = end_date.replace(tzinfo=timezone.utc)
            
            transactions = await self._get_completed_transactions_in_range(start_date, end_date)
            
            # Calculate totals by type
            subscription_revenue = 0
            report_revenue = 0
            topup_revenue = 0
            total_credits_used = 0
            total_credits_added = 0
            
            for t in transactions:
                if t.type == TransactionType.SUBSCRIPTION or t.type == 'subscription':
                    subscription_revenue += t.amount
                    total_credits_added += t.credits
                elif t.type == TransactionType.REPORT_PURCHASE or t.type == 'report_purchase':
                    report_revenue += t.amount
                elif t.type == TransactionType.CREDIT_TOPUP or t.type == 'credit_topup':
                    topup_revenue += t.amount
                    total_credits_added += t.credits
                elif t.type == TransactionType.CREDIT_DEDUCTION or t.type == 'credit_deduction':
                    total_credits_used += abs(t.credits)
            
            return {
                'period': {
                    'start': start_date.isoformat(),
                    'end': end_date.isoformat()
                },
                'revenue': {
                    'total': subscription_revenue + report_revenue + topup_revenue,
                    'subscription': subscription_revenue,
                    'report_purchases': report_revenue,
                    'credit_topups': topup_revenue
                },
                'credits': {
                    'added': total_credits_added,
                    'used': total_credits_used
                },
                'transaction_count': len(transactions)
            }
            
        except Exception as e:
            logger.error(f"Error getting revenue summary: {str(e)}")
            raise

    async def get_top_organizations_by_revenue(
        self,
        start_date: datetime,
        end_date: datetime,
        top_n: int = 5
    ) -> List[Dict[str, Any]]:
        """Return top organizations by completed revenue for the period."""
        transactions = await self._get_completed_transactions_in_range(start_date, end_date)
        revenue_by_org: Dict[str, float] = {}

        for t in transactions:
            if t.amount <= 0 or not t.organizationId:
                continue
            revenue_by_org[t.organizationId] = revenue_by_org.get(t.organizationId, 0) + t.amount

        if not revenue_by_org:
            return []

        org_ids = list(revenue_by_org.keys())
        org_refs = [self.db.collection('organizations').document(org_id) for org_id in org_ids]
        org_docs = list(self.db.get_all(org_refs))
        org_names = {doc.id: (doc.to_dict() or {}).get('name', 'Unknown') for doc in org_docs if doc.exists}

        ranked = sorted(revenue_by_org.items(), key=lambda x: x[1], reverse=True)[:top_n]
        return [
            {
                'organizationId': org_id,
                'organizationName': org_names.get(org_id, 'Unknown'),
                'revenue': revenue
            }
            for org_id, revenue in ranked
        ]

    async def get_subscription_health_metrics(self) -> Dict[str, Any]:
        """Subscription health metrics: active, ending soon, cancelled, churn rate."""
        subs_docs = self.db.collection('subscriptions').stream()
        active_count = 0
        cancelled_count = 0
        cancel_at_period_end_count = 0
        ending_in_30_days_count = 0
        now = datetime.now(timezone.utc)
        soon_cutoff = now + timedelta(days=30)

        for doc in subs_docs:
            data = doc.to_dict()
            status = (data.get('billingStatus') or '').lower()
            if status == 'active':
                active_count += 1
            if status == 'cancelled':
                cancelled_count += 1

            if data.get('cancelAtPeriodEnd') is True:
                cancel_at_period_end_count += 1
                current_period_end = data.get('currentPeriodEnd')
                if hasattr(current_period_end, 'seconds'):
                    period_end_dt = datetime.fromtimestamp(current_period_end.seconds, tz=timezone.utc)
                elif isinstance(current_period_end, datetime):
                    period_end_dt = current_period_end if current_period_end.tzinfo else current_period_end.replace(tzinfo=timezone.utc)
                else:
                    period_end_dt = None
                if period_end_dt and now <= period_end_dt <= soon_cutoff:
                    ending_in_30_days_count += 1

        churn_denominator = active_count + cancelled_count
        churn_rate = (cancelled_count / churn_denominator * 100) if churn_denominator > 0 else 0.0

        return {
            'active_subscriptions': active_count,
            'cancelled_subscriptions': cancelled_count,
            'cancel_at_period_end_count': cancel_at_period_end_count,
            'ending_in_30_days_count': ending_in_30_days_count,
            'churn_rate_percent': round(churn_rate, 2),
        }
    
    async def get_monthly_recurring_revenue(self) -> Dict[str, Any]:
        """Calculate MRR from active subscriptions"""
        try:
            # Get all active subscriptions
            subs = self.db.collection('subscriptions').where(
                'billingStatus', '==', 'active'
            ).stream()
            
            mrr = 0
            pro_count = 0
            premium_count = 0
            enterprise_count = 0
            
            for sub in subs:
                data = sub.to_dict()
                plan_type = (data.get('planType', 'basic') or 'basic').lower()
                price = data.get('price', 0)  # Price in cents
                
                if plan_type == 'pro':
                    pro_count += 1
                    mrr += price / 12  # Annual to monthly
                elif plan_type == 'premium':
                    premium_count += 1
                    mrr += price / 12  # Annual to monthly
                elif plan_type == 'enterprise':
                    enterprise_count += 1
                    custom_price = data.get('customPrice', 0)
                    mrr += custom_price / 12 if custom_price else 0
            
            return {
                'mrr': mrr / 100,  # Convert cents to dollars
                'arr': mrr * 12 / 100,  # Annual recurring revenue
                'subscriptions': {
                    'pro': pro_count,
                    'premium': premium_count,
                    'enterprise': enterprise_count,
                    'total': pro_count + premium_count + enterprise_count
                }
            }
            
        except Exception as e:
            logger.error(f"Error calculating MRR: {str(e)}")
            raise
    
    async def get_organization_transaction_summary(
        self, 
        org_id: str
    ) -> Dict[str, Any]:
        """Get transaction summary for a specific organization"""
        try:
            transactions = await self.get_transactions(org_id=org_id, limit=1000)
            
            total_spent = 0
            total_credits_purchased = 0
            total_credits_used = 0
            reports_purchased = 0
            
            for t in transactions:
                if t.status == TransactionStatus.COMPLETED or t.status == 'completed':
                    total_spent += t.amount
                    
                    if t.credits > 0:
                        total_credits_purchased += t.credits
                    elif t.credits < 0:
                        total_credits_used += abs(t.credits)
                    
                    if t.type == TransactionType.REPORT_PURCHASE or t.type == 'report_purchase':
                        reports_purchased += 1
            
            return {
                'organization_id': org_id,
                'total_spent': total_spent,
                'total_credits_purchased': total_credits_purchased,
                'total_credits_used': total_credits_used,
                'reports_purchased': reports_purchased,
                'transaction_count': len(transactions)
            }
            
        except Exception as e:
            logger.error(f"Error getting org transaction summary: {str(e)}")
            raise


# Singleton instance
transaction_service = TransactionService()

