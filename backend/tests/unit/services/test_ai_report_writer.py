"""Claude-written report text: grounding facts, validation, fallbacks and where the text lands."""

from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pytest

from app.services import ai_report_writer as ai


def test_facts_are_only_the_project_line():
    # The template bullets carry every finding, so no section data is sent (fewer input tokens).
    results = {"site_access": {"data": {"nearestRoad": {"name": "Whiteley Rd"}}},
               "electrical": {"capacity_mw_ac": 111.761}}
    facts = ai.build_report_facts(results, project_name="Bee Gary", county="Dorchester", state_code="MD",
                                  project_types=["solar", "bess"])
    assert facts == {"name": "Bee Gary", "technologies": ["Solar PV", "Battery Energy Storage System (BESS)"],
                     "county": "Dorchester", "state": "MD", "design": None, "ahj": None}


def test_bold_markup_round_trip():
    pdf = "<font name='AvenirNext-Bold'>Site Access:</font> Road<br/> 0.1 mi"
    assert ai.to_plain_bold(pdf) == "<b>Site Access:</b> Road 0.1 mi"
    assert ai.to_pdf_bold("<b>Site Access:</b> x") == "<font name='AvenirNext-Bold'>Site Access:</font> x"


def test_sanitize_allows_only_bold():
    assert ai.sanitize("<b>Site:</b> A & B <script>x</script>") == "<b>Site:</b> A &amp; B &lt;script&gt;x&lt;/script&gt;"


def test_observations_must_line_up_with_the_template():
    payload = {
        "project_overview": ["The proposed <b>Bee Gary</b> project..."],
        "observations": [{"index": 2, "text": "<b>B:</b> two"}, {"index": 1, "text": "<b>A:</b> one"}],
    }
    out = ai.parse_insights(payload, ["<b>A:</b> t1", "<b>B:</b> t2"], "claude-x")
    assert out["observations"] == ["<b>A:</b> one", "<b>B:</b> two"] and out["model"] == "claude-x"
    # 2 of 3 rewritten is below the coverage bar: template kept, overview still usable
    partial = ai.parse_insights(payload, ["a", "b", "c"], "claude-x")
    assert partial["observations"] == [] and partial["project_overview"]
    assert ai.parse_insights({"project_overview": [], "observations": []}, ["x"], "m") is None


def test_a_few_missing_observations_keep_their_template_text():
    payload = {"project_overview": ["O."], "observations": [{"index": i, "text": f"new {i}"} for i in range(1, 10)]}
    template = [f"old {i}" for i in range(1, 11)]
    out = ai.parse_insights(payload, template, "m")
    assert out["observations"][:9] == [f"new {i}" for i in range(1, 10)] and out["observations"][9] == "old 10"


def test_no_key_means_no_call():
    with patch.object(ai.settings, "CLAUDE_API_KEY", None), patch.object(ai, "_client") as client:
        assert ai.generate_report_insights({}, ["x"]) == (None, None)
    client.assert_not_called()


def _streaming_client(message):
    """A fake client whose messages.stream(...) context yields `message` from get_final_message()."""
    client = MagicMock()
    client.messages.stream.return_value.__enter__.return_value.get_final_message.return_value = message
    return client


def test_claude_streams_the_tool_call_and_failures_fall_back():
    tool_use = SimpleNamespace(type="tool_use", input={
        "project_overview": ["Overview."],
        "observations": [{"index": 1, "text": "<b>Site Access:</b> Rewritten."}],
    })
    tokens = SimpleNamespace(input_tokens=1200, output_tokens=300, cache_creation_input_tokens=0,
                             cache_read_input_tokens=0)
    client = _streaming_client(SimpleNamespace(content=[tool_use], stop_reason="tool_use", id="msg_1", usage=tokens))
    with patch.object(ai.settings, "CLAUDE_API_KEY", "k"), patch.object(ai, "_client", return_value=client):
        facts = ai.build_report_facts({}, project_name="P", county="Montgomery", state_code="AR",
                                      project_types=["datacenter", "solar"])
        with patch.object(ai.settings, "CLAUDE_MODEL", None):
            out, usage = ai.generate_report_insights(facts, ["<b>Site Access:</b> Template."])
        kwargs = client.messages.stream.call_args.kwargs
        assert kwargs["tools"][0]["name"] == "write_report_text" and kwargs["tool_choice"] == {"type": "auto"}
        assert kwargs["model"] == "claude-haiku-5-5" and kwargs["output_config"] == {"effort": "low"}
        content = kwargs["messages"][0]["content"]
        assert "Project: P, Data Center + Solar PV, Montgomery, AR" in content
        assert "1. <b>Site Access:</b> Template." in content and "{" not in content  # no JSON payload
        assert '"- USA" for one owner' in content and "point of interconnection or required new line exactly as stated" in content and "no AHJ name and no county" in content
        # DDR style: no leading topic label, key facts bolded (rules in system.md).
        assert "no leading topic label" in content and "Do not open a sentence with a topic label" in kwargs["system"]
        assert out["observations"] == ["<b>Site Access:</b> Rewritten."]
        assert (usage["status"], usage["input_tokens"], usage["output_tokens"]) == ("ok", 1200, 300)
        assert out["usage"]["output_tokens"] == 300
        client.messages.stream.side_effect = RuntimeError("overloaded")
        failed, usage = ai.generate_report_insights({}, ["x"])
        assert failed is None and usage["status"] == "error" and usage["error_code"] == "RuntimeError"


