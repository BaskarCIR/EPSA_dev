"""Unit tests for screenshot key-map inset detection.

Covers: ratio threshold, excluded sections, env flags, leader-line geometry,
degenerate-bounds expansion, and buffer-only feature filtering.
"""

import pytest

from app.services.screenshot_section_config import (
    INSET_EXCLUDED_SECTIONS,
    _bounds_span_km,
    _expand_degenerate_bounds,
    compute_inset_config,
)


# ---------------------------------------------------------------------------
# Shared helpers
# ---------------------------------------------------------------------------

def _point_layers(lng=-98.25, lat=29.25):
    return [
        {
            "data": {
                "type": "FeatureCollection",
                "features": [
                    {
                        "type": "Feature",
                        "geometry": {"type": "Point", "coordinates": [lng, lat]},
                        "properties": {"name": "test-feature"},
                    }
                ],
            }
        }
    ]


WIDE_CONTEXT = [[-99.0, 28.0], [-97.0, 30.0]]


# ---------------------------------------------------------------------------
# _bounds_span_km
# ---------------------------------------------------------------------------

class TestBoundsSpanKm:
    def test_positive_for_real_bounds(self):
        bounds = [[-98.5, 29.0], [-98.0, 29.5]]
        assert _bounds_span_km(bounds) > 0

    def test_zero_for_none(self):
        assert _bounds_span_km(None) == 0.0

    def test_zero_for_malformed(self):
        assert _bounds_span_km([[-98]]) == 0.0

    def test_approx_magnitude(self):
        bounds = [[-98.5, 29.0], [-98.0, 29.5]]
        span = _bounds_span_km(bounds)
        assert 40 < span < 80


# ---------------------------------------------------------------------------
# Inset enable/disable scenarios
# ---------------------------------------------------------------------------

class TestInsetDisabled:
    def test_disabled_when_no_meaningful_features(self):
        layers = [
            {
                "data": {
                    "type": "FeatureCollection",
                    "features": [
                        {
                            "type": "Feature",
                            "geometry": {"type": "Polygon", "coordinates": []},
                            "properties": {"isBuffer": True},
                        }
                    ],
                }
            }
        ]
        result = compute_inset_config("electrical", layers, WIDE_CONTEXT)
        assert result["enabled"] is False

    def test_disabled_when_env_off(self, monkeypatch):
        monkeypatch.setenv("SCREENSHOT_INSET_ENABLED", "0")
        result = compute_inset_config("electrical", _point_layers(), WIDE_CONTEXT)
        assert result["enabled"] is False

    def test_disabled_when_env_false(self, monkeypatch):
        monkeypatch.setenv("SCREENSHOT_INSET_ENABLED", "false")
        result = compute_inset_config("electrical", _point_layers(), WIDE_CONTEXT)
        assert result["enabled"] is False

    def test_disabled_when_env_no(self, monkeypatch):
        monkeypatch.setenv("SCREENSHOT_INSET_ENABLED", "no")
        result = compute_inset_config("electrical", _point_layers(), WIDE_CONTEXT)
        assert result["enabled"] is False

    def test_disabled_when_no_context_bounds(self, monkeypatch):
        monkeypatch.setenv("SCREENSHOT_INSET_ENABLED", "1")
        result = compute_inset_config("electrical", _point_layers(), None)
        assert result["enabled"] is False

    def test_disabled_when_empty_layers(self, monkeypatch):
        monkeypatch.setenv("SCREENSHOT_INSET_ENABLED", "1")
        result = compute_inset_config("electrical", [], WIDE_CONTEXT)
        assert result["enabled"] is False

    def test_disabled_when_overlay_large_vs_context(self, monkeypatch):
        monkeypatch.setenv("SCREENSHOT_INSET_ENABLED", "1")
        monkeypatch.setenv("SCREENSHOT_INSET_FEATURE_RATIO_THRESHOLD", "0.10")
        big_polygon = {
            "type": "FeatureCollection",
            "features": [
                {
                    "type": "Feature",
                    "geometry": {
                        "type": "Polygon",
                        "coordinates": [[
                            [-98.8, 28.5], [-97.2, 28.5],
                            [-97.2, 29.8], [-98.8, 29.8], [-98.8, 28.5],
                        ]],
                    },
                    "properties": {},
                }
            ],
        }
        layers = [{"data": big_polygon}]
        result = compute_inset_config("electrical", layers, WIDE_CONTEXT)
        assert result["enabled"] is False

    def test_disabled_when_only_buffer_features(self, monkeypatch):
        monkeypatch.setenv("SCREENSHOT_INSET_ENABLED", "1")
        buffer_layers = [
            {
                "data": {
                    "type": "FeatureCollection",
                    "features": [
                        {
                            "type": "Feature",
                            "geometry": {
                                "type": "Polygon",
                                "coordinates": [[
                                    [-98.5, 29.0], [-98.0, 29.0],
                                    [-98.0, 29.5], [-98.5, 29.5], [-98.5, 29.0],
                                ]],
                            },
                            "properties": {"isBuffer": True},
                        }
                    ],
                }
            }
        ]
        result = compute_inset_config("electrical", buffer_layers, WIDE_CONTEXT)
        assert result["enabled"] is False

    def test_disabled_when_buffer_type_property(self, monkeypatch):
        monkeypatch.setenv("SCREENSHOT_INSET_ENABLED", "1")
        layers = [
            {
                "data": {
                    "type": "FeatureCollection",
                    "features": [
                        {
                            "type": "Feature",
                            "geometry": {"type": "Polygon", "coordinates": [
                                [[-98.3, 29.1], [-98.2, 29.1], [-98.2, 29.2], [-98.3, 29.2], [-98.3, 29.1]]
                            ]},
                            "properties": {"bufferType": "hurricane-30nm"},
                        }
                    ],
                }
            }
        ]
        result = compute_inset_config("electrical", layers, WIDE_CONTEXT)
        assert result["enabled"] is False


