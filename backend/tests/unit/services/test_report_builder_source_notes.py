"""Every figure's "Data sources" note names the sources its map actually uses, and nothing tied
to one state unless the editor fills it in for the project's state ({{map_…_source}} values)."""

import re

import pytest

from app.services.report_builder.document import builtin_template_body

TEMPLATES = {"phase1_esa": "builtin-cir-esa", "wetland": "builtin-cir-wetland"}

# Layer -> words, any of which the note must contain (a {{map_…}} value is filled by the editor
# with the source used for the site's state).
EXPECT = {
    "epsa-boundary": ["Census"],
    "adjoining-parcels": ["ReportAll"],
    "epsa:landCover": ["NLCD"],
    "epsa:contours": ["3DEP"],
    "epsa:soilData": ["SSURGO"],
    "epsa:usgsTopo": ["The National Map"],
    "epsa-features:pipelines": ["{{map_og_sources}}", "{{map_pipelines_source}}"],
    "epsa-features:oilGasWells": ["{{map_og_sources}}", "{{map_wells_og_source}}"],
    "epsa-features:transmissionLines": ["HIFLD"],
    "epsa-features:asrTowers": ["ASR"],
    "epa-facilities": ["EPA"],
    "cdl": ["Cropland Data Layer"],
    "road-labels": ["Mapbox"],
    "site-structures": ["USA Structures"],
    "historical-imagery": ["{{map_imagery}}"],
    "topo-map": ["{{map_topo}}"],
    "nlcd-year": ["NLCD"],
    "woodland": ["NLCD"],
    "site-land-cover": ["NLCD"],
    "geology": ["Geologic Map Compilation"],
    "hydric-soils": ["SSURGO"],
    "soil-property": ["SSURGO"],
    "streams": ["Hydrography", "NHD"],
    "hydrography": ["Hydrography", "NHD"],
    "slope-classes": ["3DEP"],
    "slope-map": ["3DEP"],
    "elevation-profile": ["3DEP"],
    "aquifers": ["{{map_aquifer_source}}"],
    "water-wells": ["{{map_wells_source}}"],
    "watershed": ["{{map_watershed_source}}", "WBD"],
    "wetlands": ["NWI"],
    "flood-zones": ["NFHL"],
    "regulatory-records:npl": ["{{map_npl_source}}"],
    "regulatory-records:sems": ["SEMS"],
    "regulatory-records:rcra": ["{{map_rcra_source}}"],
    "regulatory-records:rcra_large": ["{{map_rcra_large_source}}"],
    "regulatory-records:tanks": ["{{map_tanks_source}}"],
    "regulatory-records:brownfields": ["{{map_brownfields_source}}"],
    "regulatory-records:landfills": ["{{map_landfills_source}}"],
    "regulatory-records:tri": ["Toxics Release Inventory"],
    "regulatory-records:echo": ["ECHO"],
    "regulatory-records:facilities": ["Facility Registry Service", "FRS"],
    "oil-gas-wells": ["{{map_wells_og_source}}"],
    "oil-gas-pipelines": ["{{map_pipelines_source}}"],
    "radon-zones": ["Radon"],
    "critical-habitat": ["critical habitat"],
    "ecoregions": ["Ecoregions"],
    "species-ranges": ["{{map_species_source}}"],
    "conservation-lands": ["NCED"],
    "historic-resources": ["{{map_historic_source}}"],
}
BOUNDARY_KINDS = {"project-boundary", "project-parcels", "project-buffer", "project-location"}
# Opaque rasters that cover the whole frame: the base imagery doesn't show, so it isn't credited.
COVERS_FRAME = {"epsa:landCover", "cdl", "historical-imagery", "topo-map", "nlcd-year"}
# Agencies or terms that only apply in one state; they may only reach a note through a {{map_…}} value.
ONE_STATE = re.compile(r"Texas|\bRRC\b|TCEQ|TWDB|\bTHC\b|TPWD|Appraisal District", re.I)


def _figures():
    for report_type, template in TEMPLATES.items():
        for figure in builtin_template_body(template).figures:
            yield pytest.param(figure, id=f"{report_type}-{figure.figure_id}")