def test_a_refusal_keeps_the_template_text():
    tokens = SimpleNamespace(input_tokens=10, output_tokens=0, cache_creation_input_tokens=0, cache_read_input_tokens=0)
    client = _streaming_client(SimpleNamespace(content=[], stop_reason="refusal", id="msg_2", usage=tokens))
    with patch.object(ai.settings, "CLAUDE_API_KEY", "k"), patch.object(ai, "_client", return_value=client):
        out, usage = ai.generate_report_insights({}, ["x"])
    assert out is None and (usage["status"], usage["error_code"]) == ("rejected", "refusal")


def test_usage_recording_never_raises():
    usage = {"feature": "report_insights", "provider": "anthropic", "model": "m", "status": "ok",
             "input_tokens": 10, "output_tokens": 5, "cache_creation_input_tokens": 0, "cache_read_input_tokens": 0}
    db = MagicMock()
    db.execute.side_effect = RuntimeError("relation epsa_ai_usage does not exist")
    with patch("app.core.database.SessionLocal", return_value=db):
        record = ai.record_usage(usage, project_id="p")
    assert record["input_tokens"] == 10 and record["cost_usd"] is None
    db.rollback.assert_called()
    assert ai.record_usage(None) is None


# ---------------------------------------------------------------- where the text lands


@pytest.fixture
def pdf():
    from tests.unit.pdf.helpers import make_state_manager, make_styles

    return make_state_manager, make_styles


def _request(ai_insights=None):
    from app.api.v1.endpoints.pdf.pdf_models import ReportRequest, Section

    return ReportRequest(projectNo="p", projectName="Bee Gary", location="Dorchester, MD", projectType="solar",
                         format="pdf", sections=[Section(sectionName="site-access", title="Site Access")],
                         aiInsights=ai_insights)


def test_observations_use_claude_text_only_when_it_matches(pdf):
    from app.api.v1.endpoints.pdf.pdf_observations_recommendations_processor import (
        ObservationsRecommendationsProcessor,
    )
    from tests.unit.pdf.helpers import paragraph_blob

    make_state_manager, make_styles = pdf
    template = ObservationsRecommendationsProcessor(make_state_manager(), make_styles())
    template.process_section(_request())
    bullets = template.template_bullets
    assert bullets

    rewritten = [f"<b>Item {i}:</b> rewritten" for i in range(len(bullets))]
    processor = ObservationsRecommendationsProcessor(make_state_manager(), make_styles())
    blob = paragraph_blob(processor.process_section(_request({"observations": rewritten})))
    assert "rewritten" in blob and processor.template_bullets == bullets

    mismatched = ObservationsRecommendationsProcessor(make_state_manager(), make_styles())
    blob = paragraph_blob(mismatched.process_section(_request({"observations": ["only one"]})))
    assert "only one" not in blob


def test_template_observations_helper_ignores_stored_ai_text(pdf):
    bullets = ai.template_observations(_request({"observations": ["x"]}))
    assert bullets and "x" not in bullets


def test_executive_summary_opens_with_the_project_overview(pdf):
    from app.api.v1.endpoints.pdf.pdf_executive_summary_processor import ExecutiveSummaryProcessor
    from app.api.v1.endpoints.pdf.pdf_models import Section
    from tests.unit.pdf.helpers import paragraph_blob

    make_state_manager, make_styles = pdf
    section = Section(sectionName="executive-summary", title="Executive Summary", executiveSummaryData={
        "state_code": "MD", "quick_facts": [], "energy_indicators": [], "overview": "Maryland overview.",
        "power_mix": {}, "operational_capacity": {}})
    # Older reports still store a scope list; it is no longer rendered.
    insights = {"project_overview": ["The proposed Bee Gary Solar Project..."], "scope_of_due_diligence": ["Soils"]}
    blob = paragraph_blob(ExecutiveSummaryProcessor(make_state_manager(), make_styles()).process_section(section, insights))
    assert blob.index("Project Overview") < blob.index("Bee Gary") < blob.index("State Overview - MD")
    assert "Soils" not in blob and "Scope of Due Diligence" not in blob and "Maryland overview." in blob
    plain = paragraph_blob(ExecutiveSummaryProcessor(make_state_manager(), make_styles()).process_section(section))
    assert "Project Overview" not in plain and "Maryland overview." in plain


