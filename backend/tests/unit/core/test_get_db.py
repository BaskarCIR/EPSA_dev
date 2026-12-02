"""get_db must pass an endpoint's own HTTP errors through unchanged.

FastAPI throws exceptions raised by the endpoint (or a later dependency) into
yield-dependencies. get_db used to catch every Exception, so a 403/404 from an
ownership check reached the client as 500 "Database connection error: 403: ...".
"""

from unittest.mock import MagicMock, patch

import pytest
from fastapi import Depends, FastAPI, HTTPException
from httpx import ASGITransport, AsyncClient

from app.core import database


def _started_session():
    session = MagicMock()
    patcher = patch.object(database, "SessionLocal", return_value=session)
    patcher.start()
    gen = database.get_db()
    assert next(gen) is session
    return gen, session, patcher


@pytest.mark.parametrize("status", [401, 403, 404, 422])
def test_http_errors_pass_through_unchanged(status):
    gen, session, patcher = _started_session()
    try:
        with pytest.raises(HTTPException) as exc:
            gen.throw(HTTPException(status_code=status, detail="Access denied"))
        assert exc.value.status_code == status
        assert exc.value.detail == "Access denied"
        session.rollback.assert_called_once()
        session.close.assert_called_once()
    finally:
        patcher.stop()


def test_other_errors_still_become_500():
    gen, session, patcher = _started_session()
    try:
        with pytest.raises(HTTPException) as exc:
            gen.throw(RuntimeError("connection reset"))
        assert exc.value.status_code == 500
        session.rollback.assert_called_once()
        session.close.assert_called_once()
    finally:
        patcher.stop()


@pytest.fixture
def fake_session(monkeypatch):
    session = MagicMock()
    monkeypatch.setattr(database, "SessionLocal", lambda: session)
    return session


def _app() -> FastAPI:
    app = FastAPI()

    @app.get("/missing")
    async def missing(db=Depends(database.get_db)):
        raise HTTPException(status_code=404, detail="Nothing here")

    @app.get("/broken")
    async def broken(db=Depends(database.get_db)):
        raise RuntimeError("connection reset")

    return app


async def test_http_errors_keep_their_status(fake_session):
    async with AsyncClient(transport=ASGITransport(app=_app()), base_url="http://t") as client:
        response = await client.get("/missing")
    assert response.status_code == 404
    assert response.json() == {"detail": "Nothing here"}
    fake_session.rollback.assert_called_once()
    fake_session.close.assert_called_once()


async def test_other_errors_are_reported_as_database_errors(fake_session):
    transport = ASGITransport(app=_app(), raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://t") as client:
        response = await client.get("/broken")
    assert response.status_code == 500
    fake_session.rollback.assert_called_once()
