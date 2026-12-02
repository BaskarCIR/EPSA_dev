"""Feasibility score matrix: DDR-style 11-criteria / 100-point scoring from EPSA section data."""

from app.services.feasibility_matrix import CRITERIA, extract_metrics, score_matrix

# Inputs reported in the Bee Gary solar DDR (manual matrix: 71/100).
BEE_GARY = dict(
    specific_yield=1674, nearest_line_miles=0.0, nearest_line_kind="distribution line", nearest_line_kv=25,
    hosting_capacity_mw=19.9, substation_capacity_mw=3.0, project_ac_mw=5,
    wetland_acres=2.47, wetland_pct=2.47 / 66.93 * 100,
    critical_habitat_count=0, critical_habitat_within=0, state_habitat_within=3,
    historic_sites_count=9, historic_sites_within=0, flood_pct=0.0,
    easement_count=9, easement_within=False, easement_nearest_miles=0.61, slope_lt10_pct=100.0,
    corrosivity_high_pct=32.3, hydric_pct=13.0, low_income=True, energy_community=False, opportunity_zone=False,
    faa_obstacles=2, fcc_towers=2, notice_verdict="not_required", nearest_road_miles=0.0,
    nearest_road_name="Whiteley Rd", power_plant_count=2, power_plant_mw=22,
)
DDR_SCORES = {"energy": 6, "interconnection": 8, "wetland": 8, "species": 4, "archaeology": 4, "flood": 5,
              "conservation": 3, "topography": 9, "geotech": 8, "aviation": 3, "connectivity": 5, "plants": 4}


def _scores(result):
    return {c["id"]: c["score"] for c in result["criteria"]}


def test_matrix_is_worth_100_points_like_the_ddr():
    assert sum(c.max for c, _ in CRITERIA) == 100


def test_reproduces_the_bee_gary_ddr_scores():
    scores = _scores(score_matrix(BEE_GARY, ["solar"]))
    assert {k: scores[k] for k in DDR_SCORES} == DDR_SCORES


def test_unevaluated_criteria_are_excluded_from_the_evaluated_points():
    result = score_matrix(BEE_GARY, ["solar"])
    scores = _scores(result)
    assert scores["valuation"] is None and scores["houses"] is None
    assert result["max_evaluated"] == 90
    assert result["total_score"] == sum(v for v in scores.values() if v is not None)
    assert "not yet been evaluated" in result["analysis_summary"]
    assert "points of evaluated criteria" not in result["analysis_summary"]


def test_non_solar_projects_score_climate_risk_instead_of_yield():
    metrics = {**BEE_GARY, "nri_rating": "Relatively Moderate"}
    assert _scores(score_matrix(metrics, ["bess"]))["energy"] == 7
    assert _scores(score_matrix(metrics, ["datacenter", "solar"]))["energy"] == 6  # hybrid with solar uses yield


def test_red_flags_drive_low_scores():
    bad = {**BEE_GARY, "critical_habitat_within": 1, "critical_habitat_count": 1, "historic_sites_within": 2,
           "easement_within": True, "notice_verdict": "required", "wetland_pct": 30.0, "flood_pct": 50.0}
    scores = _scores(score_matrix(bad, ["solar"]))
    assert (scores["species"], scores["archaeology"], scores["conservation"], scores["aviation"]) == (1, 1, 1, 1)
    assert scores["wetland"] == 2 and scores["flood"] == 1


def test_empty_metrics_evaluate_nothing():
    result = score_matrix({}, ["solar"])
    assert result["total_score"] == 0 and result["max_evaluated"] == 0
    assert all(c["score"] is None for c in result["criteria"])


# --------------------------------------------------------------------------- extraction from section results


def _fc(*props):
    return {"type": "FeatureCollection", "features": [{"type": "Feature", "geometry": None, "properties": p} for p in props]}


