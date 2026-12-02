"""Quality of Life: AreaVibes livability of the nearest AHJ (the place containing the site, else the nearest)."""

from app.services import quality_of_life as qol

SAN_ANGELO = {  # AreaVibes row as stored in us_f_livability (values from areavibes_livability_USA.csv)
    "state_code": "TX", "fips_code": 48, "state": "Texas", "city": "San Angelo", "livability_score": "73",
    "livability_rating": "Excellent", "state_rank": "93", "usa_rank": "5292", "better_than_percentage": "82",
    "amenities_grade": "F", "commute_grade": "F", "cost_of_living_grade": "A+", "crime_grade": "C+",
    "employment_grade": "C-", "housing_grade": "A+", "health_safe_grade": "A+", "schools_grade": "F",
    "user_ratings_grade": "D+", "state_avg_livability": "60.1", "usa_avg_livability": "62.7",
    "population": "99893", "median_age": "33.4", "url": "https://www.areavibes.com/san+angelo-tx/livability/",
}


def _match(contains_site, distance_m=3540.0):
    return {"name": "San Angelo", "namelsad": "San Angelo city", "state_code": "TX",
            "contains_site": contains_site, "distance_m": 0.0 if contains_site else distance_m, "livability": SAN_ANGELO}


def test_nearest_ahj_is_evaluated_when_the_site_is_unincorporated():
    ahj = {"name": "San Angelo", "namelsad": "San Angelo city", "contains_site": False, "distance_m": 3540.0}
    result = qol.build_quality_of_life(_match(False), ahj, ["datacenter"])
    text = result["analysis_summary"]
    assert "is not within any city or town" in text
    assert "nearest Authority Having Jurisdiction (AHJ), San Angelo, Texas (approximately 2.2 miles" in text
    assert "not rated" not in text
    assert 'livability score of 73, which is categorized as "Excellent"' in text
    assert "better than approximately 82% of U.S. cities" in text
    assert "data center operations" in text
    assert result["place"]["within_site"] is False and result["place"]["distance_miles"] == 2.2


def test_site_inside_place_is_evaluated_directly():
    result = qol.build_quality_of_life(_match(True), None, ["solar"])
    assert "lies within San Angelo, Texas, the Authority Having Jurisdiction (AHJ), which was evaluated directly" in result["analysis_summary"]
    assert "construction and operations" in result["analysis_summary"]
    assert result["place"]["distance_miles"] == 0.0


def test_unrated_containing_place_is_named():
    ahj = {"name": "Grape Creek", "namelsad": "Grape Creek CDP", "contains_site": True, "distance_m": 0.0}
    result = qol.build_quality_of_life(_match(False), ahj, ["bess"])
    assert "lies within Grape Creek CDP, which is not rated by AreaVibes" in result["analysis_summary"]
    assert "nearest rated Authority Having Jurisdiction (AHJ), San Angelo, Texas" in result["analysis_summary"]


def test_unrated_nearest_ahj_is_named_before_the_rated_one():
    ahj = {"name": "Pencil Bluff", "namelsad": "Pencil Bluff CDP", "contains_site": False, "distance_m": 10139.0}
    text = qol.build_quality_of_life(_match(False, distance_m=11909.0), ahj, ["solar"])["analysis_summary"]
    assert "The nearest Authority Having Jurisdiction (AHJ), Pencil Bluff CDP (approximately 6.3 miles" in text
    assert "is not rated by AreaVibes; therefore, the nearest rated AHJ, San Angelo, Texas (approximately 7.4 miles" in text


def test_grades_strengths_and_weaknesses():
    result = qol.build_quality_of_life(_match(True), None, ["solar"])
    assert [g["grade"] for g in result["grades"]][:3] == ["F", "F", "A+"]
    assert "Relative strengths include cost of living, housing and health & safety" in result["analysis_summary"]
    assert "Lower-scoring factors include amenities, commute, schools and user ratings" in result["analysis_summary"]
    assert result["table_data"][0] == {"metric": "Livability Score", "value": "73 (Excellent)"}
    assert {"metric": "Population", "value": "99,893"} in result["table_data"]


def test_no_match_says_data_unavailable():
    result = qol.build_quality_of_life(None, None, ["solar"])
    assert result["place"] is None and result["table_data"] == []
    assert "not available" in result["analysis_summary"]


def test_sql_joins_on_state_and_normalized_name():
    class Conn:
        def execute(self, query, params):
            self.sql, self.params = str(query), params

            class R:
                def scalar(self_inner):
                    return None

            return R()

    conn = Conn()
    assert qol.find_livability(conn, "public.us_places", "public.us_f_livability", 31.5, -100.4) is None
    assert "l.fips_code = c.statefp::int" in conn.sql
    assert "regexp_replace(l.city" in conn.sql and "regexp_replace(c.name" in conn.sql
    # Nearest first: no preference for larger towns (Mount Ida at 0.6 mi, not Hot Springs at 29.9 mi).
    assert "ORDER BY m.contains_site DESC, m.distance_m" in conn.sql and "min_pop" not in conn.params


def test_pdf_processor_renders_summary_and_tables():
    from reportlab.platypus import Table

    from app.api.v1.endpoints.pdf.pdf_models import Section
    from app.api.v1.endpoints.pdf.pdf_quality_of_life_processor import QualityOfLifeProcessor
    from tests.unit.pdf.helpers import make_state_manager, make_styles, paragraph_blob

    data = qol.build_quality_of_life(_match(False), None, ["datacenter"])
    section = Section(sectionName="quality-of-life", title="Quality of Life", qualityOfLifeData=data)
    flowables = QualityOfLifeProcessor(make_state_manager(), make_styles()).process_section(section)
    assert "San Angelo" in paragraph_blob(flowables)
    from app.api.v1.endpoints.pdf.pdf_quality_of_life_processor import LivabilityBadges

    assert len([f for f in flowables if isinstance(f, Table)]) == 1  # livability summary
    [badges] = [f for f in flowables if isinstance(f, LivabilityBadges)]
    assert badges.items[0] == ("73", "Livability", "#2B7BB9")
    assert dict((label, color) for _, label, color in badges.items)["Cost of Living"] == "#8DA33D"  # A+
    assert dict((label, color) for _, label, color in badges.items)["Amenities"] == "#E8533A"  # F
