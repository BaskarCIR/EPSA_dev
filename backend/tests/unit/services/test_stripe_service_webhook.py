"""Unit tests for Stripe webhook signature verification."""

from unittest.mock import MagicMock, patch

import pytest

from app.services.stripe_service import StripeService


def test_verify_webhook_signature_returns_event():
    service = StripeService()
    payload = b'{"id": "evt_1"}'
    event = {"id": "evt_1", "type": "checkout.session.completed"}
    # stripe-python 15 returns an Event object, not a dict; handlers get its to_dict().
    stripe_event = MagicMock(to_dict=MagicMock(return_value=event))

    with patch.object(service, "_get_webhook_secret", return_value="whsec_test"):
        with patch("app.services.stripe_service.stripe.Webhook.construct_event", return_value=stripe_event):
            out = service.verify_webhook_signature(payload, "sig_header")

    assert out["type"] == "checkout.session.completed"


def test_verify_webhook_signature_raises_when_secret_missing():
    service = StripeService()
    with patch.object(service, "_get_webhook_secret", return_value=""):
        with pytest.raises(ValueError, match="webhook secret"):
            service.verify_webhook_signature(b"{}", "sig")
