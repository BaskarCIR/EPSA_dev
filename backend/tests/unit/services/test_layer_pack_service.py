from datetime import datetime, timedelta, timezone

from app.core import layer_packs as lp
from app.services.layer_pack_service import LayerPackService
from tests.unit.services.fake_firestore import FakeFirestore

# Relative to the catalog, so moving the go-live date does not break these.
AFTER = lp.ENFORCEMENT_START + timedelta(days=1)
BEFORE = lp.ENFORCEMENT_START - timedelta(days=1)


def _seed_org(db: FakeFirestore, plan="basic", org_id="org1"):
    db.collection("organizations").document(org_id).set({"subscriptionId": "sub1"})
    db.collection("subscriptions").document("sub1").set({"planType": plan})
    return org_id


def _active_pack(**overrides):
    return {
        "status": "active",
        "billingOption": lp.MONTHLY_FLEXIBLE,
        "currentPeriodEnd": AFTER + timedelta(days=15),
        **overrides,
    }


class TestAccessResolution:
    def test_basic_org_without_packs_is_gated(self):
        db = FakeFirestore()
        org = _seed_org(db)

        access = LayerPackService(db).get_access(organization_id=org, now=AFTER)

        assert access["planType"] == "basic"
        assert access["isGated"] is True
        assert access["enforcementActive"] is True
        assert access["ownedPacks"] == []

    def test_paid_plans_are_not_gated_and_report_no_packs(self):
        for plan in ("pro", "premium", "enterprise", "trial"):
            db = FakeFirestore()
            org = _seed_org(db, plan=plan)

            access = LayerPackService(db).get_access(organization_id=org, now=AFTER)

            assert access["isGated"] is False, plan
            assert access["ownedPacks"] == [], plan

    def test_org_without_subscription_reads_as_basic(self):
        db = FakeFirestore()
        db.collection("organizations").document("org1").set({})

        access = LayerPackService(db).get_access(organization_id="org1", now=AFTER)

        assert access["planType"] == "basic"
        assert access["isGated"] is True

    def test_missing_organization_id_is_gated(self):
        access = LayerPackService(FakeFirestore()).get_access(organization_id=None, now=AFTER)

        assert access["isGated"] is True
        assert access["ownedPacks"] == []


class TestOwnedPacks:
    def test_active_pack_is_owned(self):
        db = FakeFirestore()
        org = _seed_org(db)
        db.collection("wallets").document(org).set({"layerPacks": {"explorer": _active_pack()}})

        access = LayerPackService(db).get_access(organization_id=org, now=AFTER)

        assert access["ownedPacks"] == ["explorer"]

    def test_cancelled_pack_is_not_owned(self):
        db = FakeFirestore()
        org = _seed_org(db)
        db.collection("wallets").document(org).set(
            {"layerPacks": {"explorer": _active_pack(status="cancelled")}}
        )

        assert LayerPackService(db).get_access(organization_id=org, now=AFTER)["ownedPacks"] == []

    def test_pack_stays_usable_until_the_period_ends(self):
        db = FakeFirestore()
        org = _seed_org(db)
        db.collection("wallets").document(org).set(
            {
                "layerPacks": {
                    "explorer": _active_pack(
                        cancelAtPeriodEnd=True, currentPeriodEnd=AFTER + timedelta(days=3)
                    )
                }
            }
        )
        service = LayerPackService(db)

        assert service.get_access(organization_id=org, now=AFTER)["ownedPacks"] == ["explorer"]

        service.invalidate()
        lapsed = service.get_access(organization_id=org, now=AFTER + timedelta(days=4))
        assert lapsed["ownedPacks"] == []

    def test_unknown_pack_ids_are_ignored(self):
        db = FakeFirestore()
        org = _seed_org(db)
        db.collection("wallets").document(org).set(
            {"layerPacks": {"legacy_bundle": _active_pack()}}
        )

        assert LayerPackService(db).get_access(organization_id=org, now=AFTER)["ownedPacks"] == []