RESULTS = {  # shaped like the real section results (Bee Gary-like values)
    "constraint_map_analysis": {"areasAcres": {"boundary": 66.93, "buildable": 58.93},
                                "geojson": _fc({"constraintType": "federalWetlands"})},
    "energy_yield_analysis": {"specific_yield_kwh_kwp": 1674.0,
                              "energy_summary": {"system_configuration": {"ac_capacity_mw": 5.0}}},
    "electrical": {"distribution_1mi": _fc({"voltage_kv": 25, "hosting_capacity_kw": 19871.9}),
                   "transmission_5mi": _fc({"distance_from_edge": 3.1, "voltage": 138}),
                   "substations_5mi": _fc(), "capacity_mw_ac": 5.0, "interconnection_queue": [{}, {}]},
    "environmental_due_diligence": {
        "federal_wetlands_analysis": {"total_acres": 2.48},
        "state_wetlands_analysis": {"total_acres": 1.2},
        "te_species_analysis": {"critical_habitats": []},
        "state_species_analysis": {"datasets": [{"status": "covered", "within_site_count": 3}]},
        "archaeological_analysis": {"national_count": 1, "state_count": 8,
                                    "site_features": [{"properties": {"distance_miles": 0.4}}]},
        "fema_analysis": {"total_acres": 0.0},
        "conservation_analysis": {"conservation_features": [{"properties": {"distance_miles": 0.61}},
                                                            {"properties": {"distance_miles": 1.2}}]},
    },
    "topography": {"lt10": _fc({"areaAcreage": 66.93}), "gt10to15": _fc({"areaAcreage": 0.0}),
                   "gt15": _fc({"areaAcreage": 0.0})},
    "soil_survey": {"geojson": _fc({"Percent_of_AOI": 19.3, "corsteel_rating": "High", "hydric_value": 15},
                                   {"Percent_of_AOI": 13.0, "corsteel_rating": "high", "hydric_value": 0},
                                   {"Percent_of_AOI": 67.7, "corsteel_rating": "Low", "hydric_value": 10})},
    "financial_incentives": {"lowIncome": _fc({"layer_name": "x"}),
                             "energyCommunity": _fc({"symbology": "Unlikely to qualify"}), "opportunityZones": _fc()},
    "aviation_communication_compliance": {"total_obstacles": 2, "notice_criteria": {"verdict": "not_required"}},
    "fcc": {"total_towers": 2},
    "site_access": {"nearestRoad": {"name": "Whiteley Rd", "distance (miles)": 0.0}},
    "power_plants": {"total_powerplants": 2, "powerplants": _fc({"capacity_mw": "20"}, {"capacity_mw": 2})},
}


def test_extract_metrics_reads_the_section_payloads():
    m = extract_metrics(RESULTS)
    assert m["specific_yield"] == 1674.0
    assert m["line_within_1mi"] and m["nearest_line_kv"] == 25 and round(m["hosting_capacity_mw"], 1) == 19.9
    assert m["project_ac_mw"] == 5.0 and m["queue_count"] == 2
    assert round(m["wetland_pct"], 1) == 3.7  # larger of federal/state wetland acres over the boundary
    assert m["state_habitat_within"] == 3 and m["critical_habitat_count"] == 0
    assert m["historic_sites_count"] == 9 and m["historic_sites_within"] == 0
    assert m["flood_pct"] == 0.0 and m["easement_count"] == 2 and m["easement_nearest_miles"] == 0.61
    assert m["slope_lt10_pct"] == 100.0
    assert round(m["corrosivity_high_pct"], 1) == 32.3 and round(m["hydric_pct"], 1) == 9.7
    assert m["low_income"] is True and m["energy_community"] is False and m["opportunity_zone"] is False
    assert m["buildings_within"] == 0
    assert m["faa_obstacles"] == 2 and m["fcc_towers"] == 2 and m["notice_verdict"] == "not_required"
    assert m["nearest_road_miles"] == 0.0 and m["power_plant_count"] == 2 and m["power_plant_mw"] == 22.0


def test_end_to_end_score_from_section_results():
    result = score_matrix(extract_metrics(RESULTS), ["solar"])
    scores = _scores(result)
    assert scores["interconnection"] == 10  # line within 1 mi, hosting capacity above the 5 MW project
    assert scores["houses"] == 5 and scores["valuation"] is None
    assert result["max_evaluated"] == 95 and 70 <= result["total_score"] <= 80


def test_failed_or_missing_sections_are_not_evaluated():
    results = {"electrical": {"error": "PROCESSING_FAILED"}, "site_access": {"nearestRoad": {"distance (miles)": 0.0}},
               "environmental_due_diligence": {"te_species_analysis": {"error": "x"}}}
    m = extract_metrics(results)
    assert "nearest_line_miles" not in m and "nearest_road_miles" not in m and "critical_habitat_count" not in m
    assert _scores(score_matrix(m, ["solar"]))["interconnection"] is None


def test_chunked_storage_shape_is_unwrapped():
    wrapped = {k: {"data": v, "timing": {}} for k, v in RESULTS.items()}
    assert extract_metrics(wrapped) == extract_metrics(RESULTS)


