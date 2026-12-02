"""Unit tests for constraint map KML export.

The KML document lists one folder per constraint type, so a constraint that is
computed but never named in the template is silently dropped from the export.
These tests pin the folder set against the constraint types the generator emits.
"""

import io
import re
import zipfile

import pytest
from PIL import Image

from app.api.v1.endpoints.geoprocessing import (
    build_constraint_map_kmz,
    convert_geometry_to_kml,
    generate_constraint_map_kml,
    generate_feature_style,
    generate_kml_features,
)
from app.services.kmz_export import kmz_filename

SQUARE = {
    "type": "Polygon",
    "coordinates": [
        [
            [-122.1, 37.4],
            [-122.0, 37.4],
            [-122.0, 37.5],
            [-122.1, 37.5],
            [-122.1, 37.4],
        ]
    ],
}

LINE = {
    "type": "LineString",
    "coordinates": [[-122.1, 37.4], [-122.0, 37.5]],
}

# A buildable area with a constraint punched out of its middle.
HOLE = [
    [-122.07, 37.43],
    [-122.03, 37.43],
    [-122.03, 37.47],
    [-122.07, 37.47],
    [-122.07, 37.43],
]
SQUARE_WITH_HOLE = {
    "type": "Polygon",
    "coordinates": [SQUARE["coordinates"][0], HOLE],
}

# constraintType -> (folder name, geometry) for every type the export renders.
EXPORTED_CONSTRAINTS = {
    "buildable": ("Buildable Areas", SQUARE),
    "federalWetlands": ("Federal Wetlands", SQUARE),
    "localWetlands": ("Local Wetlands", SQUARE),
    "floodlands": ("Floodlands", SQUARE),
    "waterBodies": ("Water Bodies", SQUARE),
    "buildings": ("Buildings", SQUARE),
    "roads": ("Roads", LINE),
    "transmission": ("Transmission Lines", LINE),
    "treeCanopy": ("Tree Canopy", SQUARE),
    "exclusion": ("Exclusions", SQUARE),
}


def _feature(constraint_type, geometry, **props):
    return {
        "type": "Feature",
        "geometry": geometry,
        "properties": {"constraintType": constraint_type, **props},
    }


def _folder(kml, name):
    """Return the body of the named KML folder, or None when it is absent."""
    match = re.search(
        rf"<Folder>\s*<name>{re.escape(name)}</name>.*?</Folder>", kml, re.S
    )
    return match.group(0) if match else None


@pytest.fixture
def all_constraints_kml():
    features = [
        _feature(ctype, geometry, areaAcres=1.5)
        for ctype, (_, geometry) in EXPORTED_CONSTRAINTS.items()
    ]
    return generate_constraint_map_kml(
        {"type": "FeatureCollection", "features": features}, "Test Project", []
    )


@pytest.mark.parametrize(
    "constraint_type,folder_name",
    [(ctype, name) for ctype, (name, _) in EXPORTED_CONSTRAINTS.items()],
)
def test_every_constraint_type_reaches_its_folder(
    all_constraints_kml, constraint_type, folder_name
):
    folder = _folder(all_constraints_kml, folder_name)
    assert folder is not None, f"no {folder_name!r} folder in the KML document"
    assert f"{constraint_type}-style-" in folder


def test_water_bodies_folder_carries_geometry_and_style():
    feature = _feature(
        "waterBodies",
        SQUARE,
        areaAcres=12.34,
        setbackFeet=50,
        fillColor="#0E7490",
        fillOpacity=1,
        strokeColor="#0A5566",
        strokeWidth=1.5,
    )
    kml = generate_constraint_map_kml(
        {"type": "FeatureCollection", "features": [feature]}, "Test Project", []
    )

    folder = _folder(kml, "Water Bodies")
    assert folder is not None
    assert "<name>Water Body 1</name>" in folder
    assert "<Polygon>" in folder
    # Water bodies are areal, so they must get a PolyStyle rather than a bare
    # LineStyle the way roads and transmission lines do.
    assert "<PolyStyle>" in folder
    assert "12.34 acres" in folder
    assert "50 feet" in folder


def test_folders_only_hold_their_own_constraint_type():
    features = [
        _feature("waterBodies", SQUARE, areaAcres=1.0),
        _feature("floodlands", SQUARE, areaAcres=2.0),
    ]
    kml = generate_constraint_map_kml(
        {"type": "FeatureCollection", "features": features}, "Test Project", []
    )

    water = _folder(kml, "Water Bodies")
    flood = _folder(kml, "Floodlands")
    assert "Water Body 1" in water and "Floodland" not in water
    assert "Floodland 2" in flood and "Water Body" not in flood


def test_empty_constraint_type_yields_an_empty_folder():
    kml = generate_constraint_map_kml(
        {"type": "FeatureCollection", "features": []}, "Test Project", []
    )
    folder = _folder(kml, "Water Bodies")
    assert folder is not None
    assert "<Placemark>" not in folder


