"""Layer pack catalog and the caller's own pack entitlements.

Prices live on the server so the map modal, the packs page and Stripe checkout can
never quote different numbers.
"""
from typing import Any, Dict, List

from fastapi import APIRouter, Depends

from app.core import layer_packs as lp
from app.core.auth import get_current_user
from app.models.user import User
from app.services.layer_pack_service import layer_pack_service

router = APIRouter()


def _prices_for(pack_id: str) -> List[Dict[str, Any]]:
    prices = []
    for option in lp.BILLING_OPTIONS:
        amount = lp.pack_price_cents(pack_id, option)
        if amount is None:
            continue
        price: Dict[str, Any] = {
            "billingOption": option,
            "label": lp.BILLING_OPTION_LABELS[option],
            "amountCents": amount,
            "interval": lp.BILLING_OPTION_INTERVALS[option],
        }
        if option == lp.MONTHLY_COMMITMENT:
            price["commitmentMonths"] = lp.COMMITMENT_MONTHS
        prices.append(price)
    return prices


def _catalog(owned: List[str]) -> List[Dict[str, Any]]:
    packs = []
    for pack_id in lp.PAID_PACKS:
        packs.append(
            {
                "packId": pack_id,
                "groupId": lp.PACK_GROUP_IDS[pack_id],
                "name": lp.PACK_NAMES[pack_id],
                "layerCount": lp.PACK_LAYER_COUNTS[pack_id],
                "layerKeys": list(lp.PACK_LAYER_KEYS[pack_id]),
                "owned": pack_id in owned,
                "prices": _prices_for(pack_id),
            }
        )
    return packs


@router.get("/me")
async def get_my_layer_packs(current_user: User = Depends(get_current_user)):
    """What this organization can see today, and what the packs cost."""
    access = layer_pack_service.get_access(organization_id=current_user.organizationId)
    owned = access["ownedPacks"]

    return {
        "planType": access["planType"],
        "isGated": access["isGated"],
        "enforcementActive": access["enforcementActive"],
        "enforcementStart": lp.ENFORCEMENT_START.isoformat(),
        "ownedPacks": owned,
        "freeLayerKeys": list(lp.PACK_LAYER_KEYS[lp.FREE_PACK]),
        "packs": _catalog(owned),
    }
