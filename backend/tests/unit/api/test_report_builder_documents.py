"""Report Builder: per-project appendix report documents, files and rendering."""

import io

import pymupdf
import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from PIL import Image

from app.api.v1.endpoints import report_builder as rb
from app.core.config import settings
from app.core.database import Base
from app.models.report_builder_document import ReportBuilderDocument, ReportBuilderReport, ReportBuilderTemplate
from app.services.report_builder.document import new_report_document
from app.services.report_builder.catalogue import FIGURES
from app.services.report_builder.storage import MemoryReportFileStore
from tests.conftest import _apply_auth_and_db_overrides

BASE = "/api/v1/report-builder/projects"


@pytest.fixture
def cir_user(mock_current_user):
    return mock_current_user.model_copy(
        update={"organizationId": settings.CIR_ORGANIZATION_ID, "firstName": "Rajnish", "lastName": "Kumar"}
    )


@pytest.fixture
def projects(cir_user, monkeypatch):
    data = {
        "p1": {
            "projectName": "Vial BESS",
            "userId": cir_user.userId,
            "projectLocation": {"county": "Hill", "state_code": "TX"},
        },
        "shared": {"projectName": "Shared", "userId": "someone-else", "sharedWith": [cir_user.userId]},
        "private": {"projectName": "Not mine", "userId": "someone-else"},
    }

    async def fake_get_document(collection, doc_id):
        assert collection == "projects"
        return data.get(doc_id)

    monkeypatch.setattr(rb.DatabaseService, "get_document", fake_get_document)
    rb._ACCESS_CACHE.clear()
    yield data
    rb._ACCESS_CACHE.clear()


@pytest.fixture
def store():
    return MemoryReportFileStore()


def _build_app(user, db_session, store) -> FastAPI:
    Base.metadata.create_all(
        bind=db_session.get_bind(),
        tables=[ReportBuilderDocument.__table__, ReportBuilderReport.__table__, ReportBuilderTemplate.__table__],
    )
    app = FastAPI()
    app.include_router(rb.router, prefix="/api/v1/report-builder")
    _apply_auth_and_db_overrides(app, user, db_session)
    app.dependency_overrides[rb.get_report_file_store] = lambda: store
    return app


@pytest.fixture
async def client(cir_user, db_session, store, projects):
    transport = ASGITransport(app=_build_app(cir_user, db_session, store))
    async with AsyncClient(transport=transport, base_url="http://testserver") as c:
        yield c


def _png_bytes() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (400, 225), (40, 110, 60)).save(buf, format="PNG")
    return buf.getvalue()


async def test_report_is_404_until_created(client):
    response = await client.get(f"{BASE}/p1/report")
    assert response.status_code == 404


