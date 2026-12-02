"""Stripe wiring for the Basic-plan layer packs."""

from datetime import datetime, timezone
from unittest.mock import MagicMock, patch

import pytest

from app.core import layer_packs as lp


class TestPriceEnvVarNaming:
    @pytest.mark.parametrize(
        "pack,option,env,expected",
        [
            (lp.EXPLORER_PACK, lp.MONTHLY_COMMITMENT, "sandbox", "STRIPE_PACK_EXPLORER_MONTHLY_PRICE_ID_SANDBOX"),
            (lp.EXPLORER_PACK, lp.ANNUAL_UPFRONT, "live", "STRIPE_PACK_EXPLORER_ANNUAL_PRICE_ID_LIVE"),
            (lp.EXPLORER_PACK, lp.MONTHLY_FLEXIBLE, "sandbox", "STRIPE_PACK_EXPLORER_FLEX_PRICE_ID_SANDBOX"),
            (
                lp.MARKET_INTELLIGENCE_PACK,
                lp.ANNUAL_UPFRONT,
                "live",
                "STRIPE_PACK_MARKET_INTELLIGENCE_ANNUAL_PRICE_ID_LIVE",
            ),
        ],
    )
    def test_builds_the_settings_attribute_name(self, pack, option, env, expected):
        assert lp.price_env_var(pack, option, env) == expected

    def test_unknown_environment_falls_back_to_sandbox(self):
        assert lp.price_env_var(lp.EXPLORER_PACK, lp.ANNUAL_UPFRONT, "staging").endswith("_SANDBOX")

    def test_unknown_pack_or_option_has_no_variable(self):
        assert lp.price_env_var("free", lp.ANNUAL_UPFRONT, "live") is None
        assert lp.price_env_var(lp.EXPLORER_PACK, "weekly", "live") is None

    def test_every_pack_and_option_pair_exists_on_settings(self):
        from app.core.config import settings

        for pack in lp.PAID_PACKS:
            for option in lp.BILLING_OPTIONS:
                for env in ("sandbox", "live"):
                    attr = lp.price_env_var(pack, option, env)
                    assert hasattr(settings, attr), f"Settings is missing {attr}"


class TestPriceResolution:
    def test_reads_the_environment_specific_price(self):
        from app.services.stripe_service import stripe_service

        with patch("app.core.config.settings.STRIPE_ENVIRONMENT", "live"), patch(
            "app.core.config.settings.STRIPE_PACK_EXPLORER_ANNUAL_PRICE_ID_LIVE",
            "price_live_explorer_annual",
            create=True,
        ):
            resolved = stripe_service._get_layer_pack_price_id(
                lp.EXPLORER_PACK, lp.ANNUAL_UPFRONT
            )

        assert resolved == "price_live_explorer_annual"

    def test_unset_price_resolves_to_none(self):
        from app.services.stripe_service import stripe_service

        with patch("app.core.config.settings.STRIPE_ENVIRONMENT", "sandbox"), patch(
            "app.core.config.settings.STRIPE_PACK_EXPLORER_FLEX_PRICE_ID_SANDBOX",
            "",
            create=True,
        ):
            assert (
                stripe_service._get_layer_pack_price_id(lp.EXPLORER_PACK, lp.MONTHLY_FLEXIBLE)
                is None
            )


class TestActivation:
    @pytest.mark.asyncio
    async def test_checkout_writes_the_pack_onto_the_wallet(self):
        from app.api.v1.endpoints.stripe import _activate_layer_pack

        period_start = datetime(2026, 10, 19, tzinfo=timezone.utc)
        period_end = datetime(2026, 11, 19, tzinfo=timezone.utc)

        with patch(
            "app.api.v1.endpoints.stripe._stripe_subscription_period_fields",
            return_value={
                "currentPeriodStart": period_start,
                "currentPeriodEnd": period_end,
                "stripePriceId": "price_123",
                "cancelAtPeriodEnd": False,
            },
        ), patch("app.api.v1.endpoints.stripe.layer_pack_service.save_pack") as save_pack:
            await _activate_layer_pack(
                {"id": "cs_1", "subscription": "sub_1"},
                {
                    "payment_type": "layer_pack",
                    "pack_id": "explorer",
                    "billing_option": lp.MONTHLY_COMMITMENT,
                },
                "org1",
            )

        org_id, pack_id, record = save_pack.call_args.args
        assert (org_id, pack_id) == ("org1", "explorer")
        assert record["status"] == "active"
        assert record["stripeSubscriptionId"] == "sub_1"
        assert record["currentPeriodEnd"] == period_end
        # The 12-month commitment option records when cancellation becomes possible.
        assert record["commitmentEndsAt"] is not None

    @pytest.mark.asyncio
    async def test_flexible_option_records_no_commitment(self):
        from app.api.v1.endpoints.stripe import _activate_layer_pack

        with patch(
            "app.api.v1.endpoints.stripe._stripe_subscription_period_fields", return_value={}
        ), patch("app.api.v1.endpoints.stripe.layer_pack_service.save_pack") as save_pack:
            await _activate_layer_pack(
                {"id": "cs_2", "subscription": "sub_2"},
                {"pack_id": "explorer", "billing_option": lp.MONTHLY_FLEXIBLE},
                "org1",
            )

        assert save_pack.call_args.args[2]["commitmentEndsAt"] is None

    @pytest.mark.asyncio
    async def test_unusable_metadata_writes_nothing(self):
        from app.api.v1.endpoints.stripe import _activate_layer_pack

        with patch("app.api.v1.endpoints.stripe.layer_pack_service.save_pack") as save_pack:
            await _activate_layer_pack(
                {"id": "cs_3", "subscription": "sub_3"},
                {"pack_id": "not_a_pack", "billing_option": lp.ANNUAL_UPFRONT},
                "org1",
            )

        save_pack.assert_not_called()


