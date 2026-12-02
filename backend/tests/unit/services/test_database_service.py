"""Tests for database connection retry context-manager behavior."""

from unittest.mock import MagicMock

import pytest
from sqlalchemy.exc import OperationalError

from app.services.database_service import DatabaseService


def _service_with_sessions(*sessions):
    service = DatabaseService.__new__(DatabaseService)
    service.SessionLocal = MagicMock(side_effect=sessions)
    return service


def test_statement_error_propagates_without_retrying_context_body():
    session = MagicMock()
    service = _service_with_sessions(session)

    with pytest.raises(ValueError, match="bad statement"):
        with service.get_connection_with_retry():
            raise ValueError("bad statement")

    assert service.SessionLocal.call_count == 1
    session.rollback.assert_called_once_with()
    session.close.assert_called_once_with()


def test_connection_validation_failure_is_retried(monkeypatch):
    failed_session = MagicMock()
    failed_session.execute.side_effect = OperationalError(
        "SELECT 1", {}, ConnectionError("connection dropped")
    )
    healthy_session = MagicMock()
    service = _service_with_sessions(failed_session, healthy_session)
    monkeypatch.setattr("app.services.database_service.time.sleep", lambda _: None)

    with service.get_connection_with_retry() as yielded:
        assert yielded is healthy_session

    assert service.SessionLocal.call_count == 2
    failed_session.close.assert_called_once_with()
    healthy_session.close.assert_called_once_with()
