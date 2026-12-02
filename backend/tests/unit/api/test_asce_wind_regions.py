"""The report page's wind map gets the same special-region features the wind screenshots draw."""

import asyncio
from unittest.mock import MagicMock, patch

import pytest
from fastapi import HTTPException

from app.api.v1.endpoints import geoprocessing


def test_returns_the_screenshot_features_for_the_category():
    feature = {"type": "Feature", "geometry": None, "properties": {"source": "wind_contour_vmph", "label": "105 mph"}}
    with patch("app.services.asce_wind.special_region_features", return_value=[feature]) as features, \
            patch("app.services.section_data_source_resolver.section_data_source_resolver.get_table_sync",
                  return_value="public.us_f_wind_hurricane_special_region"), \
            patch("app.core.database.SessionLocal", return_value=MagicMock()):
        out = asyncio.run(geoprocessing.get_asce_wind_regions(
            category="ii", west=-125, south=24, east=-66.5, north=49.5, current_user=None))
    assert out == {"type": "FeatureCollection", "features": [feature]}
    _, table, bounds, category = features.call_args.args
    assert (table, bounds, category) == ("public.us_f_wind_hurricane_special_region", [[-125, 24], [-66.5, 49.5]], "II")


def test_rejects_an_unknown_risk_category():
    with pytest.raises(HTTPException) as err:
        asyncio.run(geoprocessing.get_asce_wind_regions(
            category="V", west=-125, south=24, east=-66.5, north=49.5, current_user=None))
    assert err.value.status_code == 400