async def test_create_starts_with_full_catalogue_and_project_details(client):
    response = await client.post(f"{BASE}/p1/report")
    assert response.status_code == 201
    body = response.json()
    assert body["version"] == 1
    document = body["document"]
    assert [f["figure_id"] for f in document["figures"]] == [fid for fid, _ in FIGURES]
    assert len(document["figures"]) == 71
    assert document["title_block"]["project"] == "Vial BESS, Hill County, TX"
    assert document["title_block"]["prepared_by"] == "RK"
    a1, a3, b1 = document["figures"][0], document["figures"][2], document["figures"][5]
    # A1 frames the state, with EPSA's state and county outlines on Google imagery with labels.
    assert [layer["name"] for layer in a1["map"]["layers"]] == ["State Boundary", "County Boundary", "Project Location"]
    assert [layer["source"]["boundary_level"] for layer in a1["map"]["layers"][:2]] == ["state", "county"]
    assert [layer["source"]["kind"] for layer in a1["map"]["layers"]] == ["epsa-boundary", "epsa-boundary", "project-location"]
    assert a1["map"]["view"]["fit_to"] == a1["map"]["layers"][0]["id"]
    assert a1["map"]["view"]["basemap"] == "google-hybrid"
    # A3: the assessment area is the project boundary itself (no rings), zoomed to the site.
    assert [(layer["name"], layer["source"]["kind"]) for layer in a3["map"]["layers"]] == [
        ("Project Boundary and Assessment Area", "project-boundary")
    ]
    assert a3["map"]["view"]["fit_to"] is None
    # A5: adjoining parcels (yellow) around the project parcel (red), framed on the neighbours.
    a5 = document["figures"][4]
    assert [(layer["name"], layer["source"]["kind"]) for layer in a5["map"]["layers"]] == [
        ("Surrounding Parcels", "adjoining-parcels"),
        ("Project Parcel & Assessment Area", "project-boundary"),
    ]
    assert a5["map"]["view"]["fit_to"] == a5["map"]["layers"][0]["id"]
    # Other figures start with the project boundary.
    assert b1["map"]["layers"][0]["source"]["kind"] == "project-boundary"
    # B1 shows the site in its setting: about a mile of land around the boundary.
    assert b1["figure_id"] == "B1"
    assert b1["map"]["view"]["context_m"] == pytest.approx(1609.344)
    assert b1["map"]["layers"][0]["name"] == "Project Boundary and Assessment Area"
    # B2: EPSA's NLCD layer under a black boundary, over the same area as B1.
    b2 = document["figures"][6]
    assert b2["figure_id"] == "B2"
    assert [(layer["source"]["kind"], layer["source"].get("layer_key")) for layer in b2["map"]["layers"]] == [
        ("epsa", "landCover"),
        ("project-boundary", None),
    ]
    assert b2["map"]["layers"][1]["color"] == "#000000"
    assert b2["map"]["view"]["context_m"] == pytest.approx(1609.344)
    assert "{{site_description}}" in b2["notes"][1]
    # B3: the same land-cover map over about 3 miles around the site; note 2 comes from the map.
    b3 = document["figures"][7]
    assert b3["figure_id"] == "B3"
    assert [layer["source"].get("layer_key") for layer in b3["map"]["layers"]] == ["landCover", None]
    assert b3["map"]["view"]["context_m"] == pytest.approx(3 * 1609.344)
    assert b3["notes"][1] == "{{map_land_cover}}"
    assert [sec["key"] for sec in document["sections"]] == list("ABCDEFGH")
    assert document["sections"][-1]["title"].startswith("Appendix H")
    assert document["theme"]["name"] == "Cleantech Industry Resources"
    assert document["template_id"] == "builtin-cir-esa"

    again = await client.post(f"{BASE}/p1/report")
    assert again.status_code == 409


async def test_save_bumps_version_and_detects_conflicts(client):
    created = (await client.post(f"{BASE}/p1/report")).json()
    document = created["document"]
    document["figures"][0]["title"] = "Edited title"

    saved = await client.put(f"{BASE}/p1/report", json={"base_version": 1, "document": document})
    assert saved.status_code == 200
    assert saved.json()["version"] == 2

    stale = await client.put(f"{BASE}/p1/report", json={"base_version": 1, "document": document})
    assert stale.status_code == 409
    detail = stale.json()["detail"]
    assert detail["version"] == 2
    assert detail["document"]["figures"][0]["title"] == "Edited title"

    forced = await client.put(f"{BASE}/p1/report", json={"base_version": 0, "document": document})
    assert forced.json()["version"] == 3

    loaded = (await client.get(f"{BASE}/p1/report")).json()
    assert loaded["version"] == 3
    assert loaded["document"]["figures"][0]["title"] == "Edited title"


async def test_shared_projects_work_and_others_are_refused(client):
    assert (await client.post(f"{BASE}/shared/report")).status_code == 201
    assert (await client.get(f"{BASE}/private/report")).status_code == 403
    assert (await client.get(f"{BASE}/missing/report")).status_code == 404


async def test_other_organizations_are_refused(mock_current_user, db_session, store, projects):
    transport = ASGITransport(app=_build_app(mock_current_user, db_session, store))
    async with AsyncClient(transport=transport, base_url="http://testserver") as c:
        assert (await c.get(f"{BASE}/p1/report")).status_code == 403


async def test_upload_and_download_file(client, store):
    response = await client.post(f"{BASE}/p1/files", files={"file": ("map.png", _png_bytes(), "image/png")})
    assert response.status_code == 201
    file_id = response.json()["file_id"]
    assert file_id.endswith(".png")
    download = await client.get(f"{BASE}/p1/files/{file_id}")
    assert download.status_code == 200
    assert download.headers["content-type"] == "image/png"
    assert download.content == _png_bytes()


