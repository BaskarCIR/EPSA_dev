from firebase_admin import firestore
from datetime import datetime
from typing import Optional, Tuple, List
import logging

from app.models.wallet import (
    Wallet, WalletCreate, WalletUpdate,
    Transaction, TransactionCreate, TransactionType, TransactionStatus
)

logger = logging.getLogger(__name__)


def upgrade_credits_net(ledger: Optional[dict], period_start: int) -> int:
    """
    Upgrade credits an org still holds from plan switches in this billing period.
    The ledger is the subscription's `upgradeCredits` map: {periodStart, net}; a
    ledger from an earlier period counts as nothing.
    """
    ledger = ledger or {}
    if ledger.get("periodStart") != period_start:
        return 0
    return max(0, int(ledger.get("net") or 0))


def upgrade_credits_to_grant(ledger: Optional[dict], period_start: int, delta: int) -> int:
    """An upgrade tops the period's net up to `delta`, never past it."""
    return max(0, delta - upgrade_credits_net(ledger, period_start))


class WalletService:
    """Service for managing organization credit wallets"""
    
    COLLECTION_NAME = "wallets"
    # One doc per paid event whose credits were granted (e.g. "checkout_<session id>"),
    # written in the same transaction as the grant so webhook and verify-session
    # cannot both credit the same payment.
    GRANT_MARKERS = "creditGrants"
    
    def __init__(self):
        self.db = firestore.client()
        self.collection = self.db.collection(self.COLLECTION_NAME)
    
    @staticmethod
    def _new_wallet_data(org_id: str, now: datetime) -> dict:
        return {
            'organizationId': org_id,
            'credits': 0,
            'totalCreditsEarned': 0,
            'totalCreditsUsed': 0,
            'lastTopUp': None,
            'createdAt': now,
            'updatedAt': now
        }

    @staticmethod
    def _to_wallet(org_id: str, data: dict) -> Wallet:
        return Wallet(
            walletId=org_id,
            organizationId=data.get('organizationId', org_id),
            credits=data.get('credits', 0),
            totalCreditsEarned=data.get('totalCreditsEarned', 0),
            totalCreditsUsed=data.get('totalCreditsUsed', 0),
            lastTopUp=data.get('lastTopUp'),
            layerPacks=data.get('layerPacks') or {},
            createdAt=data.get('createdAt', datetime.utcnow()),
            updatedAt=data.get('updatedAt', datetime.utcnow())
        )

    def _in_transaction(self, org_id: str, change, *other_refs):
        """
        Run change(transaction, wallet_ref, data, *other_data) inside a Firestore
        transaction on the org's wallet and any `other_refs`; each data is None when that
        document does not exist. Every document is read before change writes anything,
        and Firestore retries the function when one changed underneath it, so checks and
        writes always see the same state. change must only write through `transaction`.
        """
        wallet_ref = self.collection.document(org_id)

        @firestore.transactional
        def _run(transaction):
            datas = []
            for ref in (wallet_ref, *other_refs):
                snap = ref.get(transaction=transaction)
                datas.append(snap.to_dict() if snap.exists else None)
            return change(transaction, wallet_ref, *datas)

        return _run(self.db.transaction())

    def _grant_marker_ref(self, grant_key: str):
        return self.db.collection(self.GRANT_MARKERS).document(grant_key)

    async def get_or_create_wallet(self, org_id: str) -> Wallet:
        """
        Get existing wallet for organization or create a new one.
        Returns the wallet object.
        """
        try:
            wallet = await self.get_wallet(org_id)
            if wallet:
                return wallet

            # Create in a transaction so a concurrent grant that creates it first is kept.
            def change(transaction, wallet_ref, data):
                if data is not None:
                    return data, False
                data = self._new_wallet_data(org_id, datetime.utcnow())
                transaction.set(wallet_ref, data)
                return data, True

            data, created = self._in_transaction(org_id, change)
            if created:
                logger.info(f"Created new wallet for org {org_id}")
            return self._to_wallet(org_id, data)

        except Exception as e:
            logger.error(f"Error getting/creating wallet for org {org_id}: {str(e)}")
            raise
    
    async def get_wallet(self, org_id: str) -> Optional[Wallet]:
        """Get wallet by organization ID"""
        try:
            wallet_ref = self.collection.document(org_id)
            wallet_doc = wallet_ref.get()
            
            if not wallet_doc.exists:
                return None
            
            data = wallet_doc.to_dict()
            return Wallet(
                walletId=wallet_doc.id,
                organizationId=data.get('organizationId', org_id),
                credits=data.get('credits', 0),
                totalCreditsEarned=data.get('totalCreditsEarned', 0),
                totalCreditsUsed=data.get('totalCreditsUsed', 0),
                lastTopUp=data.get('lastTopUp'),
                layerPacks=data.get('layerPacks') or {},
                createdAt=data.get('createdAt', datetime.utcnow()),
                updatedAt=data.get('updatedAt', datetime.utcnow())
            )
            
        except Exception as e:
            logger.error(f"Error getting wallet for org {org_id}: {str(e)}")
            raise
    
    async def get_balance(self, org_id: str) -> int:
        """Get current credit balance for organization"""
        wallet = await self.get_wallet(org_id)
        return wallet.credits if wallet else 0
    
    async def add_credits(
        self,
        org_id: str,
        credits: int,
        reason: str,
        stripe_payment_id: Optional[str] = None,
        stripe_invoice_id: Optional[str] = None,
        grant_key: Optional[str] = None,
    ) -> Wallet:
        """
        Add credits to organization wallet, creating it if needed.
        Used after successful payment (subscription, top-up) or manual adjustment.
        With grant_key, credits are added at most once per key: the marker doc and the
        balance commit together, and a key already granted leaves the wallet untouched.
        """
        try:
            other_refs = (self._grant_marker_ref(grant_key),) if grant_key else ()

            def change(transaction, wallet_ref, data, marker=None):
                now = datetime.utcnow()
                base = data if data is not None else self._new_wallet_data(org_id, now)
                if marker is not None:
                    return base, False
                updates = {
                    'credits': base.get('credits', 0) + credits,
                    'totalCreditsEarned': base.get('totalCreditsEarned', 0) + credits,
                    'lastTopUp': now,
                    'updatedAt': now
                }
                if data is None:
                    transaction.set(wallet_ref, {**base, **updates})
                else:
                    transaction.update(wallet_ref, updates)
                if grant_key:
                    transaction.set(other_refs[0], {
                        'organizationId': org_id,
                        'credits': credits,
                        'reason': reason,
                        'createdAt': now,
                    })
                return {**base, **updates}, True

            data, granted = self._in_transaction(org_id, change, *other_refs)
            if granted:
                logger.info(f"Added {credits} credits to org {org_id}. New balance: {data['credits']}")
            else:
                logger.info(f"Credits for {grant_key} already granted to org {org_id}; skipping")
            return self._to_wallet(org_id, data)

        except Exception as e:
            logger.error(f"Error adding credits to org {org_id}: {str(e)}")
            raise

    async def grant_upgrade_credits(
        self, org_id: str, subscription_id: str, period_start: int, delta: int, reason: str
    ) -> int:
        """
        Plan upgrade: top this billing period's upgrade credits up to `delta`.
        The subscription's upgradeCredits ledger and the wallet commit in one transaction.
        Returns the credits added.
        """
        sub_ref = self.db.collection('subscriptions').document(subscription_id)

        def change(transaction, wallet_ref, data, sub_data):
            ledger = (sub_data or {}).get('upgradeCredits')
            grant = upgrade_credits_to_grant(ledger, period_start, delta)
            if grant <= 0:
                return 0
            now = datetime.utcnow()
            base = data if data is not None else self._new_wallet_data(org_id, now)
            updates = {
                'credits': base.get('credits', 0) + grant,
                'totalCreditsEarned': base.get('totalCreditsEarned', 0) + grant,
                'updatedAt': now
            }
            if data is None:
                transaction.set(wallet_ref, {**base, **updates})
            else:
                transaction.update(wallet_ref, updates)
            transaction.update(sub_ref, {'upgradeCredits': {
                'periodStart': period_start,
                'net': upgrade_credits_net(ledger, period_start) + grant,
            }})
            return grant

        grant = self._in_transaction(org_id, change, sub_ref)
        logger.info(f"{reason}: granted {grant} upgrade credits to org {org_id}")
        return grant

    async def reclaim_upgrade_credits(
        self, org_id: str, subscription_id: str, period_start: int, reason: str
    ) -> Tuple[int, int]:
        """
        Plan downgrade: take back this period's upgrade credits, never below a zero
        balance. Whatever cannot be taken (already spent) stays on the ledger so a later
        upgrade in the period does not grant it again. Ledger and wallet commit together.
        Returns (taken, owed).
        """
        sub_ref = self.db.collection('subscriptions').document(subscription_id)

        def change(transaction, wallet_ref, data, sub_data):
            owed = upgrade_credits_net((sub_data or {}).get('upgradeCredits'), period_start)
            balance = (data or {}).get('credits', 0)
            taken = min(owed, balance)
            if taken <= 0:
                return 0, owed
            transaction.update(wallet_ref, {
                'credits': balance - taken,
                'totalCreditsEarned': max(0, data.get('totalCreditsEarned', 0) - taken),
                'updatedAt': datetime.utcnow()
            })
            transaction.update(sub_ref, {'upgradeCredits': {'periodStart': period_start, 'net': owed - taken}})
            return taken, owed

        taken, owed = self._in_transaction(org_id, change, sub_ref)
        if owed:
            logger.info(f"{reason}: reclaimed {taken} of {owed} upgrade credits from org {org_id}")
        return taken, owed

    async def deduct_credit(
        self,
        org_id: str,
        report_id: str,
        project_name: Optional[str] = None,
        report_job_id: Optional[str] = None,
    ) -> Tuple[bool, str, Optional[Transaction]]:
        """
        Deduct 1 credit from organization wallet for report generation.
        report_job_id tags the deduction so a failed or cancelled report can be refunded once.
        The balance check, the deduction and its transaction record commit together.
        Returns (success, message, transaction).
        """
        try:
            from app.services.transaction_service import transaction_service

            record_ref, record = transaction_service.new_record(
                TransactionCreate(
                    organizationId=org_id,
                    type=TransactionType.CREDIT_DEDUCTION,
                    amount=0,  # No money charged
                    credits=-1,  # 1 credit deducted
                    description=f"Report generated: {project_name or report_id}",
                    reportId=report_id,
                    reportJobId=report_job_id,
                    projectName=project_name,
                    status=TransactionStatus.COMPLETED
                )
            )

            def change(transaction, wallet_ref, data):
                if data is None:
                    return False, "Wallet not found for organization"
                balance = data.get('credits', 0)
                if balance <= 0:
                    return False, "Insufficient credits. Please top up your account."
                transaction.update(wallet_ref, {
                    'credits': balance - 1,
                    'totalCreditsUsed': data.get('totalCreditsUsed', 0) + 1,
                    'updatedAt': datetime.utcnow()
                })
                transaction.set(record_ref, record)
                return True, f"Credit deducted successfully. Remaining: {balance - 1}"

            success, message = self._in_transaction(org_id, change)
            if not success:
                return False, message, None

            logger.info(f"Deducted 1 credit from org {org_id} for report {report_id}. {message}")
            return True, message, transaction_service.to_transaction(record)

        except Exception as e:
            logger.error(f"Error deducting credit from org {org_id}: {str(e)}")
            raise
    
    async def refund_report_credit(self, org_id: str, report_id: str, report_job_id: str) -> bool:
        """Give back the credit deducted for a report job that failed or was cancelled.

        Idempotent per job: refunds only when a deduction tagged with this job exists and no refund
        for it does yet. Returns True when a credit was returned now.
        """
        from app.services.fb_db_service import DatabaseService
        from app.services.transaction_service import transaction_service

        def tagged(kind: TransactionType):
            return DatabaseService.query_documents(
                'transactions', [('reportJobId', '==', report_job_id), ('type', '==', kind.value)]
            )

        if not await tagged(TransactionType.CREDIT_DEDUCTION):
            return False  # nothing was charged against this job (Basic plan, or charged before job tagging)
        if await tagged(TransactionType.REFUND):
            return False  # refunded before refunds had a fixed record id

        # The refund record's id is fixed per job, and it commits with the wallet update,
        # so a cancel and a worker failure for the same job cannot both refund.
        record_ref, record = transaction_service.new_record(
            TransactionCreate(
                organizationId=org_id,
                type=TransactionType.REFUND,
                amount=0,
                credits=1,
                description="Refund: report could not be completed",
                reportId=report_id,
                reportJobId=report_job_id,
                status=TransactionStatus.COMPLETED,
            ),
            doc_id=f"refund_{report_job_id}",
        )

        def change(transaction, wallet_ref, data, existing_refund):
            if data is None or existing_refund is not None:
                return False
            transaction.update(wallet_ref, {
                'credits': data.get('credits', 0) + 1,
                'totalCreditsUsed': max(0, data.get('totalCreditsUsed', 0) - 1),
                'updatedAt': datetime.utcnow(),
            })
            transaction.set(record_ref, record)
            return True

        if not self._in_transaction(org_id, change, record_ref):
            return False
        logger.info(f"Refunded 1 credit to org {org_id} for report job {report_job_id}")
        return True

    async def can_generate_report(
        self, 
        org_id: str, 
        plan_type: str
    ) -> Tuple[bool, str, dict]:
        """
        Check if organization can generate a report.
        Returns (can_generate, message, info).
        
        For Basic plan: Always returns False (requires payment)
        For Pro/Enterprise: Checks credit balance
        """
        from app.models.subscription import PlanType
        
        if plan_type == PlanType.BASIC:
            return False, "Payment required for report generation", {
                'requires_payment': True,
                'payment_amount': 999,
                'plan_type': plan_type
            }
        
        # Premium or Enterprise - check credits
        wallet = await self.get_or_create_wallet(org_id)
        
        if wallet.credits > 0:
            return True, f"Credit available. Balance: {wallet.credits}", {
                'requires_payment': False,
                'credits_remaining': wallet.credits,
                'plan_type': plan_type
            }
        else:
            return False, "Insufficient credits. Please top up your account.", {
                'requires_payment': True,
                'requires_topup': True,
                'credits_remaining': 0,
                'plan_type': plan_type
            }
    
    async def set_credits(
        self,
        org_id: str,
        credits: int,
        reason: str = "Manual adjustment"
    ) -> Wallet:
        """
        Set credits to a specific value (admin function).
        Use with caution - primarily for initial Enterprise setup.
        """
        try:
            def change(transaction, wallet_ref, data):
                now = datetime.utcnow()
                base = data if data is not None else self._new_wallet_data(org_id, now)
                # Calculate difference for tracking
                difference = credits - base.get('credits', 0)
                updates = {
                    'credits': credits,
                    'totalCreditsEarned': base.get('totalCreditsEarned', 0) + max(0, difference),
                    'updatedAt': now
                }
                if data is None:
                    transaction.set(wallet_ref, {**base, **updates})
                else:
                    transaction.update(wallet_ref, updates)
                return {**base, **updates}

            data = self._in_transaction(org_id, change)
            logger.info(f"Set credits for org {org_id} to {credits}. Reason: {reason}")
            return self._to_wallet(org_id, data)

        except Exception as e:
            logger.error(f"Error setting credits for org {org_id}: {str(e)}")
            raise
    
    async def list_wallets(self, limit: int = 100) -> List[Wallet]:
        """List all wallets (admin function)"""
        try:
            docs = self.collection.limit(limit).stream()
            wallets = []
            
            for doc in docs:
                data = doc.to_dict()
                wallets.append(Wallet(
                    walletId=doc.id,
                    organizationId=data.get('organizationId', doc.id),
                    credits=data.get('credits', 0),
                    totalCreditsEarned=data.get('totalCreditsEarned', 0),
                    totalCreditsUsed=data.get('totalCreditsUsed', 0),
                    lastTopUp=data.get('lastTopUp'),
                    layerPacks=data.get('layerPacks') or {},
                    createdAt=data.get('createdAt', datetime.utcnow()),
                    updatedAt=data.get('updatedAt', datetime.utcnow())
                ))
            
            return wallets
            
        except Exception as e:
            logger.error(f"Error listing wallets: {str(e)}")
            raise


# Singleton instance
wallet_service = WalletService()

