"""Unit tests for BESS layout routes."""

from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pytest


@pytest.mark.asyncio
async def test_get_layout_missing_project_returns_404(async_client):
    firestore = MagicMock()
    firestore.collection.return_value.document.return_value.get.return_value = SimpleNamespace(exists=False)
    with patch("app.services.storage_access._firestore_db", firestore):
        response = await async_client.get("/api/v1/bess/layout/nonexistent-project-id")
    assert response.status_code == 404
