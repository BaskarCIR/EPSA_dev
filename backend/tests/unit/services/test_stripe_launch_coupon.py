from unittest.mock import patch

from app.services.stripe_service import StripeService


def _service() -> StripeService:
    return StripeService()


def test_launch_checkout_skips_coupon_without_user():
    service = _service()
    with patch("app.core.config.settings.STRIPE_LAUNCH_COUPON_ID", "coup_123"):
        assert service._launch_checkout_discounts(user_id=None) is None


def test_launch_checkout_skips_coupon_when_user_not_on_offer():
    service = _service()
    with patch("app.core.config.settings.STRIPE_LAUNCH_COUPON_ID", "coup_123"):
        with patch(
            "app.services.entitlement_service.entitlement_service.user_has_launch_offer",
            return_value=False,
        ) as offer:
            assert service._launch_checkout_discounts(user_id="u1", email="a@example.com") is None
            offer.assert_called_once()


def test_launch_checkout_attaches_coupon_only_for_offer_user():
    service = _service()
    with patch("app.core.config.settings.STRIPE_LAUNCH_COUPON_ID", "coup_launch"):
        with patch(
            "app.services.entitlement_service.entitlement_service.user_has_launch_offer",
            return_value=True,
        ):
            assert service._launch_checkout_discounts(user_id="u1", organization_id="org1") == [
                {"coupon": "coup_launch"}
            ]