class TestSubscriptionWebhookRouting:
    @pytest.mark.asyncio
    async def test_plan_subscriptions_are_left_to_the_plan_handler(self):
        from app.api.v1.endpoints.stripe import _sync_layer_pack_from_subscription

        handled = await _sync_layer_pack_from_subscription(
            {"id": "sub_pro", "metadata": {"plan_type": "pro"}}, cancelled=False
        )

        assert handled is False

    @pytest.mark.asyncio
    async def test_cancelled_pack_is_marked_cancelled(self):
        from app.api.v1.endpoints.stripe import _sync_layer_pack_from_subscription

        with patch(
            "app.api.v1.endpoints.stripe.layer_pack_service.set_pack_status"
        ) as set_status:
            handled = await _sync_layer_pack_from_subscription(
                {
                    "id": "sub_1",
                    "metadata": {
                        "payment_type": "layer_pack",
                        "organization_id": "org1",
                        "pack_id": "explorer",
                    },
                },
                cancelled=True,
            )

        assert handled is True
        assert set_status.call_args.args == ("org1", "explorer", "cancelled")

    @pytest.mark.asyncio
    async def test_past_due_subscription_suspends_the_pack(self):
        from app.api.v1.endpoints.stripe import _sync_layer_pack_from_subscription

        with patch(
            "app.api.v1.endpoints.stripe.layer_pack_service.set_pack_status"
        ) as set_status:
            await _sync_layer_pack_from_subscription(
                {
                    "id": "sub_1",
                    "status": "past_due",
                    "cancel_at_period_end": False,
                    "metadata": {
                        "payment_type": "layer_pack",
                        "organization_id": "org1",
                        "pack_id": "infrastructure",
                    },
                },
                cancelled=False,
            )

        assert set_status.call_args.args == ("org1", "infrastructure", "past_due")

    @pytest.mark.asyncio
    async def test_renewal_extends_the_period(self):
        from app.api.v1.endpoints.stripe import _sync_layer_pack_from_subscription

        renewed_to = datetime(2026, 12, 19, tzinfo=timezone.utc)

        with patch(
            "app.api.v1.endpoints.stripe.layer_pack_service.set_pack_status"
        ) as set_status:
            await _sync_layer_pack_from_subscription(
                {
                    "id": "sub_1",
                    "status": "active",
                    "cancel_at_period_end": False,
                    "current_period_end": int(renewed_to.timestamp()),
                    "metadata": {
                        "payment_type": "layer_pack",
                        "organization_id": "org1",
                        "pack_id": "explorer",
                    },
                },
                cancelled=False,
            )

        assert set_status.call_args.args == ("org1", "explorer", "active")
        assert set_status.call_args.kwargs["currentPeriodEnd"] == renewed_to

    @pytest.mark.asyncio
    async def test_pack_id_is_recovered_from_the_wallet_when_metadata_lacks_it(self):
        from app.api.v1.endpoints.stripe import _sync_layer_pack_from_subscription

        with patch(
            "app.api.v1.endpoints.stripe.layer_pack_service.find_pack_by_subscription",
            return_value="market_intelligence",
        ), patch(
            "app.api.v1.endpoints.stripe.layer_pack_service.set_pack_status"
        ) as set_status:
            await _sync_layer_pack_from_subscription(
                {
                    "id": "sub_legacy",
                    "metadata": {"payment_type": "layer_pack", "organization_id": "org1"},
                },
                cancelled=True,
            )

        assert set_status.call_args.args == ("org1", "market_intelligence", "cancelled")


