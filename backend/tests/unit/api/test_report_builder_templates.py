"""Report Builder templates: built-ins, cloning, editing, white-label themes and reports from templates."""

import io

import pymupdf
from PIL import Image

from app.models.report_builder_document import ReportBuilderTemplate
from app.services.report_builder.document import ReportDocument
from app.services.report_builder.storage import project_file_path, template_file_path
from tests.unit.api.test_report_builder_documents import (  # noqa: F401 - fixtures
    cir_user,
    client,
    projects,
    store,
)

API = "/api/v1/report-builder"


def _logo_png() -> bytes:
    buf = io.BytesIO()
    Image.new("RGBA", (300, 120), (200, 30, 30, 255)).save(buf, format="PNG")
    return buf.getvalue()


async def _clone(client, source="builtin-blank", name="Acme white label"):
    response = await client.post(f"{API}/templates", json={"name": name, "clone_from": source})
    assert response.status_code == 201, response.text
    return response.json()


async def test_lists_builtins_first(client):
    templates = (await client.get(f"{API}/templates")).json()["templates"]
    ids = [t["id"] for t in templates]
    assert ids[:6] == [
        "builtin-cir-esa",
        "builtin-solargistix-esa",
        "builtin-cir-biological",
        "builtin-cir-cultural",
        "builtin-cir-wetland",
        "builtin-blank",
    ]
    assert [t["report_type"] for t in templates[:6]] == ["phase1_esa", "phase1_esa", "biological", "cultural", "wetland", "phase1_esa"]
    assert (templates[2]["figure_count"], templates[3]["figure_count"], templates[4]["figure_count"]) == (28, 33, 32)
    cir = templates[0]
    assert cir["builtin"] is True
    assert cir["figure_count"] == 71 and cir["section_count"] == 8
    assert cir["theme"]["primary"] == "#2DA9DE"


async def test_builtins_are_read_only(client):
    body = (await client.get(f"{API}/templates/builtin-blank")).json()["body"]
    save = await client.put(f"{API}/templates/builtin-blank", json={"base_version": 0, "name": "x", "body": body})
    assert save.status_code == 403
    assert (await client.delete(f"{API}/templates/builtin-blank")).status_code == 403


async def test_clone_edit_and_conflict(client):
    created = await _clone(client, "builtin-cir-esa", "CIR copy")
    assert created["builtin"] is False and created["version"] == 1
    body = created["body"]
    body["theme"].update({"name": "Acme Renewables", "wordmark": "ACME", "primary": "#112233", "logo_builtin": None})
    body["sections"] = [{"key": "A", "title": "Appendix A – Maps"}, {"key": "X", "title": "Appendix X – Extra"}]
    body["figures"] = [f for f in body["figures"] if f["appendix"] == "A"][:2]
    body["figures"].append({**body["figures"][0], "uid": "extra", "figure_id": "X1", "appendix": "X", "title": "Extra"})

    saved = await client.put(
        f"{API}/templates/{created['id']}", json={"base_version": 1, "name": "Acme", "description": "d", "body": body}
    )
    assert saved.status_code == 200, saved.text
    assert saved.json()["version"] == 2

    stale = await client.put(
        f"{API}/templates/{created['id']}", json={"base_version": 1, "name": "Acme", "body": body}
    )
    assert stale.status_code == 409

    loaded = (await client.get(f"{API}/templates/{created['id']}")).json()
    assert loaded["name"] == "Acme"
    assert [s["key"] for s in loaded["body"]["sections"]] == ["A", "X"]
    assert loaded["figure_count"] == 3
    assert loaded["body"]["theme"]["primary"] == "#112233"


async def test_template_rejects_figures_in_missing_sections(client):
    created = await _clone(client)
    body = created["body"]
    body["figures"][0]["appendix"] = "Z"
    response = await client.put(f"{API}/templates/{created['id']}", json={"base_version": 0, "name": "x", "body": body})
    assert response.status_code == 422


async def test_delete_template(client):
    created = await _clone(client)
    assert (await client.delete(f"{API}/templates/{created['id']}")).status_code == 204
    assert (await client.get(f"{API}/templates/{created['id']}")).status_code == 404


async def test_templates_of_another_organization_are_hidden(client, db_session):
    created = await _clone(client)
    row = db_session.query(ReportBuilderTemplate).filter_by(id=created["id"]).one()
    row.organization_id = "another-org"
    db_session.commit()
    assert (await client.get(f"{API}/templates/{created['id']}")).status_code == 404
    listed = (await client.get(f"{API}/templates")).json()["templates"]
    assert created["id"] not in [t["id"] for t in listed]