def test_new_observation_bullets(pdf):
    from app.api.v1.endpoints.pdf.pdf_observations_recommendations_processor import (
        ObservationsRecommendationsProcessor,
    )

    make_state_manager, make_styles = pdf
    p = ObservationsRecommendationsProcessor(make_state_manager(), make_styles())
    matrix = {"total_score": 72, "max_evaluated": 90, "rating": "Feasible", "criteria": [
        {"id": "energy", "criterion": "Energy Yield", "max": 10, "score": 6},
        {"id": "aviation", "criterion": "Aviation", "max": 5, "score": 3},
        {"id": "valuation", "criterion": "Land Valuation", "max": 5, "score": None}]}
    text = ai.to_plain_bold(p._build_feasibility_summary(matrix))
    assert "72 of 90" in text and "Energy Yield (6/10)" in text and "Not yet evaluated: Land Valuation" in text

    wind = {"windZone": {"basic_wind_speed_mph": 129, "risk_category": "IV", "categories": [
        {"technology": "Data Center", "risk_category": "IV", "speed_mph": 129},
        {"technology": "Solar PV", "risk_category": "II", "speed_mph": 115}],
        "table_data": [{"metric": "Hurricane-Prone Region (ASCE 7-22 26.2)", "value": "Yes"}]}}
    text = ai.to_plain_bold(p._build_wind_zone_summary(wind))
    assert "Data Center: <b>129 mph</b> (Risk Category IV)" in text and "hurricane-prone region" in text

    wells = {"water_wells_analysis": {"datasets": [{"status": "covered", "count": 4, "buffer_miles": 25.0,
                                                    "nearest_fallback_from_miles": 5.0, "within_site_count": 0,
                                                    "table_data": [{"distance_miles": 10.84}]}]}}
    assert "nearest is <b>10.8 miles</b>" in ai.to_plain_bold(p._build_water_wells_summary(wells))

    tab = SimpleNamespace(title="Oil & Gas Wells", datasetTables=[
        {"title": "Oil & Gas Wells", "status": "covered", "count": 40, "within_site_count": 0, "buffer_miles": 1.0,
         "table_data": [{"distance_miles": 0.42}, {"distance_miles": 0.8}]}])
    text = ai.to_plain_bold(p._build_dataset_tab_summary(tab))
    assert text.startswith("<b>Oil & Gas Wells:</b> <b>40</b>") and "nearest is <b>0.42 miles</b>" in text


def test_design_line_carries_the_preliminary_capacity_and_generation():
    from types import SimpleNamespace as NS

    request = NS(sections=[
        NS(pvSystemData=NS(dc_capacity_mw=166.04, ac_capacity_mw=118.8), energyYieldData=None, batterySizingData=None),
        NS(pvSystemData=None, energyYieldData=NS(annual_energy_yield_mwh=285123.4), batterySizingData=None),
        NS(pvSystemData=None, energyYieldData=None,
           batterySizingData={"energy_requirement_mw": 300, "energy_backup_mwh": 1237.71}),
    ])
    facts = ai.build_report_facts({}, project_name="P", county="C", state_code="AR", project_types=["solar"],
                                  report_request=request)
    assert facts["design"] == ("preliminary PV design 166.04 MWdc / 118.8 MWac; preliminary PV annual generation "
                               "285,123.4 MWh; preliminary BESS sizing 300 MW / 1,237.71 MWh")
    assert ai.build_report_facts({}, project_name="P", county="C", state_code="AR",
                                 project_types=["solar"])["design"] is None


def test_ahj_line_says_only_whether_the_site_lies_within_an_ahj():
    from types import SimpleNamespace as NS

    nearest = NS(sections=[NS(ahjInfo=NS(name="Mount Ida city", source="nearest_ahj", distance_miles=0.8))])
    assert ai.ahj_fact(nearest) == "the site does not lie within any AHJ"
    within = NS(sections=[NS(ahjInfo=NS(name="Oden", source="ahj_layer", distance_miles=None))])
    assert ai.ahj_fact(within) == "the site lies within an AHJ"
    assert ai.ahj_fact(None) is None