# ---------------------------------------------------------------------------
# Excluded sections
# ---------------------------------------------------------------------------

class TestInsetExcludedSections:
    @pytest.mark.parametrize("section", list(INSET_EXCLUDED_SECTIONS))
    def test_excluded(self, section, monkeypatch):
        monkeypatch.setenv("SCREENSHOT_INSET_ENABLED", "1")
        result = compute_inset_config(section, _point_layers(), WIDE_CONTEXT)
        assert result["enabled"] is False

    def test_land_ownership_is_excluded(self, monkeypatch):
        monkeypatch.setenv("SCREENSHOT_INSET_ENABLED", "1")
        result = compute_inset_config("land_ownership_details", _point_layers(), WIDE_CONTEXT)
        assert result["enabled"] is False

    def test_battery_sizing_is_excluded(self, monkeypatch):
        monkeypatch.setenv("SCREENSHOT_INSET_ENABLED", "1")
        result = compute_inset_config("battery_sizing", _point_layers(), WIDE_CONTEXT)
        assert result["enabled"] is False

    def test_constraint_map_is_excluded(self, monkeypatch):
        monkeypatch.setenv("SCREENSHOT_INSET_ENABLED", "1")
        result = compute_inset_config("constraint_map_analysis", _point_layers(), WIDE_CONTEXT)
        assert result["enabled"] is False

    def test_electrical_is_not_excluded(self, monkeypatch):
        monkeypatch.setenv("SCREENSHOT_INSET_ENABLED", "1")
        monkeypatch.setenv("SCREENSHOT_INSET_FEATURE_RATIO_THRESHOLD", "0.10")
        result = compute_inset_config("electrical", _point_layers(), WIDE_CONTEXT)
        assert result["enabled"] is True


# ---------------------------------------------------------------------------
# Inset enabled
# ---------------------------------------------------------------------------

class TestInsetEnabled:
    def test_enabled_when_overlay_tiny_vs_context(self, monkeypatch):
        monkeypatch.setenv("SCREENSHOT_INSET_ENABLED", "1")
        monkeypatch.setenv("SCREENSHOT_INSET_FEATURE_RATIO_THRESHOLD", "0.10")
        result = compute_inset_config("electrical", _point_layers(), WIDE_CONTEXT)
        assert result["enabled"] is True
        assert result.get("featureBounds")
        assert result.get("leaderLine")

    def test_leader_line_has_two_coordinates(self, monkeypatch):
        monkeypatch.setenv("SCREENSHOT_INSET_ENABLED", "1")
        monkeypatch.setenv("SCREENSHOT_INSET_FEATURE_RATIO_THRESHOLD", "0.10")
        result = compute_inset_config("electrical", _point_layers(), WIDE_CONTEXT)
        assert len(result["leaderLine"]) == 2
        assert len(result["leaderLine"][0]) == 2
        assert len(result["leaderLine"][1]) == 2

    def test_feature_bounds_is_padded(self, monkeypatch):
        monkeypatch.setenv("SCREENSHOT_INSET_ENABLED", "1")
        monkeypatch.setenv("SCREENSHOT_INSET_FEATURE_RATIO_THRESHOLD", "0.10")
        result = compute_inset_config("electrical", _point_layers(), WIDE_CONTEXT)
        fb = result["featureBounds"]
        assert fb[0][0] < -98.25
        assert fb[1][0] > -98.25

    def test_custom_threshold_enables(self, monkeypatch):
        monkeypatch.setenv("SCREENSHOT_INSET_ENABLED", "1")
        monkeypatch.setenv("SCREENSHOT_INSET_FEATURE_RATIO_THRESHOLD", "0.99")
        result = compute_inset_config("electrical", _point_layers(), WIDE_CONTEXT)
        assert result["enabled"] is True

    def test_context_bounds_returned(self, monkeypatch):
        monkeypatch.setenv("SCREENSHOT_INSET_ENABLED", "1")
        monkeypatch.setenv("SCREENSHOT_INSET_FEATURE_RATIO_THRESHOLD", "0.10")
        result = compute_inset_config("electrical", _point_layers(), WIDE_CONTEXT)
        assert result.get("contextBounds") == WIDE_CONTEXT


# ---------------------------------------------------------------------------
# _expand_degenerate_bounds
# ---------------------------------------------------------------------------

class TestExpandDegenerateBounds:
    def test_expands_point_bounds(self):
        bounds = [[-98.25, 29.25], [-98.25, 29.25]]
        expanded = _expand_degenerate_bounds(bounds)
        assert expanded[0][0] < -98.25
        assert expanded[1][0] > -98.25

    def test_no_op_for_area_bounds(self):
        bounds = [[-98.5, 29.0], [-98.0, 29.5]]
        assert _expand_degenerate_bounds(bounds) == bounds

    def test_custom_padding(self):
        bounds = [[-98.25, 29.25], [-98.25, 29.25]]
        expanded = _expand_degenerate_bounds(bounds, padding_deg=0.1)
        assert abs(expanded[0][0] - (-98.35)) < 0.001

    def test_none_input(self):
        assert _expand_degenerate_bounds(None) is None