async def test_upload_rejects_unknown_types_and_bad_ids(client):
    bad = await client.post(f"{BASE}/p1/files", files={"file": ("notes.txt", b"hello", "text/plain")})
    assert bad.status_code == 415
    assert (await client.get(f"{BASE}/p1/files/..%2F..%2Fsecret.png")).status_code == 404
    assert (await client.get(f"{BASE}/p1/files/{'a' * 32}.png")).status_code == 404


def _link_target(link: dict) -> int:
    """The 0-based page a contents link opens.

    PyMuPDF 1.x reports reportlab's named destinations as LINK_NAMED with a 1-based page string;
    2.x resolves them to LINK_GOTO with a 0-based page number.
    """
    if link["kind"] == pymupdf.LINK_NAMED and isinstance(link["page"], str):
        return int(link["page"]) - 1
    return int(link["page"])


async def test_render_uses_stored_map_and_numbers_included_figures(client):
    document = (await client.post(f"{BASE}/p1/report")).json()["document"]
    file_id = (await client.post(f"{BASE}/p1/files", files={"file": ("m.png", _png_bytes(), "image/png")})).json()[
        "file_id"
    ]
    document["start_page"] = 41
    document["figures"][0]["include"] = False  # A1 left out
    document["figures"][1]["map"]["snapshot_file_id"] = file_id  # A2 has a captured map
    document["figures"][1]["map"]["width_m"] = 16000

    whole = await client.post(f"{BASE}/p1/report/render", json={"document": document})
    assert whole.status_code == 200
    with pymupdf.open(stream=whole.content, filetype="pdf") as pdf:
        assert pdf.page_count == 71  # the contents page, then the 70 included figures
        contents = pdf[0].get_text()
        assert "APPENDICES" in contents and "Page | 41" in contents
        assert ".....42" in contents  # Appendix A starts at A2, the page after the contents
        links = pdf[0].get_links()
        assert len(links) == len(document["sections"]) and _link_target(links[0]) == 1  # A row -> A2, the page after the contents
        first = pdf[1].get_text()
        assert "Figure A2:" in first and "Page | 42" in first and "1 mi" in first
        assert len(pdf[1].get_images()) >= 1

    a3 = document["figures"][2]["uid"]
    single = await client.post(f"{BASE}/p1/report/render?download=true", json={"document": document, "figure_uid": a3})
    assert single.headers["content-disposition"].startswith("attachment")
    with pymupdf.open(stream=single.content, filetype="pdf") as pdf:
        assert pdf.page_count == 1  # one figure: no contents page
        assert "Page | 43" in pdf[0].get_text()

    document["contents"]["include"] = False  # without the contents page the figures start at 41
    whole = await client.post(f"{BASE}/p1/report/render", json={"document": document})
    with pymupdf.open(stream=whole.content, filetype="pdf") as pdf:
        assert pdf.page_count == 70
        assert "Figure A2:" in pdf[0].get_text() and "Page | 41" in pdf[0].get_text()


async def test_render_chosen_sections_keeps_page_numbers(client):
    document = (await client.post(f"{BASE}/p1/report")).json()["document"]
    document["start_page"] = 41
    d_figures = [f for f in document["figures"] if f["include"] and f["appendix"] == "D"]
    before_d = sum(1 for f in document["figures"] if f["include"] and f["appendix"] < "D")
    response = await client.post(f"{BASE}/p1/report/render", json={"document": document, "sections": ["D"]})
    assert response.status_code == 200
    with pymupdf.open(stream=response.content, filetype="pdf") as pdf:
        assert pdf.page_count == 1 + len(d_figures)  # the contents page, then section D only
        contents = pdf[0].get_text()
        assert "Appendix D" in contents and "Appendix A" not in contents
        first_d = 41 + 1 + before_d  # its number in the whole report
        assert f".....{first_d}" in contents
        assert f"Figure {d_figures[0]['figure_id']}:" in pdf[1].get_text() and f"Page | {first_d}" in pdf[1].get_text()

    nothing = await client.post(f"{BASE}/p1/report/render", json={"document": document, "sections": []})
    assert nothing.status_code == 422


