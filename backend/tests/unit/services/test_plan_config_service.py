"""Unit tests for PlanConfigService (mocked Firestore)."""

from datetime import datetime, timedelta
from unittest.mock import MagicMock, patch

import pytest

from app.services.plan_config_service import PlanConfigService


@pytest.mark.asyncio
async def test_get_plan_config_returns_none_when_doc_missing():
    service = PlanConfigService()
    mock_doc = MagicMock()
    mock_doc.exists = False

    with patch("app.services.plan_config_service.firestore") as fs:
        fs.client.return_value.collection.return_value.document.return_value.get.return_value = (
            mock_doc
        )
        result = await service.get_plan_config("missing", use_cache=False)

    assert result is None


@pytest.mark.asyncio
async def test_get_plan_config_uses_memory_cache():
    service = PlanConfigService()
    cached = MagicMock()
    cached.planId = "premium"
    service._cache = {"premium": cached}
    service._cache_timestamp = datetime.utcnow()

    with patch("app.services.plan_config_service.firestore") as fs:
        result = await service.get_plan_config("premium", use_cache=True)
        fs.client.assert_not_called()

    assert result is cached


@pytest.mark.asyncio
async def test_get_plan_config_loads_from_firestore():
    service = PlanConfigService()
    mock_doc = MagicMock()
    mock_doc.exists = True
    mock_doc.to_dict.return_value = {
        "planName": "Premium",
        "planType": "premium",
        "price": 9900,
        "priceDisplay": "$99",
        "features": [],
        "isActive": True,
    }

    with patch("app.services.plan_config_service.firestore") as fs:
        fs.client.return_value.collection.return_value.document.return_value.get.return_value = (
            mock_doc
        )
        plan = await service.get_plan_config("premium", use_cache=False)

    assert plan is not None
    assert plan.planId == "premium"
    assert plan.planName == "Premium"


@pytest.mark.asyncio
async def test_cache_expires_after_ttl():
    service = PlanConfigService()
    service._cache = {"basic": MagicMock()}
    service._cache_timestamp = datetime.utcnow() - timedelta(seconds=service._cache_ttl + 1)
    mock_doc = MagicMock()
    mock_doc.exists = False

    with patch("app.services.plan_config_service.firestore") as fs:
        fs.client.return_value.collection.return_value.document.return_value.get.return_value = (
            mock_doc
        )
        result = await service.get_plan_config("basic", use_cache=True)

    fs.client.return_value.collection.assert_called()
    assert result is None