def test_pdf_and_request_builder_carry_the_matrix():
    from reportlab.platypus import Table

    from app.api.v1.endpoints.pdf.pdf_feasibility_matrix_processor import FeasibilityMatrixProcessor
    from app.services.report_request_builder import build_report_request
    from tests.unit.pdf.helpers import make_state_manager, make_styles, paragraph_blob

    matrix = score_matrix(extract_metrics(RESULTS), ["solar"])
    request = build_report_request({"project_id": "p", "project_type": "solar",
                                    "sections": {"feasibility_matrix": {"data": matrix}}}, "Bee Gary", "Dorchester, MD")
    section = next(s for s in request.sections if s.sectionName == "feasibility-matrix")
    assert section.feasibilityMatrixData["total_score"] == matrix["total_score"]
    flowables = FeasibilityMatrixProcessor(make_state_manager(), make_styles()).process_section(section)
    assert "feasibility score" in paragraph_blob(flowables)
    table = next(f for f in flowables if isinstance(f, Table))
    assert len(table._cellvalues) == len(matrix["criteria"]) + 3  # two header rows + criteria + total


def test_pdf_matrix_is_laid_out_like_the_ddr():
    from reportlab.platypus import Paragraph, Table

    from app.api.v1.endpoints.pdf.pdf_feasibility_matrix_processor import FeasibilityMatrixProcessor
    from app.api.v1.endpoints.pdf.pdf_models import Section
    from tests.unit.pdf.helpers import make_state_manager, make_styles

    matrix = score_matrix({"specific_yield": 1674}, ["solar"])
    section = Section(sectionName="feasibility-matrix", title="Feasibility", feasibilityMatrixData=matrix)
    flowables = FeasibilityMatrixProcessor(make_state_manager(), make_styles()).process_section(section)
    cells = next(f for f in flowables if isinstance(f, Table))._cellvalues
    text = lambda c: c.text if isinstance(c, Paragraph) else c
    assert [text(c) for c in cells[0]] == ["Item", "Screening Criteria", "Screening criteria details", "Score Matrix", "", "Remarks"]
    assert [text(c) for c in cells[1]][3:5] == ["Max.", "Actual"]
    # One numbered item per screening group: the five environmental criteria share item 3.
    items = [text(row[0]) for row in cells[2:-1] if text(row[0])]
    assert items == [str(i) for i in range(1, 12)]
    assert text(cells[4][2]).startswith("(a) Wetlands") and text(cells[5][2]).startswith("(b) Threatened")
    assert text(cells[-1][0]) == "Total Score"
    assert text(cells[-1][5]) == (f"The score of {matrix['total_score']} does not include those parameters "
                                  "which are yet to be evaluated.")


def test_remarks_match_the_count_and_do_not_name_the_data_vendor():
    rows = {r["id"]: r["remarks"] for r in score_matrix(
        {"fcc_towers": 1, "faa_obstacles": 2, "historic_sites_count": 1, "critical_habitat_count": 1,
         "critical_habitat_within": 0, "buildings_within": 1}, ["solar"])["criteria"]}
    assert rows["aviation"].startswith("1 FCC tower and 2 FAA obstructions within 2 miles")
    assert rows["archaeology"].startswith("1 historic/archaeological site within")
    assert rows["species"].startswith("1 federal critical habitat area within a 5-mile radius")
    assert rows["houses"] == "1 structure within the site."
    assert "(s)" not in " ".join(rows.values())
    assert "ReportAll" not in rows["valuation"]


def test_summary_states_the_score_without_rating_or_points():
    text = score_matrix({"specific_yield": 1674}, ["solar"])["analysis_summary"]
    assert "out of 100." in text and "feasible" not in text.lower()


def test_no_line_within_the_search_is_said_plainly():
    m = extract_metrics({"electrical": {"data": {"distribution_1mi": {"features": []}}}})
    rows = {r["id"]: r for r in score_matrix(m, ["solar"])["criteria"]}
    assert rows["interconnection"]["remarks"].startswith(
        "No distribution or transmission line or substation within 5 miles of the site")
    assert "5.00 mi" not in rows["interconnection"]["remarks"]


def test_remarks_name_their_search_radius():
    rows = {r["id"]: r["remarks"] for r in score_matrix(
        {"historic_sites_count": 4, "easement_count": 0, "power_plant_count": 0, "power_plant_radius_miles": 10.0},
        ["solar"])["criteria"]}
    assert "within a 2-mile radius" in rows["archaeology"] and "within a 2-mile radius" in rows["conservation"]
    assert rows["plants"] == "No operating power plants within a 10-mile radius."


def test_project_capacity_comes_from_the_pv_design():
    m = extract_metrics({"electrical": {"data": {"capacity_mw_ac": 111.761}},
                         "system_design_equipment": {"data": {"ac_capacity_mw": 118.8}}})
    assert m["project_ac_mw"] == 118.8
