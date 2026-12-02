"""Per-recipient name substitution in the admin broadcast."""

from unittest.mock import AsyncMock, patch

import pytest

from app.api.v1.endpoints.admin_notifications import (
    NAME_FALLBACK,
    BroadcastRequest,
    _broadcast_task,
    personalize,
)


def _request(**overrides) -> BroadcastRequest:
    payload = {
        "subject": "Changes to your plan, {{name}}",
        "html_content": "<p>Hi {{name}},</p><p>Your layers move into packs.</p>",
        "plain_content": "Hi {{name}}, your layers move into packs.",
        "recipients": ["pat@example.com", "sam@example.com"],
        "recipient_names": {"pat@example.com": "Pat", "sam@example.com": "Sam"},
    }
    payload.update(overrides)
    return BroadcastRequest(**payload)


async def _sent_emails(req: BroadcastRequest) -> dict:
    """Run the broadcast and return {to_email: kwargs} for each send."""
    with patch(
        "app.api.v1.endpoints.admin_notifications.EmailService.send_email_async",
        new=AsyncMock(),
    ) as send:
        await _broadcast_task(req)
    return {call.kwargs["to_email"]: call.kwargs for call in send.await_args_list}


class TestPersonalize:
    def test_swaps_the_token(self):
        assert personalize("Hi {{name}},", "Pat") == "Hi Pat,"

    def test_replaces_every_occurrence(self):
        assert personalize("{{name}} and {{name}}", "Pat") == "Pat and Pat"

    def test_leaves_text_without_the_token_alone(self):
        assert personalize("Hi there,", "Pat") == "Hi there,"

    def test_passes_through_empty_content(self):
        assert personalize(None, "Pat") is None
        assert personalize("", "Pat") == ""


class TestBroadcast:
    @pytest.mark.asyncio
    async def test_each_recipient_gets_their_own_name(self):
        sent = await _sent_emails(_request())

        assert sent["pat@example.com"]["html_content"].startswith("<p>Hi Pat,</p>")
        assert sent["sam@example.com"]["html_content"].startswith("<p>Hi Sam,</p>")

    @pytest.mark.asyncio
    async def test_subject_and_plain_text_are_personalized_too(self):
        sent = await _sent_emails(_request())

        assert sent["pat@example.com"]["subject"] == "Changes to your plan, Pat"
        assert sent["pat@example.com"]["plain_content"].startswith("Hi Pat,")

    @pytest.mark.asyncio
    async def test_unknown_name_falls_back_rather_than_greeting_nobody(self):
        # "Hi ," reaching a customer is worse than a generic greeting.
        req = _request(recipient_names={"pat@example.com": "Pat"})

        sent = await _sent_emails(req)

        assert f"Hi {NAME_FALLBACK}," in sent["sam@example.com"]["html_content"]

    @pytest.mark.asyncio
    async def test_blank_name_is_treated_as_missing(self):
        req = _request(recipient_names={"pat@example.com": "   "})

        sent = await _sent_emails(req)

        assert f"Hi {NAME_FALLBACK}," in sent["pat@example.com"]["html_content"]

    @pytest.mark.asyncio
    async def test_name_lookup_ignores_address_case(self):
        # EmailStr lowercases the domain but keeps the local part as typed, so the
        # recipient arrives as "Pat@example.com" while the map is keyed lowercase.
        req = _request(
            recipients=["Pat@Example.com"],
            recipient_names={"pat@example.com": "Pat"},
        )

        sent = await _sent_emails(req)

        assert list(sent) == ["Pat@example.com"]
        assert "Hi Pat," in sent["Pat@example.com"]["html_content"]

    @pytest.mark.asyncio
    async def test_works_with_no_name_map_at_all(self):
        # Older callers send only `recipients`; they must keep working.
        req = _request(recipient_names=None)

        sent = await _sent_emails(req)

        assert len(sent) == 2
        for kwargs in sent.values():
            assert f"Hi {NAME_FALLBACK}," in kwargs["html_content"]

    @pytest.mark.asyncio
    async def test_one_failed_send_does_not_stop_the_rest(self):
        with patch(
            "app.api.v1.endpoints.admin_notifications.EmailService.send_email_async",
            new=AsyncMock(side_effect=[RuntimeError("smtp down"), None]),
        ) as send:
            await _broadcast_task(_request())

        assert send.await_count == 2