async def test_logo_upload_only_images(client, store):
    created = await _clone(client)
    bad = await client.post(
        f"{API}/templates/{created['id']}/files", files={"file": ("x.pdf", b"%PDF-1.4", "application/pdf")}
    )
    assert bad.status_code == 415
    broken = await client.post(
        f"{API}/templates/{created['id']}/files", files={"file": ("x.png", b"not an image", "image/png")}
    )
    assert broken.status_code == 422
    ok = await client.post(f"{API}/templates/{created['id']}/files", files={"file": ("logo.png", _logo_png(), "image/png")})
    assert ok.status_code == 201
    file_id = ok.json()["file_id"]
    assert template_file_path(created["id"], file_id) in store.files
    download = await client.get(f"{API}/templates/{created['id']}/files/{file_id}")
    assert download.content == _logo_png()


async def test_report_from_white_label_template_copies_theme_and_logo(client, store):
    created = await _clone(client)
    logo_id = (
        await client.post(f"{API}/templates/{created['id']}/files", files={"file": ("l.png", _logo_png(), "image/png")})
    ).json()["file_id"]
    body = created["body"]
    body["theme"].update({"name": "Acme", "wordmark": "ACME", "primary": "#AA0000", "logo_file_id": logo_id})
    body["title_block"]["client"] = "Acme Client"
    await client.put(f"{API}/templates/{created['id']}", json={"base_version": 1, "name": "Acme", "body": body})

    report = await client.post(f"{API}/projects/p1/report", json={"template_id": created["id"]})
    assert report.status_code == 201, report.text
    document = report.json()["document"]
    assert document["template_id"] == created["id"] and document["template_name"] == "Acme"
    assert document["theme"]["primary"] == "#AA0000"
    assert document["title_block"]["client"] == "Acme Client"
    assert document["title_block"]["project"] == "Vial BESS, Hill County, TX"
    assert [f["figure_id"] for f in document["figures"]] == ["A1"]
    new_logo = document["theme"]["logo_file_id"]
    assert new_logo and new_logo != logo_id  # copied into the project
    assert project_file_path("p1", new_logo) in store.files

    pdf = await client.post(f"{API}/projects/p1/report/render", json={"document": document})
    assert pdf.status_code == 200
    with pymupdf.open(stream=pdf.content, filetype="pdf") as doc:
        assert len(doc[0].get_images()) >= 1  # the logo, on the contents page too
        assert len(doc[1].get_images()) >= 1
        assert "Acme Client" in doc[1].get_text()


async def test_save_report_as_template_strips_project_details(client):
    document = (await client.post(f"{API}/projects/p1/report")).json()["document"]
    document["figures"][0]["map"]["snapshot_file_id"] = "a" * 32 + ".png"
    document["figures"][0]["map"]["view"]["center"] = [-97, 32]
    document["figures"][0]["map"]["layers"].append(
        {"name": "Site KMZ", "source": {"kind": "kmz", "file_id": "b" * 32 + ".kmz"}}
    )
    await client.put(f"{API}/projects/p1/report", json={"base_version": 1, "document": document})

    created = await client.post(f"{API}/templates", json={"name": "From Vial", "from_project_id": "p1"})
    assert created.status_code == 201, created.text
    body = created.json()["body"]
    first = body["figures"][0]
    assert first["map"]["snapshot_file_id"] is None
    assert first["map"]["view"]["center"] is None
    assert all(layer["source"]["kind"] != "kmz" for layer in first["map"]["layers"])
    assert body["title_block"]["project"] == ""
    assert len(body["figures"]) == 71


async def test_save_as_template_needs_access(client):
    response = await client.post(f"{API}/templates", json={"name": "x", "from_project_id": "private"})
    assert response.status_code == 404


def test_version_1_documents_are_upgraded():
    old = {
        "brand": "solargistix",
        "appendices": {"B": "Appendix B", "A": "Appendix A"},
        "figures": [{"figure_id": "A1", "title": "t", "appendix": "A"}],
    }
    doc = ReportDocument.model_validate(old)
    assert doc.theme.name == "Solargistix"
    assert [s.key for s in doc.sections] == ["A", "B"]
    assert doc.schema_version == 2