@pytest.mark.parametrize("figure", list(_figures()))
def test_source_note_names_every_source(figure):
    note = " ".join(n for n in figure.notes if "source" in n.lower())
    assert note, f"{figure.figure_id} has no data-source note"
    missing = []
    covered = False
    for layer in figure.map.layers:
        kind = layer.source.kind
        if kind in BOUNDARY_KINDS:
            continue
        key = f"{kind}:{layer.source.layer_key}" if kind in ("epsa", "epsa-features", "regulatory-records") else kind
        covered = covered or (key.split(":")[0] if kind != "epsa" else key) in COVERS_FRAME and layer.opacity >= 1
        words = EXPECT.get(key)
        assert words is not None, f"{figure.figure_id}: no expected source listed for {key}"
        if not any(w.lower() in note.lower() for w in words):
            missing.append(key)
    assert not missing, f"{figure.figure_id} note doesn't name the source of {missing}: {note}"
    basemap = figure.map.view.basemap or ""
    if basemap.startswith("google") and not covered:
        assert "Google" in note, f"{figure.figure_id} shows Google imagery but doesn't credit it"
    elif basemap in ("light", "outdoors", "streets"):
        assert "Mapbox" in note, f"{figure.figure_id} shows a Mapbox base map but doesn't credit it"


@pytest.mark.parametrize("figure", list(_figures()))
def test_source_note_has_no_one_state_wording(figure):
    for note in figure.notes:
        fixed = re.sub(r"\{\{[^}]*\}\}", "", note)
        assert not ONE_STATE.search(fixed), f"{figure.figure_id} names a one-state source for every project: {note}"


def test_saved_reports_lose_the_wording_that_was_not_true():
    """Reports saved with the old A5 / B6 / C6 / H5 wording are corrected when they are read."""
    from app.services.report_builder.document import ReportDocument

    data = builtin_template_body("builtin-cir-esa").model_dump(mode="json")
    old = {
        "A5": "Data sources: Parcel boundaries – {{county}} County Appraisal District via ReportAll parcel data; base imagery – Google.",
        "B6": "Data sources: O&G wells and pipelines – Railroad Commission of Texas (other states: state oil and gas regulator / PHMSA records); x.",
        "H5": "Data sources: transmission lines – HIFLD; FAA antenna structures – FCC/FAA ASR; base imagery – Google.",
        "H2": "Data sources: FAA antenna structures – FCC/FAA ASR; base imagery – Google.",
    }
    for f in data["figures"]:
        if f["figure_id"] in old:
            f["notes"][0] = old[f["figure_id"]]
    notes = {f.figure_id: f.notes[0] for f in ReportDocument.model_validate(data).figures if f.figure_id in old}
    assert notes["A5"] == "Data sources: Parcel boundaries – ReportAll parcel data ({{county}} County parcel records); base imagery – Google."
    assert notes["B6"] == "Data sources: {{map_og_sources}}; x."
    assert "road names – Mapbox" in notes["H5"]
    # H2 draws no road names, so it isn't credited with them.
    assert notes["H2"] == old["H2"]


def test_saved_appendix_f_notes_name_the_source_used():
    """F1 / F3 / F4 / F6 / H3 / H4 named the EPA source for every state; in Colorado CDPHE's records are used."""
    from app.services.report_builder.document import ReportDocument

    data = builtin_template_body("builtin-cir-esa").model_dump(mode="json")
    old = {
        "F1": "Data sources: EPA Superfund National Priorities List (SEMS NPL sites), via EPA Facility Registry Service; base imagery – Google.",
        "F3": "Data sources: EPA RCRAInfo handler records, via EPA Facility Registry Service; base imagery – Google.",
        "F4": "Data sources: EPA RCRAInfo handler records (TSD facilities, LQGs, transporters), via EPA Facility Registry Service; base imagery – Google.",
        "F6": "Data sources: EPA Cleanups in My Community (CIMC); base imagery – Google.",
        "H3": "Data sources: EPA RCRAInfo (via EPA Facility Registry Service); EPA ECHO; base imagery – Google.",
    }
    for f in data["figures"]:
        if f["figure_id"] in old:
            f["notes"][0] = old[f["figure_id"]]
    notes = {f.figure_id: f.notes[0] for f in ReportDocument.model_validate(data).figures if f.figure_id in old}
    assert notes == {
        "F1": "Data sources: {{map_npl_source}}; base imagery – Google.",
        "F3": "Data sources: {{map_rcra_source}}; base imagery – Google.",
        "F4": "Data sources: {{map_rcra_large_source}}; base imagery – Google.",
        "F6": "Data sources: {{map_brownfields_source}}; base imagery – Google.",
        "H3": "Data sources: {{map_rcra_large_source}}; EPA ECHO; base imagery – Google.",
    }


