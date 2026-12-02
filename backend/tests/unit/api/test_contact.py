"""Unit tests for contact form API validation."""

from unittest.mock import AsyncMock, patch

import pytest

from app.api.v1.endpoints.contact import MESSAGE_MAX_LEN, NAME_MAX_LEN

VALID = {
    "firstName": "Ada",
    "lastName": "Lovelace",
    "email": "ada@example.com",
    "message": "Hello EPSA",
}


async def _submit(async_client, **kwargs):
    """POST the form with email sending mocked; return (response, {to_email: kwargs})."""
    with patch(
        "app.api.v1.endpoints.contact.EmailService.send_email_async",
        new=AsyncMock(return_value=True),
    ) as send, patch("app.core.config.settings.ADMIN_EMAIL", "admin@example.com"):
        response = await async_client.post("/api/v1/contact/submit", **kwargs)
    return response, {call.kwargs["to_email"]: call.kwargs for call in send.await_args_list}


@pytest.mark.asyncio
async def test_contact_submit_requires_fields(async_client):
    response = await async_client.post(
        "/api/v1/contact/submit",
        json={"firstName": "Ada"},
    )
    assert response.status_code == 400
    assert "missing" in response.json()["detail"].lower()


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "overrides",
    [
        {"email": "not-an-email"},
        {"email": "victim@example.com, other@example.com"},
        {"firstName": "A" * (NAME_MAX_LEN + 1)},
        {"firstName": "Ada\r\nBcc: victim@example.com"},
        {"message": "x" * (MESSAGE_MAX_LEN + 1)},
        {"firstName": 42},
    ],
)
async def test_invalid_fields_are_rejected_and_nothing_is_sent(async_client, overrides):
    response, sent = await _submit(async_client, json={**VALID, **overrides})
    assert response.status_code == 400
    assert sent == {}


@pytest.mark.asyncio
async def test_admin_notification_escapes_every_field(async_client):
    payload = {
        "firstName": "<b>Ada</b>",
        "lastName": "<i>L</i>",
        "email": "ada@example.com",
        "company": "<img src=x onerror=alert(1)>",
        "message": '<a href="https://evil.example">Click</a>',
    }
    response, sent = await _submit(async_client, json=payload)
    assert response.status_code == 200
    html = sent["admin@example.com"]["html_content"]
    for raw in ("<b>Ada</b>", "<i>L</i>", "<img src=x", '<a href="https://evil.example">'):
        assert raw not in html
    assert "&lt;b&gt;Ada&lt;/b&gt;" in html
    assert "&lt;a href=&quot;https://evil.example&quot;&gt;Click&lt;/a&gt;" in html


@pytest.mark.asyncio
async def test_attachment_names_are_escaped(async_client):
    files = {"images": ('"><script>x()</script>.png', b"PNG fake", 'image/png"><b>')}
    response, sent = await _submit(async_client, data=VALID, files=files)
    assert response.status_code == 200
    html = sent["admin@example.com"]["html_content"]
    assert "<script>" not in html and "<b>" not in html
    assert "&lt;script&gt;" in html


@pytest.mark.asyncio
async def test_confirmation_to_the_submitter_carries_none_of_their_text(async_client):
    payload = {**VALID, "firstName": "Claim your prize at https://evil.example", "message": "anything"}
    response, sent = await _submit(async_client, json=payload)
    assert response.status_code == 200
    confirmation = sent["ada@example.com"]
    assert "evil.example" not in confirmation["html_content"]
    assert "Claim your prize" not in confirmation["subject"]
    assert "anything" not in confirmation["html_content"]


@pytest.mark.asyncio
async def test_contact_submit_success(async_client):
    from unittest.mock import AsyncMock, patch

    with patch(
        "app.api.v1.endpoints.contact.EmailService.send_email_async",
        new=AsyncMock(return_value=True),
    ):
        with patch("app.core.config.settings.ADMIN_EMAIL", "admin@example.com"):
            response = await async_client.post(
                "/api/v1/contact/submit",
                json={
                    "firstName": "Ada",
                    "lastName": "Lovelace",
                    "email": "ada@example.com",
                    "message": "Hello EPSA",
                },
            )

    assert response.status_code == 200
    assert response.json()["success"] is True