async def test_variables_fill_in_on_the_pdf(client):
    document = (await client.post(f"{API}/projects/p1/report")).json()["document"]
    assert document["title_block"]["location"] == "Hill County, TX"
    document["title_block"]["client"] = "Artin Energy"
    document["variables"] = [{"key": "acreage", "label": "Site acreage", "value": "42 ac"}]
    document["figures"][0]["title"] = "{{client}} Site – {{acreage}}"
    document["figures"][0]["notes"] = ["Located in {{location}}; prepared for {{Client}} by {{company}}. {{nope}}"]
    pdf = await client.post(f"{API}/projects/p1/report/render", json={"document": document, "figure_uid": document["figures"][0]["uid"]})
    assert pdf.status_code == 200, pdf.text
    with pymupdf.open(stream=pdf.content, filetype="pdf") as doc:
        text = doc[0].get_text()
    assert "Artin Energy Site" in text and "42 ac" in text
    assert "Hill County, TX" in text and "Cleantech Industry Resources" in text
    assert "{{nope}}" in text  # unknown names are left as written


def test_missing_project_facts_are_left_out_of_the_printed_note():
    # USS Sky Ranch: ReportAll has no land cover for the parcel, so there is no site_description.
    from app.services.report_builder.document import figure_to_page, new_report_document

    doc = new_report_document("Sky Ranch")
    b1 = next(f for f in doc.figures if f.figure_id == "B1")
    b1.notes = [
        "Data sources: ReportAll.",
        "{{site_description}} Desktop screening only; boundaries are approximate.",
        "{{map_wetlands}}",
        "See {{nope}}.",
    ]
    notes = figure_to_page(doc, b1, 4).notes
    assert notes == ["Data sources: ReportAll.", "Desktop screening only; boundaries are approximate.", "See {{nope}}."]


def test_variable_keys_must_be_unique_and_not_built_in():
    import pytest as _pytest

    base = {"figures": [], "sections": [{"key": "A", "title": "A"}]}
    with _pytest.raises(ValueError):
        ReportDocument.model_validate({**base, "variables": [{"key": "client", "value": "x"}]})
    with _pytest.raises(ValueError):
        ReportDocument.model_validate({**base, "variables": [{"key": "a", "value": "1"}, {"key": "a", "value": "2"}]})



def test_figure_map_facts_fill_its_own_notes():
    from app.services.report_builder.document import figure_to_page, new_report_document

    doc = new_report_document("Vial")
    b3 = next(f for f in doc.figures if f.figure_id == "B3")
    b3.map_facts = {"map_land_cover": "Land cover in the map area is mainly cropland and grassland."}
    page = figure_to_page(doc, b3, 8)
    assert page.notes[1] == "Land cover in the map area is mainly cropland and grassland."
    other = next(f for f in doc.figures if f.figure_id == "B2")
    assert "{{map_land_cover}}" not in " ".join(figure_to_page(doc, other, 7).notes)