def test_generate_kml_features_skips_unparseable_geometry():
    features = [
        _feature("waterBodies", "not-json", areaAcres=1.0),
        _feature("waterBodies", SQUARE, areaAcres=2.0),
    ]
    rendered = generate_kml_features(
        {"type": "FeatureCollection", "features": features},
        "waterBodies",
        "Water Body",
    )
    assert rendered.count("<Placemark>") == 1


class TestInteriorRings:
    """A constraint inside the AOI becomes a hole in the buildable polygon.

    Dropping interior rings renders the site solid over its own constraints, so
    every setback that does not reach the AOI boundary disappears from the export.
    """

    def test_polygon_hole_becomes_an_inner_boundary(self):
        kml = convert_geometry_to_kml(SQUARE_WITH_HOLE)
        assert kml.count("<outerBoundaryIs>") == 1
        assert kml.count("<innerBoundaryIs>") == 1
        assert "-122.07,37.43,0" in kml

    def test_polygon_without_holes_has_no_inner_boundary(self):
        kml = convert_geometry_to_kml(SQUARE)
        assert "<outerBoundaryIs>" in kml
        assert "<innerBoundaryIs>" not in kml

    def test_multipolygon_holes_are_preserved_per_part(self):
        multi = {
            "type": "MultiPolygon",
            "coordinates": [
                SQUARE_WITH_HOLE["coordinates"],
                [SQUARE["coordinates"][0]],
            ],
        }
        kml = convert_geometry_to_kml(multi)
        assert kml.count("<Polygon>") == 2
        assert kml.count("<outerBoundaryIs>") == 2
        assert kml.count("<innerBoundaryIs>") == 1

    def test_multiple_holes_all_survive(self):
        second_hole = [[-122.09, 37.41], [-122.085, 37.41], [-122.085, 37.415],
                       [-122.09, 37.415], [-122.09, 37.41]]
        polygon = {
            "type": "Polygon",
            "coordinates": [SQUARE["coordinates"][0], HOLE, second_hole],
        }
        assert convert_geometry_to_kml(polygon).count("<innerBoundaryIs>") == 2

    def test_degenerate_hole_is_dropped_not_emitted_empty(self):
        polygon = {
            "type": "Polygon",
            "coordinates": [SQUARE["coordinates"][0], [[-122.05]]],
        }
        kml = convert_geometry_to_kml(polygon)
        assert "<outerBoundaryIs>" in kml
        assert "<innerBoundaryIs>" not in kml

    def test_buildable_setback_holes_reach_the_kml(self):
        """End to end: the buildable folder keeps the holes cut by setbacks."""
        kml = generate_constraint_map_kml(
            {
                "type": "FeatureCollection",
                "features": [
                    _feature("buildable", SQUARE_WITH_HOLE, areaAcres=100.0),
                    _feature("waterBodies", SQUARE, areaAcres=12.0, setbackFeet=50),
                ],
            },
            "Test Project",
            [],
        )
        buildable = _folder(kml, "Buildable Areas")
        assert "<innerBoundaryIs>" in buildable

class TestDrawnExclusions:
    """Drawn exclusion zones must survive as features, not a GeometryCollection.

    compute_processed_aoi used to hand back the raw GeometryCollection it was
    given, and every caller's styling loop guards on fc.get("features"), so the
    user's own exclusion zones were silently dropped from the map and the export.
    """

    def test_compute_returns_exclusions_as_a_feature_collection(self, monkeypatch):
        import app.api.v1.processed_aoi as paoi

        empty = {"type": "FeatureCollection", "features": []}
        monkeypatch.setattr(
            paoi, "parallel_data_fetch",
            lambda *a, **k: {
                key: dict(empty)
                for key in (
                    "federalWetlands", "localWetlands", "floodlands", "waterBodies",
                    "transmission", "roads", "buildings", "treeCanopy",
                )
            },
        )

        boundary = {"type": "GeometryCollection", "geometries": [SQUARE]}
        exclusion = {
            "type": "GeometryCollection",
            "geometries": [
                {
                    "type": "Polygon",
                    "coordinates": [HOLE],
                }
            ],
        }

        result = paoi.compute_processed_aoi(
            boundary, exclusion, constraint_types={}
        )

        exclusion_fc = result["geojson"]["exclusion"]
        assert exclusion_fc["type"] == "FeatureCollection"
        assert len(exclusion_fc["features"]) == 1

        props = exclusion_fc["features"][0]["properties"]
        assert props["constraintType"] == "exclusion"
        assert props["areaAcres"] > 0

    def test_exclusion_features_reach_the_kml_folder(self):
        kml = generate_constraint_map_kml(
            {
                "type": "FeatureCollection",
                "features": [_feature("exclusion", SQUARE, areaAcres=3.0)],
            },
            "Test Project",
            [],
        )
        folder = _folder(kml, "Exclusions")
        assert "<name>Exclusion 1</name>" in folder
        assert "3.00 acres" in folder


