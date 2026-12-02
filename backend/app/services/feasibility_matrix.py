"""Land parcel feasibility score matrix (DDR section 2), scored from EPSA's own section data.

Mirrors the CIR DDR matrix: 11 screening criteria worth 100 points. Each
criterion is scored from metrics the report already computes; a criterion with
no data is "not evaluated" (score None) and its points are excluded, as the
DDR does ("The score of 71 does not include those parameters which are yet to
be evaluated"). The specific-yield bands are the DDR's own; the other bands are
EPSA's, set so the Bee Gary reference DDR scores the same on the same inputs.

Scoring is pure: `score_matrix(metrics, project_types)`; `extract_metrics(results)`
reads the metrics out of the report's section results.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Any, Callable, Optional

# Search radii the report's environmental analyses use (full_report_data.process_environmental_analyses).
CRITICAL_HABITAT_RADIUS_MI = 5
HISTORIC_SITES_RADIUS_MI = 2
CONSERVATION_RADIUS_MI = 2
LINE_SEARCH_RADIUS_MI = 5  # the electrical section's widest search (transmission, substations)

RATING_BANDS = ((80, "Highly feasible"), (65, "Feasible"), (50, "Feasible with constraints"), (0, "Challenging"))

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class Criterion:
    id: str
    group: str
    criterion: str
    details: str
    max: int


def _band(value: float, bands: list[tuple[float, int]], default: int) -> int:
    """First score whose upper bound the value is below (bands sorted ascending by bound)."""
    for upper, score in bands:
        if value < upper:
            return score
    return default


def _distance(miles: float) -> str:
    return "adjacent to the site" if miles < 0.05 else f"{miles:,.2f} mi from the site"


def _n(count: int, singular: str, plural: Optional[str] = None) -> str:
    """"1 tower" / "2 towers": the count with the noun in the matching number."""
    return f"{count} {singular if count == 1 else plural or singular + 's'}"


def _join(items: list[str]) -> str:
    return items[0] if len(items) == 1 else ", ".join(items[:-1]) + " and " + items[-1]


def _fmt(v: Optional[float], unit: str = "", digits: int = 1) -> str:
    if v is None:
        return "-"
    return f"{v:,.{digits}f}{unit}" if digits else f"{v:,.0f}{unit}"


# --------------------------------------------------------------------------- criteria
# Each scorer: metrics -> (score or None, remarks)


def _energy(m: dict, types: list[str]) -> tuple[Optional[int], str]:
    if "solar" in types and m.get("specific_yield") is not None:
        y = m["specific_yield"]
        score = _band(y, [(1500, 5), (1700, 6), (1800, 7), (1900, 8), (2000, 9)], 10)
        return score, (f"Specific yield {_fmt(y, ' kWh/kWp/yr', 0)}. Scale (kWh/kWp/yr): <1,500 = 5; "
                       "1,500-1,700 = 6; 1,700-1,800 = 7; 1,800-1,900 = 8; 1,900-2,000 = 9; >=2,000 = 10.")
    if m.get("nri_rating"):
        rating = str(m["nri_rating"]).lower()
        score = 10 if "very low" in rating else 9 if "relatively low" in rating else 7 if "moderate" in rating \
            else 5 if "relatively high" in rating else 3 if "very high" in rating else None
        if score is not None:
            return score, f"FEMA National Risk Index rated \"{m['nri_rating']}\"."
    return None, "Energy yield / climate risk data not available."


def _interconnection(m: dict, types: list[str]) -> tuple[Optional[int], str]:
    d = m.get("nearest_line_miles")
    if d is None and not m.get("line_within_1mi"):
        return None, "Electrical infrastructure data not available."
    if d is None:  # distribution features carry no distance, only "within 1 mile"
        score, where = 10, "within 1 mi of the site"
    else:
        score, where = 10 - _band(d, [(0.25, 0), (1, 1), (3, 3), (5, 5)], 7), _distance(d)
    if m.get("no_line_found"):
        parts = [f"No distribution or transmission line or substation within {LINE_SEARCH_RADIUS_MI} miles of the site"]
    else:
        parts = [f"Nearest {m.get('nearest_line_kind') or 'line'} {where}"
                 + (f" ({m['nearest_line_kv']:g} kV)" if m.get("nearest_line_kv") else "")]
    cap, need = m.get("hosting_capacity_mw"), m.get("project_ac_mw")
    if cap is not None:
        parts.append(f"hosting capacity {_fmt(cap, ' MW')}")
        if need and cap < need:
            score -= 3
            parts.append(f"below the {_fmt(need, ' MW')} project")
    elif "datacenter" not in types:
        score -= 1
        parts.append("hosting capacity not published")
    sub_cap = m.get("substation_capacity_mw")
    if sub_cap is not None and need and sub_cap < need:
        score -= 2
        parts.append(f"substation capacity {_fmt(sub_cap, ' MW')} (upgrades likely)")
    if m.get("queue_count"):
        parts.append(f"{_n(m['queue_count'], 'active interconnection queue project')} nearby")
    return max(score, 1), "; ".join(parts) + "."


def _wetland(m: dict, _t) -> tuple[Optional[int], str]:
    pct = m.get("wetland_pct")
    if pct is None:
        return None, "Wetland data not available."
    score = 10 if pct <= 0 else _band(pct, [(2, 9), (5, 8), (10, 6), (25, 4)], 2)
    acres = m.get("wetland_acres")
    return score, (f"~{_fmt(acres, ' acres', 2)} of wetlands ({_fmt(pct, '%')} of the site)."
                   if pct > 0 else "No mapped wetlands within the site.")


def _species(m: dict, _t) -> tuple[Optional[int], str]:
    if m.get("critical_habitat_count") is None and m.get("state_habitat_within") is None:
        return None, "T&E species data not available."
    within, nearby = m.get("critical_habitat_within") or 0, m.get("critical_habitat_count") or 0
    score = 1 if within else 3 if nearby else 5
    remarks = (f"{_n(within, 'federal critical habitat area')} within the site." if within else
               f"{_n(nearby, 'federal critical habitat area')} within a {CRITICAL_HABITAT_RADIUS_MI}-mile radius, "
               "none within the site." if nearby else
               f"No federal critical habitat within a {CRITICAL_HABITAT_RADIUS_MI}-mile radius.")
    state_within = m.get("state_habitat_within") or 0
    if state_within:
        score = max(score - 1, 1)
        remarks += f" {_n(state_within, 'state-mapped habitat area')} {'overlaps' if state_within == 1 else 'overlap'} the site."
    return score, remarks


def _archaeology(m: dict, _t) -> tuple[Optional[int], str]:
    n = m.get("historic_sites_count")
    if n is None:
        return None, "Archaeological data not available."
    if m.get("historic_sites_within"):
        return 1, f"{_n(m['historic_sites_within'], 'historic/archaeological site')} within the site."
    score = 5 if n == 0 else 4 if n < 10 else 3
    radius = f"a {HISTORIC_SITES_RADIUS_MI}-mile radius"
    return score, (f"No historic or archaeological sites within {radius}." if n == 0
                   else f"{_n(n, 'historic/archaeological site')} within {radius}, none within the site.")


def _flood(m: dict, _t) -> tuple[Optional[int], str]:
    pct = m.get("flood_pct")
    if pct is None:
        return None, "FEMA flood data not available."
    score = 5 if pct <= 0 else _band(pct, [(5, 4), (15, 3), (40, 2)], 1)
    return score, ("No Special Flood Hazard Area within the site." if pct <= 0
                   else f"{_fmt(pct, '%')} of the site lies within FEMA flood zones.")


def _conservation(m: dict, _t) -> tuple[Optional[int], str]:
    if m.get("easement_count") is None:
        return None, "Conservation easement data not available."
    if m.get("easement_within"):
        return 1, "A conservation easement lies within the site."
    d = m.get("easement_nearest_miles")
    if not m["easement_count"]:
        return 5, f"No conservation easements within a {CONSERVATION_RADIUS_MI}-mile radius."
    score = 3 if d is not None and d <= 1 else 4
    closest = "" if d is None else f", the closest {_fmt(d, ' mi', 2)} away"
    return score, (f"{_n(m['easement_count'], 'easement')} within a {CONSERVATION_RADIUS_MI}-mile radius{closest}; "
                   "none within the site.")


def _topography(m: dict, _t) -> tuple[Optional[int], str]:
    pct = m.get("slope_lt10_pct")
    if pct is None:
        return None, "Topography data not available."
    score = 9 if pct >= 95 else _band(pct, [(50, 2), (70, 4), (85, 6)], 8)
    return score, f"{_fmt(pct, '%')} of the site has slopes below 10%."


def _geotech(m: dict, _t) -> tuple[Optional[int], str]:
    high, hydric = m.get("corrosivity_high_pct"), m.get("hydric_pct")
    if high is None and hydric is None:
        return None, "Soil data not available."
    score, parts = 10, []
    if high is not None:
        score -= 4 if high > 50 else 2 if high > 25 else 1 if high > 10 else 0
        parts.append(f"{_fmt(high, '%')} of the site highly corrosive to steel")
    if hydric is not None:
        score -= 3 if hydric > 50 else 2 if hydric > 25 else 0
        parts.append(f"{_fmt(hydric, '%')} hydric soils")
    return max(score, 1), "; ".join(parts).capitalize() + "."


def _incentives(m: dict, _t) -> tuple[Optional[int], str]:
    flags = {k: m.get(k) for k in ("low_income", "energy_community", "opportunity_zone")}
    if all(v is None for v in flags.values()):
        return None, "Financial incentive data not available."
    names = {"low_income": "low-income community", "energy_community": "energy community", "opportunity_zone": "opportunity zone"}
    yes = [names[k] for k, v in flags.items() if v]
    return 2 + len(yes), ("Qualifies as " + ", ".join(yes) + "." if yes else "No IRA bonus or opportunity-zone eligibility identified.")


def _houses(m: dict, _t) -> tuple[Optional[int], str]:
    n = m.get("buildings_within")
    if n is None:
        return None, "Nearby houses not evaluated."
    return (5, "No structures within the site.") if n == 0 else (4 if n <= 2 else 3, f"{_n(n, 'structure')} within the site.")


# Land cost per acre (USD, county market value from ReportAll): cheaper land scores higher.
# EPSA's own bands; the DDR leaves this criterion unscored.
VALUATION_BANDS = [(5_000, 5), (10_000, 4), (20_000, 3), (50_000, 2)]


def _valuation(m: dict, _t) -> tuple[Optional[int], str]:
    per_acre = m.get("market_value_per_acre")
    if per_acre is None:
        return None, "No market value in the county record for the parcels."
    score = _band(per_acre, VALUATION_BANDS, 1)
    return score, (f"County market value ${per_acre:,.0f}/acre across {_n(m.get('valued_parcels') or 0, 'parcel')} "
                   f"(${m.get('market_value_total', 0):,.0f} over {_fmt(m.get('valued_acres'), ' acres')}). "
                   "Scale ($/acre): <5,000 = 5; 5,000-10,000 = 4; 10,000-20,000 = 3; 20,000-50,000 = 2; >=50,000 = 1.")


def _aviation(m: dict, _t) -> tuple[Optional[int], str]:
    if m.get("faa_obstacles") is None and m.get("fcc_towers") is None and m.get("notice_verdict") is None:
        return None, "Aviation and communication data not available."
    if m.get("notice_verdict") == "required":
        return 1, "The project exceeds the FAA notice criteria (Form 7460-1 required)."
    n = (m.get("faa_obstacles") or 0) + (m.get("fcc_towers") or 0)
    score = 5 if n == 0 else 4 if n <= 2 else 3 if n <= 4 else 2
    remarks = f"{_n(m.get('fcc_towers') or 0, 'FCC tower')} and {_n(m.get('faa_obstacles') or 0, 'FAA obstruction')} within 2 miles"
    if m.get("notice_verdict") == "not_required":
        remarks += "; FAA notice not required"
    return score, remarks + "."


def _connectivity(m: dict, _t) -> tuple[Optional[int], str]:
    d = m.get("nearest_road_miles")
    if d is None:
        return None, "Site access data not available."
    score = _band(d, [(0.1, 5), (0.5, 4), (1, 3), (3, 2)], 1)
    road = m.get("nearest_road_name")
    return score, f"Nearest road{f' ({road})' if road else ''} {_distance(d)}."


def _plants(m: dict, _t) -> tuple[Optional[int], str]:
    n = m.get("power_plant_count")
    if n is None:
        return None, "Power plant data not available."
    score = 3 if n == 0 else 4 if n <= 2 else 5
    cap = m.get("power_plant_mw")
    radius = f"a {m['power_plant_radius_miles']:g}-mile radius" if m.get("power_plant_radius_miles") else "the search radius"
    return score, (f"{_n(n, 'operating power plant')} within {radius}" + (f", {_fmt(cap, ' MW', 0)} in total." if cap else ".")
                   if n else f"No operating power plants within {radius}.")


CRITERIA: list[tuple[Criterion, Callable]] = [
    (Criterion("energy", "Solar Radiation Resource & Local Climate Data Assessment", "Energy Resource & Climate",
               "Expected energy yield (kWh/kWp/yr) for solar; natural hazard risk (NRI) otherwise", 10), _energy),
    (Criterion("interconnection", "Interconnection & T/L Review", "Interconnection",
               "Distance to the existing distribution/transmission network, hosting capacity, active queue", 10), _interconnection),
    (Criterion("wetland", "Environmental Due Diligence", "Wetlands", "Presence and share within the site", 10), _wetland),
    (Criterion("species", "Environmental Due Diligence", "Threatened & Endangered Species",
               "Federal critical habitat and state-mapped habitat", 5), _species),
    (Criterion("archaeology", "Environmental Due Diligence", "Archaeological Significance",
               "National and state historic inventories", 5), _archaeology),
    (Criterion("flood", "Environmental Due Diligence", "FEMA Flood Maps / Plains", "Share of the site in Special Flood Hazard Areas", 5), _flood),
    (Criterion("conservation", "Environmental Due Diligence", "Land Reserve / Conservation",
               "Easements on or near the site", 5), _conservation),
    (Criterion("topography", "Topography", "Topography", "Land contour profile and terrain usability (slope < 10%)", 10), _topography),
    (Criterion("geotech", "Geo Technical", "Geo Technical", "Soil corrosivity and hydric soils", 10), _geotech),
    (Criterion("incentives", "Local Incentives", "Local Incentives", "Low-income, energy community and opportunity zone eligibility", 5), _incentives),
    (Criterion("houses", "Proximity to houses / living spaces", "Proximity to Houses", "Structures within the site", 5), _houses),
    (Criterion("valuation", "Land & Property Valuation", "Land & Property Valuation", "Parcel tax & property valuation", 5), _valuation),
    (Criterion("aviation", "FAA / FCC Check", "FAA / FCC", "FAA obstructions, FCC towers and the FAA notice criteria", 5), _aviation),
    (Criterion("connectivity", "Land Connectivity", "Land Connectivity", "Distance to the nearest road", 5), _connectivity),
    (Criterion("plants", "Proximity to existing power plants", "Existing Power Plants",
               "Operating plants in the vicinity (grid strength, HV line loading)", 5), _plants),
]


def score_matrix(metrics: dict[str, Any], project_types: list[str]) -> dict[str, Any]:
    rows = []
    for c, scorer in CRITERIA:
        score, remarks = scorer(metrics, project_types)
        if score is not None:
            score = max(0, min(c.max, int(score)))
        rows.append({"id": c.id, "group": c.group, "criterion": c.criterion, "details": c.details,
                     "max": c.max, "score": score, "remarks": remarks})
    total = sum(r["score"] for r in rows if r["score"] is not None)
    evaluated = sum(r["max"] for r in rows if r["score"] is not None)
    rating = next(label for floor, label in RATING_BANDS if total >= floor)
    pending = [r["criterion"] for r in rows if r["score"] is None]
    summary = (
        "The identified land has been evaluated against the established screening criteria, scored from the "
        f"data in this report. The parcel has a feasibility score of {total} out of 100."
    )
    if pending:
        summary += f" {_join(pending)} {'has' if len(pending) == 1 else 'have'} not yet been evaluated."
    weakest = sorted((r for r in rows if r["score"] is not None), key=lambda r: r["score"] / r["max"])[:2]
    if weakest and weakest[0]["score"] / weakest[0]["max"] < 0.7:
        summary += " The main constraints are " + " and ".join(r["criterion"].lower() for r in weakest
                                                               if r["score"] / r["max"] < 0.7) + "."
    return {"criteria": rows, "total_score": total, "max_evaluated": evaluated, "total_max": 100,
            "rating": rating, "analysis_summary": summary}


# --------------------------------------------------------------------------- metrics from section results


def _block(results: dict, key: str) -> dict:
    """A section result as a dict ({} when missing, failed or not a dict)."""
    value = results.get(key)
    if isinstance(value, dict) and isinstance(value.get("data"), dict) and set(value) <= {"data", "timing"}:
        value = value["data"]  # chunked storage shape {"data": ..., "timing": ...}
    return value if isinstance(value, dict) and "error" not in value else {}


def _money(value: Any) -> Optional[float]:
    """"$1,234" / 1234 -> 1234.0; "-", "", None, 0 -> None."""
    try:
        amount = float(str(value).replace("$", "").replace(",", "").strip())
    except (TypeError, ValueError):
        return None
    return amount if amount > 0 else None


def _num(value: Any) -> Optional[float]:
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _features(fc: Any) -> list:
    if not isinstance(fc, dict):
        return []
    return [f for f in fc.get("features") or [] if isinstance(f, dict)]


def _props(feature: dict) -> dict:
    return feature.get("properties") or {}


def extract_metrics(results: dict[str, Any]) -> dict[str, Any]:
    """Read the matrix metrics out of the report's section results (paths per the section response models)."""
    m: dict[str, Any] = {}
    cmap = _block(results, "constraint_map_analysis")
    areas = cmap.get("areasAcres") or {}
    site_acres = _num(areas.get("boundary"))

    ey = _block(results, "energy_yield_analysis")
    m["specific_yield"] = _num(ey.get("specific_yield_kwh_kwp"))
    m["nri_rating"] = (_block(results, "fema_nri_analysis").get("national_risk_index") or {}).get("rating")

    el = _block(results, "electrical")
    dist = _features(el.get("distribution_1mi"))
    trans = _features(el.get("transmission_5mi"))
    subs = _features(el.get("substations_5mi"))
    if dist:
        # Distribution features carry no distance; they are within 1 mile, nearest first.
        m["line_within_1mi"] = True
        m["nearest_line_kind"] = "distribution line"
        m["nearest_line_kv"] = _num(_props(dist[0]).get("voltage_kv"))
        caps = [c for c in (_num(_props(f).get("hosting_capacity_kw")) for f in dist) if c is not None]
        m["hosting_capacity_mw"] = max(caps) / 1000.0 if caps else None
    elif trans:
        m["nearest_line_miles"] = _num(_props(trans[0]).get("distance_from_edge"))
        m["nearest_line_kind"] = "transmission line"
        kv = _num(_props(trans[0]).get("voltage"))
        m["nearest_line_kv"] = kv if kv and kv > 0 else None
    elif subs:
        m["nearest_line_miles"] = _num(_props(subs[0]).get("distance_from_edge"))
        m["nearest_line_kind"] = "substation"
    elif el:
        # Nothing within the search: scored as at its edge, but no distance is reported.
        m["nearest_line_miles"] = float(LINE_SEARCH_RADIUS_MI)
        m["no_line_found"] = True
    system = (ey.get("energy_summary") or {}).get("system_configuration") or {}
    design = _block(results, "system_design_equipment")
    m["project_ac_mw"] = _num(design.get("ac_capacity_mw")) or _num(system.get("ac_capacity_mw")) \
        or _num(el.get("capacity_mw_ac"))
    if isinstance(el.get("interconnection_queue"), list):
        m["queue_count"] = len(el["interconnection_queue"])

    env = _block(results, "environmental_due_diligence")

    def env_block(key):
        b = env.get(key)
        return b if isinstance(b, dict) and "error" not in b else None

    fw, sw = env_block("federal_wetlands_analysis"), env_block("state_wetlands_analysis")
    if (fw or sw) and site_acres:
        acres = max(_num((fw or {}).get("total_acres")) or 0.0, _num((sw or {}).get("total_acres")) or 0.0)
        m["wetland_acres"], m["wetland_pct"] = acres, acres / site_acres * 100
    te = env_block("te_species_analysis")
    if te is not None:
        habitats = te.get("critical_habitats") or []
        m["critical_habitat_count"] = len(habitats)
        # Distances are from the site centre; 0 means the habitat covers it.
        m["critical_habitat_within"] = sum(1 for h in habitats if _num(_props(h).get("distance_miles")) == 0)
    ss = env_block("state_species_analysis")
    if ss and ss.get("datasets") and ss["datasets"][0].get("status") == "covered":
        m["state_habitat_within"] = int(ss["datasets"][0].get("within_site_count") or 0)
    arch = env_block("archaeological_analysis")
    if arch is not None:
        m["historic_sites_count"] = int(arch.get("national_count") or 0) + int(arch.get("state_count") or 0)
        m["historic_sites_within"] = sum(
            1 for f in arch.get("site_features") or [] if _num(_props(f).get("distance_miles")) == 0
        )
    fema = env_block("fema_analysis")
    if fema is not None and site_acres:
        m["flood_pct"] = (_num(fema.get("total_acres")) or 0.0) / site_acres * 100
    cons = env_block("conservation_analysis")
    if cons is not None:
        easements = cons.get("conservation_features") or []
        dists = [d for d in (_num(_props(f).get("distance_miles")) for f in easements) if d is not None]
        m["easement_count"] = len(easements)
        m["easement_nearest_miles"] = min(dists) if dists else None
        m["easement_within"] = bool(dists) and min(dists) == 0

    topo = _block(results, "topography")
    if topo:
        classes = {}
        for key in ("lt10", "gt10to15", "gt15"):
            # Every part of a class carries the class total; take the largest valid figure.
            areas = [a for a in (_num(_props(f).get("areaAcreage") or _props(f).get("area_acres")
                                      or _props(f).get("acres")) for f in _features(topo.get(key)))
                     if a is not None and a == a and a >= 0]
            classes[key] = max(areas) if areas else 0.0
        total = sum(classes.values())
        if total > 0:
            m["slope_lt10_pct"] = classes["lt10"] / total * 100
        else:
            logger.warning("Feasibility: topography present but no slope acreage (keys %s)", sorted(topo))

    # Land & property valuation: county market value per acre over the valued parcels.
    parcels = _block(results, "land_ownership_details").get("parcels") or []
    value_total = acres_total = 0.0
    valued = 0
    for parcel in parcels if isinstance(parcels, list) else []:
        if not isinstance(parcel, dict):
            continue
        value = _money(parcel.get("total_market_value")) or _money(parcel.get("land_market_value"))
        acres = _num(parcel.get("acres"))
        if value and acres and acres > 0:
            value_total += value
            acres_total += acres
            valued += 1
    if valued:
        m["market_value_per_acre"] = value_total / acres_total
        m["market_value_total"] = value_total
        m["valued_acres"] = acres_total
        m["valued_parcels"] = valued

    units = [_props(f) for f in _features(_block(results, "soil_survey").get("geojson"))]
    if units:
        m["corrosivity_high_pct"] = sum(
            _num(u.get("Percent_of_AOI")) or 0.0 for u in units
            if str(u.get("corsteel_rating") or "").strip().lower() == "high"
        )
        m["hydric_pct"] = sum(
            (_num(u.get("Percent_of_AOI")) or 0.0) * (_num(u.get("hydric_value")) or 0.0) / 100.0 for u in units
        )

    fi = _block(results, "financial_incentives")
    if fi:
        labels = [str(_props(f).get("symbology") or "").lower() for f in _features(fi.get("energyCommunity"))]
        m["energy_community"] = any("likely" in s and "qualif" in s and "unlikely" not in s for s in labels)
        m["low_income"] = bool(_features(fi.get("lowIncome")))
        m["opportunity_zone"] = bool(_features(fi.get("opportunityZones")))

    if cmap:
        m["buildings_within"] = sum(
            1 for f in _features(cmap.get("geojson")) if _props(f).get("constraintType") == "buildings"
        )

    av = _block(results, "aviation_communication_compliance")
    if av:
        m["faa_obstacles"] = int(av.get("total_obstacles") or 0)
        verdict = (av.get("notice_criteria") or {}).get("verdict")
        m["notice_verdict"] = verdict if verdict in ("required", "not_required") else None
    fcc = _block(results, "fcc")
    if fcc:
        m["fcc_towers"] = int(fcc.get("total_towers") or 0)

    road = _block(results, "site_access").get("nearestRoad") or {}
    # A failed road lookup reports 0.0 miles, so require a road name.
    if road.get("name") not in (None, "", "-", "N/A"):
        m["nearest_road_miles"] = _num(road.get("distance (miles)"))
        m["nearest_road_name"] = road.get("name")

    pp = _block(results, "power_plants")
    if pp:
        plants = _features(pp.get("powerplants"))
        m["power_plant_count"] = int(pp.get("total_powerplants") or len(plants))
        m["power_plant_mw"] = sum(_num(_props(p).get("capacity_mw")) or 0.0 for p in plants) or None
        m["power_plant_radius_miles"] = _num(pp.get("search_radius_miles"))
    return {k: v for k, v in m.items() if v is not None}