def test_phase1_catalogue_maps_follow_the_cir_deck():
    from app.services.report_builder.document import builtin_template_body

    doc = builtin_template_body("builtin-cir-esa")
    by_id = {f.figure_id: f for f in doc.figures}

    def kinds(fid):
        return [(l.source.kind, l.source.layer_key) for l in by_id[fid].map.layers]

    # ASTM search rings with nearby wells and pipelines, framed on the 3 mi ring.
    b6 = by_id["B6"]
    rings = [l for l in b6.map.layers if l.source.kind == "project-buffer"]
    assert [round(l.source.distance_m / 1609.344, 2) for l in rings] == [3, 2, 1, 0.5, 0.25]
    assert b6.map.view.fit_to == rings[0].id
    assert ("epsa-features", "oilGasWells") in kinds("B6") and ("epsa-features", "pipelines") in kinds("B6")
    # EPA facilities as labelled pins within 5 mi, and the generated note.
    facilities = [l for l in b6.map.layers if l.source.kind == "epa-facilities"]
    assert [(l.name, round(l.source.distance_m / 1609.344)) for l in facilities] == [("Industrial Facility", 5)]
    assert "{{map_land_uses}}" in b6.notes
    # EPSA layers where EPSA has the data.
    assert ("epsa", "soilData") in kinds("D3")
    # Surface water, wetlands and flood zones from USGS, USFWS and FEMA, with generated notes.
    assert kinds("E3") == [("watershed", None), ("project-boundary", None)]
    assert kinds("E4") == [("wetlands", None), ("project-boundary", None)] and "{{map_wetlands}}" in by_id["E4"].notes
    assert kinds("E5") == [("flood-zones", None), ("project-boundary", None)] and "{{map_flood}}" in by_id["E5"].notes
    assert kinds("E6") == [("watershed", None), ("hydrography", None), ("wetlands", "riverine"), ("project-boundary", None)]
    # Database searches show their ASTM search distance and the records around it.
    assert kinds("F2") == [("project-buffer", None), ("regulatory-records", "sems"), ("project-boundary", None)]
    f2_ring = by_id["F2"].map.layers[0]
    assert f2_ring.name == "0.5 mi ASTM Search Distance" and by_id["F2"].map.view.fit_to == f2_ring.id
    assert "{{map_sems}}" in by_id["F2"].notes
    assert [k for k, _ in kinds("F10")] == ["oil-gas-wells", "project-buffer", "project-boundary"]
    assert kinds("F11")[0] == ("oil-gas-wells", "injection")
    # F12 as on the CIR figure: the zones and the site dot only, framed on the state's counties.
    assert kinds("F12") == [("radon-zones", None)] and "{{map_radon}}" in by_id["F12"].notes
    assert by_id["F12"].map.view.fit_to == by_id["F12"].map.layers[0].id and by_id["F12"].map.view.basemap == "none"
    assert kinds("F13")[0] == ("oil-gas-pipelines", None) and "{{map_pipelines}}" in by_id["F13"].notes
    # Species screening and historic resources from USFWS, EPA, NCED / PAD-US, NPS and THC.
    assert [k for k, _ in kinds("G1")] == ["critical-habitat", "project-boundary"]
    assert [k for k, _ in kinds("G5")] == ["historic-resources", "project-buffer", "project-boundary"]
    assert "{{map_species}}" in by_id["G3"].notes
    # Crop types from the USDA Cropland Data Layer, with the boundary in black on top.
    assert kinds("B4") == [("cdl", "2025"), ("project-boundary", None)]
    assert "{{map_crops}}" in by_id["B4"].notes
    # Buildings as labelled pins within 0.5 mi, road names, and the generated note.
    assert kinds("B5") == [("road-labels", None), ("site-structures", None), ("project-boundary", None)]
    assert "{{map_structures}}" in by_id["B5"].notes
    # Historical imagery of each review year, named in the note.
    assert kinds("C1") == [("historical-imagery", "1985"), ("project-boundary", None)]
    assert kinds("C2.1") == [("historical-imagery", "1995"), ("project-boundary", None)]
    assert "{{map_imagery}}" in by_id["C1"].notes[0]
    # The USGS topographic map of each review year, named in the note.
    assert kinds("C4.1") == [("topo-map", "1985"), ("project-boundary", None)]
    assert kinds("C4.5") == [("topo-map", "2022"), ("project-boundary", None)]
    assert "{{map_topo}}" in by_id["C4.2"].notes[0]
    # Annual NLCD land cover of each review year, with the class shares in the note.
    assert kinds("C5.1") == [("nlcd-year", "1985"), ("project-boundary", None)]
    assert kinds("C5.7") == [("nlcd-year", "2024"), ("project-boundary", None)]
    assert "{{map_land_cover}}" in by_id["C5.3"].notes
    # Structures, wells, transmission lines and woodland, with the site review note.
    assert [k for k, _ in kinds("C6")] == ["woodland", "epsa-features", "epsa-features", "site-structures", "project-boundary"]
    assert "{{map_site_review}}" in by_id["C6"].notes
    # Geologic units, with the unit the site lies on (D1) and its rocks (D2).
    assert kinds("D1") == [("geology", None), ("project-boundary", None)]
    assert "{{map_geology}}" in by_id["D1"].notes and "{{map_geology_detail}}" in by_id["D2"].notes
    # Soil map units with streams, and the units within the site.
    assert kinds("D3") == [("epsa", "soilData"), ("streams", None), ("project-boundary", None)]
    assert "{{map_soils}}" in by_id["D3"].notes
    # Hydric rating of the units on the site, with streams.
    assert kinds("D4") == [("hydric-soils", None), ("streams", None), ("project-boundary", None)]
    assert "{{map_hydric}}" in by_id["D4"].notes and "{{map_soil_survey}}" in by_id["D4"].notes[0]
    # Slope classes within the site, with each class's share.
    assert kinds("D5") == [("slope-classes", None), ("project-boundary", None)]
    assert "{{map_slope}}" in by_id["D5"].notes
    # Elevation profiles N–S and E–W, with the note.
    assert kinds("D6.1") == [("elevation-profile", "ns"), ("project-boundary", None)]
    assert kinds("D6.2") == [("elevation-profile", "ew"), ("project-boundary", None)]
    assert "{{map_profile}}" in by_id["D6.2"].notes
    # The 3DEP slope map with a terrain note.
    assert kinds("D7") == [("slope-map", None), ("project-boundary", None)]
    assert "{{map_terrain}}" in by_id["D7"].notes
    # Aquifers, with the aquifers beneath the site in the note.
    assert kinds("D8") == [("aquifers", None), ("project-boundary", None)]
    assert "{{map_aquifers}}" in by_id["D8"].notes
    # Groundwater wells within 1 mi, with the note.
    assert kinds("D9") == [("water-wells", None), ("project-boundary", None)]
    assert "{{map_wells}}" in by_id["D9"].notes
    # The topographic base with NHD surface water, and the hydrography note.
    assert kinds("E1") == [("epsa", "usgsTopo"), ("hydrography", None), ("project-boundary", None)]
    assert "{{map_hydrography}}" in by_id["E1"].notes
    # The same layers over a wider view, with the drainage note.
    assert kinds("E2") == [("epsa", "usgsTopo"), ("hydrography", None), ("project-boundary", None)]
    assert "{{map_drainage}}" in by_id["E2"].notes
    # Every figure keeps the deck's title and has a data-source note.
    assert by_id["F13"].title == "Pipelines"
    assert all(f.notes and f.notes[0].startswith("Data sources") for f in doc.figures if f.figure_id >= "B4")