class TestKmzPackaging:
    """The export is a KMZ carrying the CIR/EPSA logos and a legend as screen
    overlays, so Google Earth users can tell the layers apart."""

    @staticmethod
    def _kmz(features, boundary=None):
        data = build_constraint_map_kmz(
            {"type": "FeatureCollection", "features": features}, "Test Project", boundary or []
        )
        return zipfile.ZipFile(io.BytesIO(data))

    def test_kmz_holds_doc_kml_first_and_every_overlay_image(self):
        kmz = self._kmz([_feature("buildable", SQUARE)])
        names = kmz.namelist()
        assert names[0] == "doc.kml"
        kml = kmz.read("doc.kml").decode()
        for href in re.findall(r"<href>(.*?)</href>", kml):
            assert href in names, f"{href} is referenced but not packaged"
            Image.open(io.BytesIO(kmz.read(href))).verify()

    def test_logos_and_legend_sit_in_their_corners(self):
        kml = self._kmz([_feature("buildable", SQUARE)]).read("doc.kml").decode()
        overlays = dict(re.findall(r"<ScreenOverlay>\s*<name>(.*?)</name>(.*?)</ScreenOverlay>", kml, re.S))
        assert set(overlays) == {"CIR Logo", "EPSA Logo", "Legend"}
        # overlayXY is the image's own anchor: top-left, top-right, bottom-right.
        assert '<overlayXY x="0" y="1"' in overlays["CIR Logo"]
        assert '<overlayXY x="1" y="1"' in overlays["EPSA Logo"]
        assert '<overlayXY x="1" y="0"' in overlays["Legend"]

    def test_legend_grows_only_with_exported_layers(self):
        one = self._kmz([_feature("buildable", SQUARE)])
        many = self._kmz(
            [_feature(ctype, geometry) for ctype, (_, geometry) in EXPORTED_CONSTRAINTS.items()],
            boundary=[{"type": "Feature", "geometry": SQUARE, "properties": {}}],
        )
        small = Image.open(io.BytesIO(one.read("files/legend.png")))
        large = Image.open(io.BytesIO(many.read("files/legend.png")))
        assert large.height > small.height

    def test_wetlands_export_in_the_legend_color_not_per_type(self):
        style = generate_feature_style(
            {"constraintType": "federalWetlands", "wetland_type": "Freshwater Emergent Wetland",
             "fillColor": "#7FC31C", "fillOpacity": 0.6},
            "s",
        )
        # #0066CC as KML AABBGGRR is ..CC6600.
        assert "cc6600" in style.lower()
        assert "1cc37f" not in style.lower()

    def test_unlisted_types_keep_their_own_color(self):
        style = generate_feature_style({"constraintType": "other", "fillColor": "#123456"}, "s")
        assert "563412" in style

    def test_export_without_legend_entries_leaves_the_legend_out(self):
        kmz = self._kmz([_feature("other", SQUARE)])
        kml = kmz.read("doc.kml").decode()
        assert "<name>Legend</name>" not in kml
        assert "files/legend.png" not in kmz.namelist()
        for href in re.findall(r"<href>(.*?)</href>", kml):
            assert href in kmz.namelist(), f"{href} is referenced but not packaged"

    def test_legend_skips_layers_dropped_from_the_kml(self):
        buildable = _feature("buildable", SQUARE)
        dropped = [
            _feature("federalWetlands", None),
            _feature("floodlands", "not-json"),
            _feature("waterBodies", {"type": "GeometryCollection", "coordinates": [1]}),
        ]
        legend = lambda kmz: kmz.read("files/legend.png")
        assert legend(self._kmz([buildable, *dropped])) == legend(self._kmz([buildable]))

    def test_boundary_without_geometry_adds_no_legend_entry(self):
        boundary = [{"type": "Feature", "geometry": None, "properties": {}}]
        kml = self._kmz([_feature("other", SQUARE)], boundary=boundary).read("doc.kml").decode()
        assert "<name>Legend</name>" not in kml

    def test_areas_keep_their_outline_color(self):
        style = generate_feature_style(
            {"constraintType": "federalWetlands", "fillColor": "#7FC31C", "strokeColor": "#003366"},
            "s",
        ).lower()
        poly = re.search(r"<PolyStyle>\s*<color>(\w+)</color>", style, re.I).group(1)
        line = re.search(r"<LineStyle>\s*<color>(\w+)</color>", style, re.I).group(1)
        assert poly.endswith("cc6600")  # #0066CC fill
        assert line.endswith("663300")  # #003366 outline kept

    def test_line_types_take_the_legend_color_as_stroke(self):
        style = generate_feature_style({"constraintType": "transmission", "strokeColor": "#123456"}, "s")
        assert "0045ff" in style.lower()  # #FF4500
        assert "563412" not in style


@pytest.mark.parametrize(
    "project_name,expected",
    [
        ("Build Export", "Build Export.kmz"),
        ('Site: A/B "North"?', "Site AB North.kmz"),
        ("  Trailing dot. ", "Trailing dot.kmz"),
        ("", "EPSA Project.kmz"),
    ],
)
def test_kmz_filename_is_the_project_name(project_name, expected):
    assert kmz_filename(project_name) == expected
