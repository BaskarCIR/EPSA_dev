"""Meteorology PDF: Wind Hazard Zone subsection precedes the wind rose and keeps numbering consistent."""

from reportlab.platypus import Paragraph

from tests.unit.pdf.helpers import make_state_manager, make_styles

MONTHS = 12


def _section(wind_zone=None):
    from app.api.v1.endpoints.pdf.pdf_models import Section

    meteo = {
        "wind": {
            "monthly_avg_speed": [8.0] * MONTHS,
            "monthly_max_speed": [20.0] * MONTHS,
            "predominant_direction": ["SW"] * MONTHS,
            "analysis_summary": "Wind summary.",
        },
        "temperature": {
            "monthly_avg_temp": [60.0] * MONTHS,
            "monthly_max_temp": [70.0] * MONTHS,
            "monthly_min_temp": [50.0] * MONTHS,
            "analysis_summary": "Temp summary.",
        },
        "precipitation": {
            "monthly_rainfall": [3.0] * MONTHS,
            "monthly_rainy_days": [8] * MONTHS,
            "analysis_summary": "Rain summary.",
        },
        "clearDays": {"monthly_clear_days": [15] * MONTHS, "annual_sunshine_hours": 2600, "analysis_summary": "Sun."},
    }
    if wind_zone is not None:
        meteo["windZone"] = wind_zone
    return Section(sectionName="meteorology-assessment", title="Meteorology Assessment", meteorologyData=meteo)


def _headings(flowables):
    out = []
    stack = list(flowables)
    while stack:
        item = stack.pop(0)
        inner = getattr(item, "_content", None)
        if inner:
            stack[:0] = inner if isinstance(inner, list) else [inner]
            continue
        if isinstance(item, Paragraph) and getattr(item, "_bookmark_type", None) == "subsection":
            out.append((item.getPlainText(), item._bookmark_key))
    return out


def _process(section):
    from app.api.v1.endpoints.pdf.pdf_meteorology_processor import MeteorologicalProcessor

    return MeteorologicalProcessor(make_state_manager(), make_styles()).process_section(section)


def test_wind_zone_is_first_subsection_and_bookmarks_follow_numbering():
    wind_zone = {
        "basic_wind_speed_mph": 116,
        "analysis_summary": "Basic wind speed is 116 mph.",
        "table_data": [{"metric": "Basic Wind Speed (3-second gust)", "value": "116 mph"}],
    }
    headings = _headings(_process(_section(wind_zone)))
    titles = [t.split(" ", 1)[1] for t, _ in headings]
    assert titles[:2] == ["Wind Hazard Zone", "Wind Patterns Analysis"]
    for index, (_, key) in enumerate(headings, start=1):
        assert key.endswith(f"_{index}")


def test_no_wind_zone_subsection_without_data():
    titles = [t.split(" ", 1)[1] for t, _ in _headings(_process(_section()))]
    assert "Wind Hazard Zone" not in titles
    assert titles[0] == "Wind Patterns Analysis"
