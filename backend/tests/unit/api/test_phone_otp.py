"""Phone OTP endpoints: no number enumeration, and sends are throttled.

Firebase and Twilio are replaced at the auth_service module; the throttle runs
on a fresh in-memory CacheService so counts don't leak between tests.
"""
import types
from unittest.mock import MagicMock, patch

import pytest

from app.services.auth_service import PHONE_OTP_SENT_MESSAGE
from app.services.cache_service import CacheService, LRUCache

SEND = "/api/v1/auth/phone-send-verification"
VERIFY = "/api/v1/auth/phone-verify"
REGISTERED = "+15550000001"
UNKNOWN = "+15550000002"


class _UserNotFound(Exception):
    pass


def _fake_auth():
    def get_user_by_phone_number(phone):
        if phone == REGISTERED:
            return types.SimpleNamespace(uid="uid-phone")
        raise _UserNotFound(phone)

    return types.SimpleNamespace(
        UserNotFoundError=_UserNotFound,
        get_user_by_phone_number=get_user_by_phone_number,
        create_custom_token=lambda uid: f"token-for-{uid}",
    )


def _memory_cache():
    cache = CacheService.__new__(CacheService)
    cache.redis_client = None
    cache.redis_available = False
    cache.fallback_cache = LRUCache(maxsize=100)
    cache.default_ttl = 60
    return cache


@pytest.fixture
def otp_env():
    twilio = MagicMock()
    service = twilio.verify.v2.services.return_value
    service.verification_checks.create.return_value = types.SimpleNamespace(status="approved")
    with patch("app.services.auth_service.auth", _fake_auth()), \
            patch("app.services.auth_service.twilio_client", twilio), \
            patch("app.api.v1.endpoints.auth.cache_service", _memory_cache()), \
            patch("app.api.v1.endpoints.auth.settings.PHONE_OTP_SEND_LIMIT_PER_PHONE", 3), \
            patch("app.api.v1.endpoints.auth.settings.PHONE_OTP_SEND_LIMIT_PER_IP", 5):
        yield service


@pytest.mark.asyncio
async def test_send_answers_the_same_for_registered_and_unknown_numbers(async_client, otp_env):
    known = await async_client.post(SEND, json={"phoneNumber": REGISTERED})
    unknown = await async_client.post(SEND, json={"phoneNumber": UNKNOWN})

    assert known.status_code == unknown.status_code == 200
    assert known.json() == unknown.json() == {
        "success": True, "message": PHONE_OTP_SENT_MESSAGE, "firebaseToken": None, "data": None,
    }
    # Only the registered number costs an SMS.
    otp_env.verifications.create.assert_called_once_with(to=REGISTERED, channel="sms")


@pytest.mark.asyncio
async def test_send_hides_twilio_failures(async_client, otp_env):
    otp_env.verifications.create.side_effect = RuntimeError("twilio says no")
    r = await async_client.post(SEND, json={"phoneNumber": REGISTERED})
    assert r.status_code == 200
    assert r.json()["message"] == PHONE_OTP_SENT_MESSAGE


@pytest.mark.asyncio
async def test_verify_unknown_number_looks_like_a_wrong_code(async_client, otp_env):
    otp_env.verification_checks.create.return_value = types.SimpleNamespace(status="pending")
    wrong_code = await async_client.post(VERIFY, json={"phoneNumber": REGISTERED, "verificationCode": "000000"})
    unknown = await async_client.post(VERIFY, json={"phoneNumber": UNKNOWN, "verificationCode": "000000"})

    assert wrong_code.status_code == unknown.status_code == 200
    assert wrong_code.json() == unknown.json()
    assert unknown.json()["message"] == "Invalid verification code"


@pytest.mark.asyncio
async def test_verify_with_the_right_code_still_logs_in(async_client, otp_env):
    r = await async_client.post(VERIFY, json={"phoneNumber": REGISTERED, "verificationCode": "123456"})
    assert r.status_code == 200
    body = r.json()
    assert body["success"] is True
    assert body["firebaseToken"] == "token-for-uid-phone"
    assert body["data"]["user"]["userId"] == "uid-phone"


@pytest.mark.asyncio
@pytest.mark.parametrize("phone", [REGISTERED, UNKNOWN])
async def test_sends_are_throttled_per_phone_number(async_client, otp_env, phone):
    for i in range(3):
        r = await async_client.post(SEND, json={"phoneNumber": phone}, headers={"X-Real-IP": f"10.0.0.{i}"})
        assert r.status_code == 200
    r = await async_client.post(SEND, json={"phoneNumber": phone}, headers={"X-Real-IP": "10.0.0.99"})
    assert r.status_code == 429
    assert r.json()["detail"]["code"] == "PHONE_OTP_RATE_LIMITED"
    assert "Retry-After" in r.headers


@pytest.mark.asyncio
async def test_sends_are_throttled_per_client_ip(async_client, otp_env):
    for i in range(5):
        r = await async_client.post(SEND, json={"phoneNumber": f"+1555000100{i}"}, headers={"X-Real-IP": "10.1.1.1"})
        assert r.status_code == 200
    r = await async_client.post(SEND, json={"phoneNumber": "+15550009999"}, headers={"X-Real-IP": "10.1.1.1"})
    assert r.status_code == 429
    # Another client is unaffected.
    r = await async_client.post(SEND, json={"phoneNumber": "+15550009999"}, headers={"X-Real-IP": "10.2.2.2"})
    assert r.status_code == 200


def test_memory_counter_keeps_its_window():
    cache = _memory_cache()
    assert [cache.incr("k", 60) for _ in range(3)] == [1, 2, 3]
    expires_at = cache.fallback_cache.timestamps["k"]
    cache.incr("k", 60)
    assert cache.fallback_cache.timestamps["k"] == expires_at