async def test_render_with_nothing_included_is_422(client):
    document = (await client.post(f"{BASE}/p1/report")).json()["document"]
    for figure in document["figures"]:
        figure["include"] = False
    response = await client.post(f"{BASE}/p1/report/render", json={"document": document})
    assert response.status_code == 422


async def test_list_reports_shows_started_projects(client):
    assert (await client.get("/api/v1/report-builder/reports")).json() == {"reports": []}
    await client.post(f"{BASE}/p1/report")
    reports = (await client.get("/api/v1/report-builder/reports")).json()["reports"]
    assert [r["project_id"] for r in reports] == ["p1"]
    assert reports[0]["version"] == 1


async def test_boundaries_come_from_epsa_tables(client, monkeypatch):
    calls = []

    def fake_boundary(db, level, state, county=None):
        calls.append((level, state, county))
        return {"type": "FeatureCollection", "features": [{"type": "Feature", "properties": {"name": "Hill"}, "geometry": None}]}

    monkeypatch.setattr(rb, "boundary_geojson", fake_boundary)
    state = await client.get("/api/v1/report-builder/boundaries", params={"level": "state", "state": "TX"})
    assert state.status_code == 200 and state.headers["content-type"].startswith("application/geo+json")
    county = await client.get("/api/v1/report-builder/boundaries", params={"level": "county", "state": "TX", "county": "Hill"})
    assert county.json()["features"][0]["properties"]["name"] == "Hill"
    assert calls == [("state", "TX", None), ("county", "TX", "Hill")]
    missing = await client.get("/api/v1/report-builder/boundaries", params={"level": "county", "state": "TX"})
    assert missing.status_code == 422


async def test_boundaries_are_cir_only(mock_current_user, db_session, store, projects):
    transport = ASGITransport(app=_build_app(mock_current_user, db_session, store))
    async with AsyncClient(transport=transport, base_url="http://testserver") as c:
        response = await c.get("/api/v1/report-builder/boundaries", params={"level": "state", "state": "TX"})
    assert response.status_code == 403


_SQUARE = {
    "type": "FeatureCollection",
    "features": [
        {
            "type": "Feature",
            "properties": {"parcel_id": "121862"},
            "geometry": {"type": "Polygon", "coordinates": [[[0, 0], [0, 1], [1, 1], [1, 0], [0, 0]]]},
        }
    ],
}


async def test_adjoining_parcels_endpoint(client, monkeypatch):
    calls = []

    async def fake(boundary, exclude_ids=()):
        calls.append((boundary["features"][0]["properties"]["parcel_id"], list(exclude_ids)))
        return {"type": "FeatureCollection", "features": [{"type": "Feature", "properties": {"parcel_id": "9"}, "geometry": None}]}

    monkeypatch.setattr(rb, "adjoining_parcels", fake)
    url = "/api/v1/report-builder/adjoining-parcels"
    ok = await client.post(url, json={"boundary": _SQUARE, "exclude_ids": ["121862"]})
    assert ok.status_code == 200 and ok.headers["content-type"].startswith("application/geo+json")
    assert ok.json()["features"][0]["properties"]["parcel_id"] == "9"
    assert calls == [("121862", ["121862"])]
    empty = await client.post(url, json={"boundary": {"type": "FeatureCollection", "features": []}})
    assert empty.status_code == 422

    async def down(boundary, exclude_ids=()):
        raise rb.ParcelTilesUnavailable("The parcel data service did not answer")

    monkeypatch.setattr(rb, "adjoining_parcels", down)
    unavailable = await client.post(url, json={"boundary": _SQUARE})
    assert unavailable.status_code == 503


async def test_project_access_is_checked_once_a_minute(client, projects, monkeypatch):
    reads = []
    original = rb.DatabaseService.get_document

    async def counting(collection, doc_id):
        reads.append(doc_id)
        return await original(collection, doc_id)

    monkeypatch.setattr(rb.DatabaseService, "get_document", counting)
    await client.post(f"{BASE}/p1/report")
    await client.get(f"{BASE}/p1/report")
    await client.get(f"{BASE}/p1/report")
    assert reads.count("p1") == 1
    # Refusals are never cached.
    for _ in range(2):
        assert (await client.get(f"{BASE}/private/report")).status_code == 403
    assert reads.count("private") == 2


