"""Report Builder API: CIR-only access and PDF responses."""

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from app.api.v1.endpoints.report_builder import router as report_builder_router
from app.core.config import settings
from tests.conftest import _apply_auth_and_db_overrides

PAGE = {"figure_id": "A1", "title": "Regional Location Map", "page_number": 41}


def _app(user, db_session) -> FastAPI:
    app = FastAPI(title="Report Builder Test")
    app.include_router(report_builder_router, prefix="/api/v1/report-builder")
    _apply_auth_and_db_overrides(app, user, db_session)
    return app


@pytest.fixture
def cir_user(mock_current_user):
    return mock_current_user.model_copy(update={"organizationId": settings.CIR_ORGANIZATION_ID})


@pytest.fixture
async def cir_client(cir_user, db_session):
    transport = ASGITransport(app=_app(cir_user, db_session))
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        yield client


@pytest.fixture
async def other_org_client(mock_current_user, db_session):
    transport = ASGITransport(app=_app(mock_current_user, db_session))
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        yield client


@pytest.mark.parametrize(
    "method, path, body",
    [
        ("get", "/api/v1/report-builder/brands", None),
        ("post", "/api/v1/report-builder/appendix/preview", PAGE),
        ("post", "/api/v1/report-builder/appendix/pdf", {"pages": [PAGE]}),
    ],
)
async def test_other_organizations_are_refused(other_org_client, method, path, body):
    kwargs = {"json": body} if body is not None else {}
    response = await getattr(other_org_client, method)(path, **kwargs)
    assert response.status_code == 403
    assert "Cleantech Industry Resources" in response.json()["detail"]


async def test_user_without_organization_is_refused(mock_current_user, db_session):
    user = mock_current_user.model_copy(update={"organizationId": None})
    transport = ASGITransport(app=_app(user, db_session))
    async with AsyncClient(transport=transport, base_url="http://testserver") as client:
        response = await client.post("/api/v1/report-builder/appendix/preview", json=PAGE)
    assert response.status_code == 403


async def test_brands_for_cir(cir_client):
    response = await cir_client.get("/api/v1/report-builder/brands")
    assert response.status_code == 200
    keys = {b["key"] for b in response.json()["brands"]}
    assert keys == {"cir", "solargistix"}


async def test_preview_returns_inline_pdf(cir_client):
    response = await cir_client.post("/api/v1/report-builder/appendix/preview", json=PAGE)
    assert response.status_code == 200
    assert response.headers["content-type"] == "application/pdf"
    assert response.headers["content-disposition"].startswith("inline")
    assert response.content.startswith(b"%PDF")


async def test_preview_as_png_image(cir_client):
    response = await cir_client.post("/api/v1/report-builder/appendix/preview?format=png", json=PAGE)
    assert response.status_code == 200
    assert response.headers["content-type"] == "image/png"
    assert response.content[1:4] == b"PNG"


async def test_pack_export_is_attachment(cir_client):
    response = await cir_client.post(
        "/api/v1/report-builder/appendix/pdf",
        json={"pages": [PAGE, {**PAGE, "figure_id": "A2"}], "start_page": 41},
    )
    assert response.status_code == 200
    assert response.headers["content-disposition"].startswith("attachment")
    assert response.content.startswith(b"%PDF")


async def test_unreadable_map_is_422(cir_client):
    response = await cir_client.post(
        "/api/v1/report-builder/appendix/preview",
        json={**PAGE, "map_image": "data:image/png;base64,bm90IGFuIGltYWdl"},
    )
    assert response.status_code == 422
    assert "could not be read" in response.json()["detail"]


async def test_missing_title_is_422(cir_client):
    response = await cir_client.post("/api/v1/report-builder/appendix/preview", json={"figure_id": "A1"})
    assert response.status_code == 422
