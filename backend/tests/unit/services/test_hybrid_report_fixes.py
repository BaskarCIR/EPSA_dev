"""All-type hybrid report fixes: sentiment per technology, durable BESS layout, PROJ data for rasterio."""

import json
import os
import sqlite3
from unittest.mock import MagicMock, patch

from app.services import bess_layout_store
from app.services.report_request_builder import _normalize_county_payload


def _entry(module, sentiment):
    return {"county": "Montgomery", "state_code": "AR", "module_used": module,
            "sentiment_analysis": f"Overall sentiment: {sentiment}", "explanation": "x"}


def test_hybrid_sentiment_covers_every_technology():
    payload = {
        "counties": [_entry("datacenter", "Neutral")],
        "all_modules": {"solar": [_entry("solar", "Positive")], "bess": [_entry("bess", "Mixed")],
                        "datacenter": [_entry("datacenter", "Neutral")]},
    }
    out = _normalize_county_payload(payload, ["datacenter", "solar", "bess"])
    modules = [c["module_used"] for c in out["multiCountySentimentData"]["counties"]]
    assert modules == ["datacenter", "solar", "bess"]
    single = _normalize_county_payload(payload, ["solar"])
    assert [c["module_used"] for c in single["multiCountySentimentData"]["counties"]] == ["solar"]
    # Without all_modules (older reports) the counties list is used, with its technology kept.
    legacy = _normalize_county_payload({"counties": [_entry("datacenter", "Neutral")]}, ["datacenter"])
    assert legacy["countySentimentData"]["module_used"] == "datacenter"


def test_sentiment_observation_names_each_technology():
    from app.api.v1.endpoints.pdf.pdf_observations_recommendations_processor import (
        ObservationsRecommendationsProcessor,
    )
    from app.services.ai_report_writer import to_plain_bold
    from tests.unit.pdf.helpers import make_state_manager, make_styles

    p = ObservationsRecommendationsProcessor(make_state_manager(), make_styles())
    module_map = {"montgomery|ar": {"solar": "Positive", "datacenter": "Neutral"}}
    display = {"montgomery|ar": {"county": "Montgomery", "state": "AR"}}
    text = to_plain_bold(p._county_fragment("montgomery|ar", module_map, display, False))
    assert "Positive" in text and "Neutral" in text
    ordinances, initiatives = p._module_wording_for_intro(["montgomery|ar"], module_map)
    assert "data center" in ordinances and "solar" in ordinances


def test_bess_layout_survives_a_cache_miss():
    layout = {"available": True, "energy_backup_mwh": 210.41, "num_containers": 42}
    storage, written = MagicMock(), {}
    storage.upload_bytes_to_path.side_effect = lambda data, path, ctype: written.setdefault(path, data)
    storage.get_file_by_path.side_effect = lambda path: written[path]
    with patch.object(bess_layout_store, "_storage", return_value=storage), \
            patch.object(bess_layout_store.cache_service, "get", return_value=None) as cache_get, \
            patch.object(bess_layout_store.cache_service, "set") as cache_set:
        bess_layout_store.save_layout("p1", layout)
        assert json.loads(written["projects/p1/bess/layout.json"]) == layout
        assert bess_layout_store.load_layout("p1") == layout  # cache empty: read from storage
        assert cache_set.call_count == 2  # saved, then re-warmed
        assert bess_layout_store.load_layout("missing") is None
    cache_get.assert_called()


def test_bess_layout_save_never_fails_on_storage_errors():
    storage = MagicMock()
    storage.upload_bytes_to_path.side_effect = RuntimeError("bucket unreachable")
    with patch.object(bess_layout_store, "_storage", return_value=storage), \
            patch.object(bess_layout_store.cache_service, "set") as cache_set:
        bess_layout_store.save_layout("p1", {"available": True})
    cache_set.assert_called_once()


def _proj_db(folder, minor):
    os.makedirs(folder, exist_ok=True)
    with sqlite3.connect(os.path.join(folder, "proj.db")) as conn:
        conn.execute("CREATE TABLE metadata (key TEXT, value TEXT)")
        conn.executemany("INSERT INTO metadata VALUES (?, ?)", [
            ("DATABASE.LAYOUT.VERSION.MAJOR", "1"), ("DATABASE.LAYOUT.VERSION.MINOR", str(minor))])
    return str(folder)


def test_old_postgis_proj_data_is_replaced_by_rasterio_bundle(tmp_path, monkeypatch):
    from app.core import proj_env

    bundled = _proj_db(tmp_path / "bundled", 6)
    old = _proj_db(tmp_path / "postgis", 2)
    monkeypatch.setattr(proj_env, "bundled_proj_dir", lambda: bundled)
    monkeypatch.delenv("PROJ_DATA", raising=False)
    monkeypatch.setenv("PROJ_LIB", old)
    assert proj_env.ensure_compatible_proj_data() == bundled
    assert os.environ["PROJ_LIB"] == bundled and os.environ["PROJ_DATA"] == bundled

    # A compatible (or unset) configuration is left alone.
    monkeypatch.setenv("PROJ_DATA", _proj_db(tmp_path / "new", 7))
    assert proj_env.ensure_compatible_proj_data() is None
    monkeypatch.delenv("PROJ_DATA")
    monkeypatch.delenv("PROJ_LIB")
    assert proj_env.ensure_compatible_proj_data() is None