async def test_patch_saves_only_the_changed_figure(client):
    created = (await client.post(f"{BASE}/p1/report")).json()
    document = created["document"]
    figure = {**document["figures"][1], "title": "Patched title"}
    patched = await client.patch(
        f"{BASE}/p1/report",
        json={"base_version": 1, "fields": {"start_page": 5}, "figures": {"changed": {figure["uid"]: figure}}},
    )
    assert patched.status_code == 200 and patched.json()["version"] == 2
    stored = (await client.get(f"{BASE}/p1/report")).json()["document"]
    assert stored["figures"][1]["title"] == "Patched title"
    assert stored["start_page"] == 5
    assert [f["uid"] for f in stored["figures"]] == [f["uid"] for f in document["figures"]]

    # Reorder and remove by sending the new order of uids.
    order = [f["uid"] for f in stored["figures"]][1:]
    order[0], order[1] = order[1], order[0]
    moved = await client.patch(f"{BASE}/p1/report", json={"base_version": 2, "figures": {"order": order}})
    assert moved.status_code == 200
    assert [f["uid"] for f in (await client.get(f"{BASE}/p1/report")).json()["document"]["figures"]] == order


async def test_patch_checks_version_and_shape(client):
    created = (await client.post(f"{BASE}/p1/report")).json()
    uid = created["document"]["figures"][0]["uid"]
    stale = await client.patch(f"{BASE}/p1/report", json={"base_version": 7, "fields": {"start_page": 2}})
    assert stale.status_code == 409
    assert stale.json()["detail"]["version"] == 1
    unknown = await client.patch(f"{BASE}/p1/report", json={"base_version": 1, "figures": {"order": [uid, "nope"]}})
    assert unknown.status_code == 422
    invalid = await client.patch(f"{BASE}/p1/report", json={"base_version": 1, "fields": {"start_page": -3}})
    assert invalid.status_code == 422
    assert (await client.get(f"{BASE}/p1/report")).json()["version"] == 1  # nothing saved


# ---------------------------------------------------------------- report types


async def test_one_report_of_each_type_per_project(client):
    esa = await client.post(f"{BASE}/p1/reports/phase1_esa")
    bio = await client.post(f"{BASE}/p1/reports/biological")
    cultural = await client.post(f"{BASE}/p1/reports/cultural")
    assert (esa.status_code, bio.status_code, cultural.status_code) == (201, 201, 201)
    assert bio.json()["report_type"] == "biological"
    assert bio.json()["document"]["report_type"] == "biological"
    assert bio.json()["document"]["template_id"] == "builtin-cir-biological"
    assert len(bio.json()["document"]["figures"]) == 28
    assert len(cultural.json()["document"]["figures"]) == 33
    assert (await client.post(f"{BASE}/p1/reports/cultural")).status_code == 409
    # The old path is the Phase I ESA report.
    assert (await client.get(f"{BASE}/p1/report")).json()["report_type"] == "phase1_esa"
    listed = (await client.get("/api/v1/report-builder/reports")).json()["reports"]
    assert sorted(r["report_type"] for r in listed if r["project_id"] == "p1") == ["biological", "cultural", "phase1_esa"]
    assert (await client.get(f"{BASE}/p1/reports/nonsense")).status_code == 422


async def test_template_must_match_report_type(client):
    wrong = await client.post(f"{BASE}/p1/reports/cultural", json={"template_id": "builtin-cir-esa"})
    assert wrong.status_code == 422
    assert "Phase I ESA template" in wrong.json()["detail"]


async def test_saves_keep_each_report_separate_and_typed(client):
    await client.post(f"{BASE}/p1/reports/phase1_esa")
    bio = (await client.post(f"{BASE}/p1/reports/biological")).json()
    figure = {**bio["document"]["figures"][0], "title": "Bio only"}
    patched = await client.patch(
        f"{BASE}/p1/reports/biological",
        json={"base_version": 1, "fields": {"report_type": "cultural"}, "figures": {"changed": {figure["uid"]: figure}}},
    )
    assert patched.status_code == 200 and patched.json()["report_type"] == "biological"
    stored = (await client.get(f"{BASE}/p1/reports/biological")).json()["document"]
    assert stored["figures"][0]["title"] == "Bio only"
    assert stored["report_type"] == "biological"  # a report never changes type
    assert (await client.get(f"{BASE}/p1/reports/phase1_esa")).json()["document"]["figures"][0]["title"] != "Bio only"


