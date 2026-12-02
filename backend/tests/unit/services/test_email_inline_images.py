from email.mime.multipart import MIMEMultipart

from app.services.email_service import EmailService


def test_inline_data_uri_images_rewrites_to_cid():
    png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
    html = f'<p>Hi</p><img src="data:image/png;base64,{png}" alt="chart" />'
    rewritten, parts = EmailService.inline_data_uri_images(html)
    assert 'src="cid:epsa-img-0"' in rewritten
    assert "data:image" not in rewritten
    assert len(parts) == 1
    assert parts[0][0] == "epsa-img-0"
    assert parts[0][1] == "image/png"
    assert parts[0][2].startswith(b"\x89PNG")


def test_compose_message_attaches_inline_images():
    png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
    html = f'<img src="data:image/png;base64,{png}" />'
    message = EmailService._compose_message(
        to_email="a@example.com",
        subject="Update",
        html_content=html,
        plain_content="plain",
        effective_from_email="updates@epsa.app",
        effective_from_name="EPSA Updates",
        smtp_username="updates@epsa.app",
    )
    assert isinstance(message, MIMEMultipart)
    assert message.get_content_type() == "multipart/related"
    raw = message.as_string()
    assert "cid:epsa-img-0" in raw
    assert "Content-ID: <epsa-img-0>" in raw