def test_a_busy_figure_keeps_all_its_map_facts():
    # H4 works out 16 facts (wells, pipelines, flood, wetlands, sources, Appendix H concerns).
    import pytest
    from app.services.report_builder.document import MAX_MAP_FACTS, Figure

    facts = {f"map_fact_{i}": "x" * 500 for i in range(16)}
    figure = Figure(figure_id="H4", title="Potential Migration Pathway Map", appendix="H", map_facts=facts)
    assert len(figure.map_facts) == 16 and all(len(v) == 400 for v in figure.map_facts.values())
    with pytest.raises(ValueError):
        Figure(figure_id="H4", title="t", appendix="H", map_facts={f"k{i}": "v" for i in range(MAX_MAP_FACTS + 1)})


def test_map_picture_fingerprint_and_failed_layers_are_kept_but_not_in_templates():
    from app.services.report_builder.document import FigureMap, new_report_document, strip_project_details

    m = FigureMap(snapshot_file_id="0123456789abcdef0123456789abcdef.jpg", snapshot_key="0123456789abcdef", load_errors=["Elevation Profile (W-E): " + "x" * 300])
    assert m.snapshot_key == "0123456789abcdef" and len(m.load_errors[0]) == 200
    doc = new_report_document("Sky Ranch")
    doc.figures[0].map.snapshot_key = "0123456789abcdef"
    doc.figures[0].map.load_errors = ["Elevation Profile (W-E): Failed to fetch"]
    stripped = strip_project_details(doc).figures[0].map
    assert stripped.snapshot_key is None and stripped.load_errors == []


def test_oil_gas_source_note_follows_the_state():
    """B6 / C6 no longer name the Railroad Commission of Texas for every state; old notes are upgraded."""
    from app.services.report_builder.document import ReportDocument, builtin_template_body, printed_text

    body = builtin_template_body("builtin-cir-esa")
    b6 = next(f for f in body.figures if f.figure_id == "B6")
    assert "{{map_og_sources}}" in b6.notes[0] and "Texas" not in b6.notes[0]

    data = body.model_dump(mode="json")
    old = "O&G wells and pipelines – Railroad Commission of Texas (other states: state oil and gas regulator / PHMSA records)"
    for f in data["figures"]:
        if f["figure_id"] == "B6":
            f["notes"][0] = f"Data sources: {old}; industrial facilities – US EPA."
    upgraded = ReportDocument.model_validate(data)
    note = next(f for f in upgraded.figures if f.figure_id == "B6").notes[0]
    assert note == "Data sources: {{map_og_sources}}; industrial facilities – US EPA."
    # Before the map has loaded, the blank source leaves no stray punctuation.
    assert printed_text(note, {}) == "Data sources: industrial facilities – US EPA."
    assert printed_text(note, {"map_og_sources": "O&G wells – state oil and gas regulator well records"}).startswith(
        "Data sources: O&G wells – state oil and gas regulator well records; industrial"
    )


def test_long_map_notes_end_at_a_sentence():
    """A map note over 400 characters ends at its last full sentence, not mid-word ("mapped within th")."""
    from app.services.report_builder.document import clip_sentences

    note = "No O&G well records are mapped within 3 mi. " + "211 industrial facilities lie about 0.1-5.0 mi away. " * 7 + "No well or facility is mapped within the site."
    assert len(note) > 400
    clipped = clip_sentences(note, 400)
    assert len(clipped) <= 400 and clipped.endswith("away.")
    assert clip_sentences("word " * 100, 40).endswith("…")
    assert clip_sentences("short.", 400) == "short."