async def test_bio_and_cultural_maps_come_prefilled(client):
    cultural = (await client.post(f"{BASE}/p1/reports/cultural")).json()["document"]
    by_id = {f["figure_id"]: f for f in cultural["figures"]}
    c1 = by_id["C1"]
    assert [l["source"].get("layer_key") or l["source"]["kind"] for l in c1["map"]["layers"]] == [
        "archaeologicalPlaces",
        "project-buffer",
        "project-boundary",
    ]
    assert c1["map"]["view"]["fit_to"] == c1["map"]["layers"][1]["id"]  # framed on the 5 mi ring
    assert [f["figure_id"] for f in cultural["figures"] if f["figure_id"].startswith("D1")] == [
        "D1.1", "D1.2", "D1.3", "D1.4", "D1.5", "D1.6", "D1.7"
    ]
    assert by_id["D1.2"]["title"] == "Historic Topographic Maps - 1985"
    assert [s["key"] for s in cultural["sections"]] == list("ABCDE")
    bio = (await client.post(f"{BASE}/p1/reports/biological")).json()["document"]
    a3 = next(f for f in bio["figures"] if f["figure_id"] == "A3")
    rings = [l["source"]["distance_m"] for l in a3["map"]["layers"] if l["source"]["kind"] == "project-buffer"]
    assert rings == pytest.approx([m * 1609.344 for m in (5, 3, 2, 1, 0.5, 0.25)], rel=1e-3)


async def test_wetland_report_follows_the_cosper_deck(client):
    created = await client.post(f"{BASE}/p1/reports/wetland")
    assert created.status_code == 201
    wetland = created.json()["document"]
    assert wetland["template_id"] == "builtin-cir-wetland"
    assert [s["key"] for s in wetland["sections"]] == list("ABCDEFGHI")
    assert wetland["contents"]["footer"] == "Wetland Delineation (Desktop Report)"
    by_id = {f["figure_id"]: f for f in wetland["figures"]}
    assert len(by_id) == 32
    assert by_id["C6.2"]["title"] == "Historic Topography - 2013"
    topo = by_id["C6.2"]["map"]["layers"][0]["source"]
    assert (topo["kind"], topo["layer_key"]) == ("topo-map", "2013")
    # D2–D10: the site's soil map units classed by one SSURGO property each (D4 is the hydric rating).
    soil = {fid: f["map"]["layers"][0]["source"].get("layer_key") for fid, f in by_id.items() if f["map"]["layers"][0]["source"]["kind"] == "soil-property"}
    assert soil == {
        "D2": "corrosivity", "D3": "ph", "D5": "hydgrp", "D6": "kfactor", "D7": "flooding",
        "D8": "watertable", "D9": "bedrock", "D10": "farmland",
    }
    assert "{{map_soil_ph}}" in by_id["D3"]["notes"]
    assert by_id["D4"]["map"]["layers"][0]["source"]["kind"] == "hydric-soils"
    # D1 fills each map unit on the site; B1 clips land cover to the site; C1 is the tinted hillshade.
    d1 = by_id["D1"]["map"]["layers"][1]["source"]
    assert (d1["kind"], d1["layer_key"]) == ("soil-property", "mapunit")
    assert by_id["B1"]["map"]["layers"][0]["source"]["kind"] == "site-land-cover"
    assert "{{map_site_land_cover}}" in by_id["B1"]["notes"]
    c1 = by_id["C1"]["map"]["layers"][0]["source"]
    assert (c1["kind"], c1["layer_key"]) == ("slope-map", "tinted")
    a1 = by_id["A1"]
    assert a1["map"]["view"]["fit_to"] == a1["map"]["layers"][0]["id"]  # framed on the county
    assert a1["map"]["layers"][0]["source"]["boundary_level"] == "county"


