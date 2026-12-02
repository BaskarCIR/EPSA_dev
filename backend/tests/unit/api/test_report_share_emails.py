"""Report-share emails: recipients limited to the caller's organization, content escaped."""

from unittest.mock import AsyncMock, patch

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from app.api.v1.endpoints.pdf.pdf_models import (
    SHARE_EMAILS_MAX,
    SHARE_MESSAGE_MAX_LEN,
    ReportRequest,
)
from app.api.v1.endpoints.reports import org_share_recipients, send_shared_report_emails

ORG_MEMBERS = {"colleague@example.com", "other.colleague@example.com"}


async def _get_document(collection, doc_id):
    if collection == "users" and doc_id == "test-user-id":
        return {"organizationId": "test-org-id"}
    return None


async def _query_documents(collection, conditions):
    filters = {field: value for field, _, value in conditions}
    if collection == "users" and filters.get("organizationId") == "test-org-id" and filters.get("email") in ORG_MEMBERS:
        return [{"email": filters["email"], "organizationId": "test-org-id"}]
    return []


@pytest.fixture
def fake_users():
    with patch("app.services.fb_db_service.DatabaseService.get_document", side_effect=_get_document), \
            patch("app.services.fb_db_service.DatabaseService.query_documents", side_effect=_query_documents) as query:
        yield query


class TestOrgShareRecipients:
    @pytest.mark.asyncio
    async def test_org_members_are_allowed(self, mock_current_user, fake_users):
        assert await org_share_recipients(mock_current_user, ["colleague@example.com"]) == ["colleague@example.com"]

    @pytest.mark.asyncio
    async def test_outsiders_are_refused_by_name(self, mock_current_user, fake_users):
        with pytest.raises(HTTPException) as exc:
            await org_share_recipients(mock_current_user, ["colleague@example.com", "victim@elsewhere.com"])
        assert exc.value.status_code == 400
        assert "victim@elsewhere.com" in exc.value.detail
        assert "colleague@example.com" not in exc.value.detail

    @pytest.mark.asyncio
    async def test_normalizes_dedupes_and_drops_the_callers_own_address(self, mock_current_user, fake_users):
        got = await org_share_recipients(
            mock_current_user,
            [" Colleague@Example.com", "colleague@example.com", "TEST@example.com"],
        )
        assert got == ["colleague@example.com"]

    @pytest.mark.asyncio
    async def test_nothing_to_share_needs_no_lookups(self, mock_current_user, fake_users):
        assert await org_share_recipients(mock_current_user, None) == []
        assert await org_share_recipients(mock_current_user, ["test@example.com"]) == []
        fake_users.assert_not_called()

    @pytest.mark.asyncio
    async def test_caller_without_an_organization_cannot_share(self, mock_current_user, fake_users):
        mock_current_user.userId = "no-org-user"
        with pytest.raises(HTTPException) as exc:
            await org_share_recipients(mock_current_user, ["colleague@example.com"])
        assert exc.value.status_code == 400


class TestShareRequestBounds:
    def _request(self, **overrides):
        payload = {"projectNo": "p1", "projectName": "Site A", "location": "X", "format": "pdf", "sections": []}
        payload.update(overrides)
        return ReportRequest(**payload)

    def test_valid_share_fields_pass(self):
        req = self._request(shareEmails=["colleague@example.com"], shareMessage="See attached")
        assert req.shareEmails == ["colleague@example.com"]

    def test_invalid_address_is_rejected(self):
        with pytest.raises(ValidationError):
            self._request(shareEmails=["not-an-email"])

    def test_too_many_recipients_are_rejected(self):
        with pytest.raises(ValidationError):
            self._request(shareEmails=[f"u{i}@example.com" for i in range(SHARE_EMAILS_MAX + 1)])

    def test_overlong_message_is_rejected(self):
        with pytest.raises(ValidationError):
            self._request(shareMessage="x" * (SHARE_MESSAGE_MAX_LEN + 1))


async def _sent(**overrides) -> dict:
    args = {
        "emails": ["test@example.com", "colleague@example.com"],
        "message": '<a href="https://evil.example/login">Re-enter your password</a>',
        "project_name": "Site A",
        "project_no": '<b>p1</b>',
        "filename": '"><script>x()</script>.pdf',
        "sender_email": "test@example.com",
        "download_url": "https://epsa.app",
    }
    args.update(overrides)
    with patch(
        "app.api.v1.endpoints.reports.EmailService.send_email_async", new=AsyncMock()
    ) as send:
        await send_shared_report_emails(**args)
    return {call.kwargs["to_email"]: call.kwargs for call in send.await_args_list}


class TestShareEmailContent:
    @pytest.mark.asyncio
    async def test_caller_values_are_escaped_in_html(self):
        html = (await _sent())["colleague@example.com"]["html_content"]
        assert '<a href="https://evil.example' not in html
        assert "&lt;a href=&quot;https://evil.example/login&quot;&gt;" in html
        assert "<b>p1</b>" not in html and "&lt;b&gt;p1&lt;/b&gt;" in html
        assert "<script>" not in html
        assert '<a href="https://epsa.app" class="button">' in html

    @pytest.mark.asyncio
    async def test_senders_own_copy_drops_the_shared_by_line(self):
        sent = await _sent()
        assert "Shared by:" not in sent["test@example.com"]["html_content"]
        assert "Shared by:" in sent["colleague@example.com"]["html_content"]


# --- route: POST /reports/generate-report refuses outsiders before generating or charging ---

@pytest.fixture
def no_subscription_gate(app):
    from app.core.subscription_auth import check_subscription_or_basic

    app.dependency_overrides[check_subscription_or_basic] = lambda: {"plan_type": "premium"}
    yield


@pytest.mark.asyncio
async def test_generate_report_refuses_outside_recipients_up_front(async_client, no_subscription_gate, fake_users):
    with patch("app.services.storage_access.require_project_access", new=AsyncMock()), \
            patch("app.api.v1.endpoints.reports.send_shared_report_emails", new=AsyncMock()) as send, \
            patch("app.services.fb_db_service.DatabaseService.update_document", new=AsyncMock()) as update:
        response = await async_client.post(
            "/api/v1/reports/generate-report",
            json={"projectNo": "p1", "projectName": "Site A", "location": "X", "format": "pdf",
                  "sections": [], "shareEmails": ["victim@elsewhere.com"], "shareMessage": "hi"},
        )
    assert response.status_code == 400
    assert "victim@elsewhere.com" in response.json()["detail"]
    send.assert_not_called()
    update.assert_not_called()