class TestCheckoutSuccessVerification:
    """/verify-session treats any subscription-mode session as Premium unless the
    layer-pack branch claims it first. Without that branch a pack buyer returning to
    /checkout/success would be upgraded to Premium with 360 credits."""

    @staticmethod
    def _pack_session():
        session = MagicMock()
        session.mode = "subscription"
        session.subscription = "sub_pack"
        session.payment_status = "paid"
        session.expires_at = int(datetime(2099, 1, 1, tzinfo=timezone.utc).timestamp())
        session.metadata.to_dict.return_value = {
            "payment_type": "layer_pack",
            "organization_id": "org1",
            "pack_id": "infrastructure",
            "billing_option": "annual_upfront",
        }
        return session

    @pytest.mark.asyncio
    async def test_pack_session_activates_the_pack_and_not_premium(self):
        from app.api.v1.endpoints import stripe as stripe_endpoints

        with patch("stripe.checkout.Session.retrieve", return_value=self._pack_session()), patch(
            "app.api.v1.endpoints.stripe.firestore"
        ), patch.object(stripe_endpoints, "_activate_layer_pack") as activate, patch.object(
            stripe_endpoints.plan_config_service, "get_plan_config"
        ) as get_plan, patch.object(stripe_endpoints, "_require_org_access") as require_access:
            result = await stripe_endpoints.verify_checkout_session("cs_pack", MagicMock(userId="uid1"))

        # The caller is checked against the org the session pays for.
        assert require_access.call_args.args[1:] == ("uid1", "org1")

        assert result["status"] == "success"
        assert result["payment_type"] == "layer_pack"
        assert "Infrastructure" in result["message"]
        activate.assert_awaited_once()
        # The Premium path was never entered.
        get_plan.assert_not_called()


class _StripeObject:
    """Stands in for stripe.StripeObject: `in` and `[]` work, `.get()` does not.

    stripe-python >= 12 dropped the dict base class, so `.get()` on anything the API
    returns raises AttributeError instead of yielding a default. conftest replaces the
    whole stripe module with a MagicMock, so that behaviour is reproduced here.
    """

    def __init__(self, values: dict):
        self._values = {k: _wrap(v) for k, v in values.items()}

    def __contains__(self, key):
        return key in self._values

    def __getitem__(self, key):
        return self._values[key]

    def __getattr__(self, key):
        if key.startswith("_"):
            raise AttributeError(key)
        try:
            return self._values[key]
        except KeyError as err:
            raise AttributeError(*err.args) from err


def _wrap(value):
    if isinstance(value, dict):
        return _StripeObject(value)
    if isinstance(value, list):
        return [_wrap(item) for item in value]
    return value


class TestStripeObjectAccess:
    """Responses from the SDK are not dicts.

    The setup script hit this the moment a pack had one price in Stripe already and
    the next billing option went looking for its own: it died on `price.metadata.get`
    with `AttributeError: get`, after creating Explorer's $9/mo price.
    """

    @staticmethod
    def _price(billing_option: str, amount: int, interval: str):
        from scripts.create_layer_pack_prices import PRICE_METADATA_KEY

        return _StripeObject(
            {
                "id": f"price_{billing_option}",
                "unit_amount": amount,
                "metadata": {PRICE_METADATA_KEY: billing_option},
                "recurring": {"interval": interval},
            }
        )

    def test_setup_script_matches_a_price_already_in_stripe(self):
        from scripts.create_layer_pack_prices import _find_price

        existing = [
            self._price(lp.MONTHLY_COMMITMENT, 900, "month"),
            self._price(lp.ANNUAL_UPFRONT, 10800, "year"),
        ]
        with patch("stripe.Price.list", return_value=MagicMock(data=existing)):
            found = _find_price("prod_1", lp.ANNUAL_UPFRONT, 10800, "year")

        assert found is existing[1]

    def test_setup_script_skips_prices_that_do_not_match(self):
        from scripts.create_layer_pack_prices import _find_price

        existing = [
            self._price(lp.MONTHLY_COMMITMENT, 900, "month"),  # another option
            self._price(lp.ANNUAL_UPFRONT, 11000, "year"),  # stale amount
            # A price added by hand in the dashboard carries none of our metadata.
            _StripeObject({"id": "price_bare", "unit_amount": 10800}),
        ]
        with patch("stripe.Price.list", return_value=MagicMock(data=existing)):
            assert _find_price("prod_1", lp.ANNUAL_UPFRONT, 10800, "year") is None

    def test_period_fields_read_a_subscription_object(self):
        from app.api.v1.endpoints.stripe import _stripe_subscription_period_fields

        sub = _StripeObject(
            {
                "id": "sub_1",
                "current_period_start": 1792713600,
                "current_period_end": 1795392000,
                "cancel_at_period_end": False,
                "items": {
                    "data": [{"price": {"id": "price_1", "recurring": {"interval": "month"}}}]
                },
            }
        )
        with patch("stripe.Subscription.retrieve", return_value=sub):
            fields = _stripe_subscription_period_fields("sub_1")

        # This used to come back {}: the AttributeError was swallowed by the function's
        # own `except Exception`, so a pack activated with no billing period at all.
        assert fields["stripePriceId"] == "price_1"
        assert fields["period"] == "monthly"
        assert fields["cancelAtPeriodEnd"] is False
        assert fields["currentPeriodEnd"] > fields["currentPeriodStart"]
