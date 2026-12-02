"""Resolves which layer packs an organization holds, and gates layers on that.

Reads sit on the hot path for the GeoServer auth check, so plan type and pack
ownership are cached per organization for a short window.
"""
from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

from firebase_admin import firestore

from app.core import layer_packs as lp

logger = logging.getLogger(__name__)

ACCESS_CACHE_TTL_SECONDS = 60
WALLETS_COLLECTION = "wallets"


def _as_utc(value: Any) -> Optional[datetime]:
    """Firestore hands back datetimes, Timestamps or ISO strings depending on the path."""
    if value is None:
        return None
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    if hasattr(value, "seconds"):
        return datetime.fromtimestamp(value.seconds, tz=timezone.utc)
    if isinstance(value, str):
        try:
            parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError:
            return None
        return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)
    return None


class LayerPackService:
    def __init__(self, db=None):
        self._db = db
        self._access_cache: Dict[str, Tuple[datetime, Dict[str, Any]]] = {}

    def _client(self):
        return self._db if self._db is not None else firestore.client()

    def invalidate(self, org_id: Optional[str] = None) -> None:
        if org_id:
            self._access_cache.pop(org_id, None)
        else:
            self._access_cache.clear()

    # ---------------------------------------------------------------- reads

    def _plan_type_for_org(self, org_id: str) -> str:
        db = self._client()
        org_snap = db.collection("organizations").document(org_id).get()
        if not getattr(org_snap, "exists", False):
            return "basic"
        sub_id = (org_snap.to_dict() or {}).get("subscriptionId")
        if not sub_id:
            return "basic"
        sub_snap = db.collection("subscriptions").document(sub_id).get()
        if not getattr(sub_snap, "exists", False):
            return "basic"
        return str((sub_snap.to_dict() or {}).get("planType") or "basic").lower()

    def _owned_packs(self, org_id: str, now: datetime) -> List[str]:
        """Pack IDs this org currently holds, newest Stripe state as stored on the wallet."""
        snap = self._client().collection(WALLETS_COLLECTION).document(org_id).get()
        if not getattr(snap, "exists", False):
            return []
        packs = (snap.to_dict() or {}).get("layerPacks") or {}
        owned = []
        for pack_id, record in packs.items():
            if pack_id not in lp.PAID_PACKS or not isinstance(record, dict):
                continue
            if str(record.get("status") or "").lower() != "active":
                continue
            # A cancelled-at-period-end pack stays usable until the period actually ends.
            period_end = _as_utc(record.get("currentPeriodEnd"))
            if period_end and period_end < now:
                continue
            owned.append(pack_id)
        return sorted(owned)

    def get_access(
        self,
        *,
        organization_id: Optional[str],
        now: Optional[datetime] = None,
        use_cache: bool = True,
    ) -> Dict[str, Any]:
        """Plan type, owned packs and whether gating currently applies."""
        moment = now or datetime.now(timezone.utc)

        if not organization_id:
            return {
                "organizationId": None,
                "planType": "basic",
                "ownedPacks": [],
                "isGated": True,
                "enforcementActive": lp.is_enforcement_active(moment),
            }

        if use_cache and organization_id in self._access_cache:
            cached_at, cached = self._access_cache[organization_id]
            if (moment - cached_at).total_seconds() < ACCESS_CACHE_TTL_SECONDS:
                # Only the time-dependent flag is recomputed.
                return {**cached, "enforcementActive": lp.is_enforcement_active(moment)}

        plan_type = self._plan_type_for_org(organization_id)
        is_gated = lp.is_gated_plan(plan_type)
        access = {
            "organizationId": organization_id,
            "planType": plan_type,
            "ownedPacks": self._owned_packs(organization_id, moment) if is_gated else [],
            "isGated": is_gated,
        }
        self._access_cache[organization_id] = (moment, access)
        return {**access, "enforcementActive": lp.is_enforcement_active(moment)}

    # ------------------------------------------------------------ decisions

    def _denied(
        self, organization_id: Optional[str], needed: set, now: Optional[datetime]
    ) -> List[str]:
        if not needed:
            return []
        access = self.get_access(organization_id=organization_id, now=now)
        if not access["isGated"] or not access["enforcementActive"]:
            return []
        return sorted(needed - set(access["ownedPacks"]))

    def denied_packs_for_geoserver_layers(
        self,
        *,
        organization_id: Optional[str],
        layer_names: List[str],
        now: Optional[datetime] = None,
    ) -> List[str]:
        """Packs the caller would need for these layers but does not hold.

        Empty means the request is allowed. Layers that are free, or not in the
        GeoServer map at all, never deny: a newly added layer is open by default.
        """
        needed = {
            pack
            for name in layer_names
            if (pack := lp.pack_for_geoserver_layer(name)) is not None
        }
        return self._denied(organization_id, needed, now)

    def denied_packs_for_layer_keys(
        self,
        *,
        organization_id: Optional[str],
        layer_keys: List[str],
        now: Optional[datetime] = None,
    ) -> List[str]:
        """Same decision for layers served outside GeoServer, keyed by map-panel key."""
        needed = {
            pack
            for key in layer_keys
            if (pack := lp.pack_for_layer_key(key)) is not None and pack != lp.FREE_PACK
        }
        return self._denied(organization_id, needed, now)

    # --------------------------------------------------------------- writes

    def save_pack(self, org_id: str, pack_id: str, record: Dict[str, Any]) -> None:
        """Write one pack entitlement onto the wallet. Called from Stripe webhooks."""
        if pack_id not in lp.PAID_PACKS:
            raise ValueError(f"Unknown layer pack: {pack_id}")

        payload = {**record, "packId": pack_id, "updatedAt": datetime.now(timezone.utc)}
        self._client().collection(WALLETS_COLLECTION).document(org_id).set(
            {"organizationId": org_id, "layerPacks": {pack_id: payload}},
            merge=True,
        )
        self.invalidate(org_id)
        logger.info(
            "Layer pack %s for org %s set to %s", pack_id, org_id, payload.get("status")
        )

    def set_pack_status(self, org_id: str, pack_id: str, status: str, **fields: Any) -> None:
        """Flip an existing pack's status (past_due, cancelled) without losing its record."""
        self.save_pack(org_id, pack_id, {"status": status, **fields})

    def find_pack_by_subscription(
        self, org_id: str, stripe_subscription_id: str
    ) -> Optional[str]:
        """Pack ID backed by a Stripe subscription, for webhooks that only carry the sub."""
        snap = self._client().collection(WALLETS_COLLECTION).document(org_id).get()
        if not getattr(snap, "exists", False):
            return None
        packs = (snap.to_dict() or {}).get("layerPacks") or {}
        for pack_id, record in packs.items():
            if isinstance(record, dict) and record.get("stripeSubscriptionId") == stripe_subscription_id:
                return pack_id
        return None

    @staticmethod
    def commitment_end(start: datetime, billing_option: str) -> Optional[datetime]:
        """Earliest cancellation date, for the 12-month commitment option only."""
        if billing_option != lp.MONTHLY_COMMITMENT:
            return None
        return start + timedelta(days=365)


layer_pack_service = LayerPackService()
