"""Parcel detail is Explorer-only, and the gate lives on the server.

The map can hide the APN and the Add to Project button, but a Basic org can call
these endpoints directly. The parcel layer itself stays free - only the detail
behind it, and the ReportAll lookup that costs a credit, are gated.
"""
from types import SimpleNamespace
from unittest.mock import patch

import pytest
from fastapi import HTTPException

from app.api.v1.endpoints.geoprocessing import _enforce_parcel_details
from app.core import layer_packs as lp

GET_ACCESS = "app.services.layer_pack_service.layer_pack_service.get_access"

USER = SimpleNamespace(organizationId="org1")


def _access(**overrides):
    base = {
        "organizationId": "org1",
        "planType": "basic",
        "ownedPacks": [],
        "isGated": True,
        "enforcementActive": True,
    }
    return {**base, **overrides}


class TestParcelDetailGate:
    def test_basic_without_explorer_is_refused(self):
        with patch(GET_ACCESS, return_value=_access()):
            with pytest.raises(HTTPException) as excinfo:
                _enforce_parcel_details(USER)

        assert excinfo.value.status_code == 403
        assert excinfo.value.detail["error"] == "layer_pack_required"
        assert excinfo.value.detail["requiredPacks"] == [lp.EXPLORER_PACK]

    def test_basic_with_explorer_is_allowed(self):
        with patch(GET_ACCESS, return_value=_access(ownedPacks=[lp.EXPLORER_PACK])):
            assert _enforce_parcel_details(USER) is None

    def test_another_pack_does_not_unlock_parcels(self):
        with patch(GET_ACCESS, return_value=_access(ownedPacks=[lp.INFRASTRUCTURE_PACK])):
            with pytest.raises(HTTPException):
                _enforce_parcel_details(USER)

    def test_paid_plans_are_untouched(self):
        with patch(GET_ACCESS, return_value=_access(planType="pro", isGated=False)):
            assert _enforce_parcel_details(USER) is None

    def test_nothing_is_gated_before_the_effective_date(self):
        with patch(GET_ACCESS, return_value=_access(enforcementActive=False)):
            assert _enforce_parcel_details(USER) is None


class TestGateRunsFirst:
    """Both halves of "Add to Project" must refuse before they do any work."""

    @pytest.mark.asyncio
    async def test_reportall_lookup_is_refused_before_it_calls_out(self):
        import app.api.v1.endpoints.geoprocessing as geo

        with patch(GET_ACCESS, return_value=_access()), patch("requests.get") as requests_get:
            with pytest.raises(HTTPException) as excinfo:
                await geo.get_secure_parcel_details("robust_1", current_user=USER, db=None)

        assert excinfo.value.status_code == 403
        # The credit-consuming ReportAll call never happened.
        requests_get.assert_not_called()

    @pytest.mark.asyncio
    async def test_exact_geometry_is_refused(self):
        import app.api.v1.endpoints.geoprocessing as geo

        with patch(GET_ACCESS, return_value=_access()):
            with pytest.raises(HTTPException) as excinfo:
                await geo.get_parcel_exact_geometry(123, current_user=USER)

        assert excinfo.value.status_code == 403