async def test_existing_phase1_report_is_copied_from_the_old_table(client, db_session, cir_user):
    legacy = ReportBuilderDocument(
        project_id="p1",
        organization_id=cir_user.organizationId,
        created_by=cir_user.userId,
        updated_by=cir_user.userId,
        version=7,
        document=new_report_document("Vial BESS").model_dump(mode="json"),
    )
    db_session.add(legacy)
    db_session.commit()
    listed = (await client.get("/api/v1/report-builder/reports")).json()["reports"]
    assert [(r["project_id"], r["report_type"], r["version"]) for r in listed] == [("p1", "phase1_esa", 7)]
    got = (await client.get(f"{BASE}/p1/reports/phase1_esa")).json()
    assert got["version"] == 7 and got["document"]["report_type"] == "phase1_esa"
    assert db_session.query(ReportBuilderReport).filter_by(project_id="p1").count() == 1
    saved = await client.patch(f"{BASE}/p1/report", json={"base_version": 7, "fields": {"start_page": 3}})
    assert saved.status_code == 200 and saved.json()["version"] == 8
    db_session.refresh(legacy)
    assert legacy.version == 7  # the old row is left as it was
    assert (await client.post(f"{BASE}/p1/reports/phase1_esa")).status_code == 409


async def test_render_word_is_editable_with_linked_contents(client):
    import io

    from docx import Document as WordDocument

    from app.services.report_builder.word_export import _pages

    document = (await client.post(f"{BASE}/p1/report")).json()["document"]
    for figure in document["figures"][6:]:
        figure["include"] = False  # keep the test quick: A1-A5 and B1
    document["start_page"] = 40

    response = await client.post(f"{BASE}/p1/report/render?format=docx", json={"document": document})
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("application/vnd.openxmlformats-officedocument.wordprocessingml")
    assert response.headers["content-disposition"] == 'attachment; filename="Appendix_figures.docx"'
    word = WordDocument(io.BytesIO(response.content))
    xml = word.element.xml
    # Real Word text, not pictures of pages.
    assert "APPENDICES" in xml and ".....41" in xml and ".....46" in xml  # A starts at 41, B at 46
    assert "Page | 40" in xml and "Page | 46" in xml
    assert "Figure No." in xml and "NOTES &amp; DATA SOURCES" in xml
    assert "Avenir Next LT Pro" in xml and "AvenirNext LT Pro" not in xml
    assert xml.count('w:anchor="appendix_A"') == 2 and xml.count('w:anchor="appendix_B"') == 2  # label and number
    pages = _pages(word)
    assert len(pages) == 7  # contents page, then A1-A5 and B1
    page_xml = ["".join(block.xml for block in page) for page in pages]
    assert 'w:name="appendix_A"' in page_xml[1] and 'w:name="appendix_B"' in page_xml[6]


async def test_render_word_without_contents_page(client):
    import io

    from docx import Document as WordDocument

    document = (await client.post(f"{BASE}/p1/report")).json()["document"]
    for figure in document["figures"][2:]:
        figure["include"] = False
    document["contents"]["include"] = False
    response = await client.post(f"{BASE}/p1/report/render?format=docx", json={"document": document})
    word = WordDocument(io.BytesIO(response.content))
    xml = word.element.xml
    assert "APPENDICES" not in xml and "w:hyperlink" not in xml
    assert "Figure A1" in xml and "Figure A2" in xml


async def test_render_word_falls_back_to_page_pictures(client, monkeypatch):
    import io

    from docx import Document as WordDocument

    from app.services.report_builder import word_export

    def broken(_pdf):
        raise RuntimeError("conversion failed")

    monkeypatch.setattr(word_export, "_pdf_to_docx", broken)
    document = (await client.post(f"{BASE}/p1/report")).json()["document"]
    for figure in document["figures"][2:]:
        figure["include"] = False
    response = await client.post(f"{BASE}/p1/report/render?format=docx", json={"document": document})
    assert response.status_code == 200
    word = WordDocument(io.BytesIO(response.content))
    assert len(word.sections) == 2 and len(word.inline_shapes) == 3  # logo, then one picture per page
    assert 'w:anchor="appendix_A"' in word.element.xml