def test_saved_reports_get_cir_blue_and_the_a1_pin():
    """Reports saved before: CIR blue #2DA9DE and a project pin on A1; Phase I H2 is unchanged."""
    from app.services.report_builder.document import ReportDocument

    data = builtin_template_body("builtin-cir-esa").model_dump(mode="json")
    data["theme"].update(primary="#1E9FD8", accent="#0F7FB4", label_fill="#E3F3FB")
    for f in data["figures"]:
        if f["figure_id"] == "A1":
            f["map"]["layers"] = [l for l in f["map"]["layers"] if l["source"]["kind"] != "project-location"]
    doc = ReportDocument.model_validate(data)
    assert (doc.theme.primary, doc.theme.accent, doc.theme.label_fill) == ("#2DA9DE", "#2DA9DE", "#E6F5FB")
    a1 = next(f for f in doc.figures if f.figure_id == "A1")
    assert [l.source.kind for l in a1.map.layers].count("project-location") == 1
    h2 = next(f for f in doc.figures if f.figure_id == "H2")
    rings = sorted(round(l.source.distance_m / 1609.344, 2) for l in h2.map.layers if l.source.kind == "project-buffer")
    assert rings == [0.25, 0.5, 1, 2, 3, 5]
    # Custom colours are left alone, and a second read changes nothing.
    data["theme"].update(primary="#123456")
    assert ReportDocument.model_validate(data).theme.primary == "#123456"
    again = ReportDocument.model_validate(doc.model_dump(mode="json"))
    assert again.model_dump() == doc.model_dump()


def test_wetland_h2_searches_2_mi_then_10():
    """Wetland H2 (conservation lands): 2 mi buffer and search, 10 mi only when nothing is found."""
    from app.services.report_builder.document import ReportDocument

    mi = 1609.344
    body = builtin_template_body("builtin-cir-wetland")
    h2 = next(f for f in body.figures if f.figure_id == "H2")
    cons = next(l for l in h2.map.layers if l.source.kind == "conservation-lands")
    ring = next(l for l in h2.map.layers if l.source.kind == "project-buffer")
    assert (round(cons.source.distance_m / mi), round(cons.source.fallback_m / mi)) == (2, 10)
    assert (round(ring.source.distance_m / mi), ring.name) == (2, "2 mi Buffer")

    # A report saved with the 10 mi search and buffer is moved to the new rule and framed afresh.
    data = body.model_dump(mode="json")
    for f in data["figures"]:
        if f["figure_id"] == "H2":
            f["map"]["view"].update(center=[-108.5, 39.0], zoom=10)
            for l in f["map"]["layers"]:
                if l["source"]["kind"] in ("conservation-lands", "project-buffer"):
                    l["source"]["distance_m"] = round(10 * mi, 1)
                    l["source"].pop("fallback_m", None)
                if l["source"]["kind"] == "project-buffer":
                    l["name"] = "10 mi Buffer"
    saved = next(f for f in ReportDocument.model_validate(data).figures if f.figure_id == "H2")
    cons = next(l for l in saved.map.layers if l.source.kind == "conservation-lands")
    ring = next(l for l in saved.map.layers if l.source.kind == "project-buffer")
    assert (round(cons.source.distance_m / mi), round(cons.source.fallback_m / mi)) == (2, 10)
    assert (round(ring.source.distance_m / mi), ring.name) == (2, "2 mi Buffer")
    assert saved.map.view.center is None