class TestGeoserverDecisions:
    def _service_for_basic_org(self, db, packs=None):
        org = _seed_org(db)
        if packs:
            db.collection("wallets").document(org).set({"layerPacks": packs})
        return LayerPackService(db), org

    def test_paid_layer_is_denied_without_its_pack(self):
        service, org = self._service_for_basic_org(FakeFirestore())

        denied = service.denied_packs_for_geoserver_layers(
            organization_id=org, layer_names=["epsa:wetland"], now=AFTER
        )

        assert denied == ["explorer"]

    def test_owning_the_pack_allows_the_layer(self):
        service, org = self._service_for_basic_org(
            FakeFirestore(), {"explorer": _active_pack()}
        )

        denied = service.denied_packs_for_geoserver_layers(
            organization_id=org, layer_names=["epsa:wetland"], now=AFTER
        )

        assert denied == []

    def test_mixed_request_reports_every_missing_pack(self):
        service, org = self._service_for_basic_org(
            FakeFirestore(), {"explorer": _active_pack()}
        )

        denied = service.denied_packs_for_geoserver_layers(
            organization_id=org,
            layer_names=["epsa:wetland", "epsa:us_powerplant", "epsa:csa_bess"],
            now=AFTER,
        )

        assert denied == ["infrastructure", "market_intelligence"]

    def test_free_and_unmapped_layers_never_deny(self):
        service, org = self._service_for_basic_org(FakeFirestore())

        denied = service.denied_packs_for_geoserver_layers(
            organization_id=org,
            layer_names=["epsa:state_boundary", "epsa:county_boundary", "epsa:brand_new_layer"],
            now=AFTER,
        )

        assert denied == []

    def test_nothing_is_denied_before_the_effective_date(self):
        service, org = self._service_for_basic_org(FakeFirestore())

        denied = service.denied_packs_for_geoserver_layers(
            organization_id=org, layer_names=["epsa:wetland"], now=BEFORE
        )

        assert denied == []

    def test_paid_plan_is_never_denied(self):
        db = FakeFirestore()
        org = _seed_org(db, plan="premium")

        denied = LayerPackService(db).denied_packs_for_geoserver_layers(
            organization_id=org, layer_names=["epsa:wetland", "epsa:csa_bess"], now=AFTER
        )

        assert denied == []


class TestWrites:
    def test_saving_a_second_pack_keeps_the_first(self):
        db = FakeFirestore()
        org = _seed_org(db)
        service = LayerPackService(db)

        service.save_pack(org, "explorer", _active_pack())
        service.save_pack(org, "infrastructure", _active_pack())

        assert service.get_access(organization_id=org, now=AFTER)["ownedPacks"] == [
            "explorer",
            "infrastructure",
        ]

    def test_save_invalidates_the_cache(self):
        db = FakeFirestore()
        org = _seed_org(db)
        service = LayerPackService(db)
        assert service.get_access(organization_id=org, now=AFTER)["ownedPacks"] == []

        service.save_pack(org, "explorer", _active_pack())

        assert service.get_access(organization_id=org, now=AFTER)["ownedPacks"] == ["explorer"]

    def test_status_change_preserves_the_stripe_reference(self):
        db = FakeFirestore()
        org = _seed_org(db)
        service = LayerPackService(db)
        service.save_pack(org, "explorer", _active_pack(stripeSubscriptionId="sub_abc"))

        service.set_pack_status(org, "explorer", "cancelled")

        record = db.collection("wallets").document(org).get().to_dict()["layerPacks"]["explorer"]
        assert record["status"] == "cancelled"
        assert record["stripeSubscriptionId"] == "sub_abc"

    def test_find_pack_by_subscription(self):
        db = FakeFirestore()
        org = _seed_org(db)
        service = LayerPackService(db)
        service.save_pack(org, "market_intelligence", _active_pack(stripeSubscriptionId="sub_xyz"))

        assert service.find_pack_by_subscription(org, "sub_xyz") == "market_intelligence"
        assert service.find_pack_by_subscription(org, "sub_nope") is None

    def test_commitment_end_is_set_for_the_commitment_option_only(self):
        start = datetime(2026, 10, 19, tzinfo=timezone.utc)

        assert LayerPackService.commitment_end(start, lp.MONTHLY_COMMITMENT) == start + timedelta(
            days=365
        )
        assert LayerPackService.commitment_end(start, lp.MONTHLY_FLEXIBLE) is None
        assert LayerPackService.commitment_end(start, lp.ANNUAL_UPFRONT) is None
