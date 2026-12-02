"""Appendix figure page composer (Report Builder Phase 1)."""

import base64
import io

import pymupdf
import pytest
from PIL import Image

from app.services.report_builder.appendix_page import (
    MapImageError,
    compose_appendix_pdf,
    decode_map_image,
    nice_scale_length,
)
from app.services.report_builder.models import AppendixFigurePage


def _png_data_url(width=320, height=180, color=(30, 120, 60)) -> str:
    buf = io.BytesIO()
    Image.new("RGB", (width, height), color).save(buf, format="PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()


def _pdf_data_url(pages=2) -> str:
    doc = pymupdf.open()
    for i in range(pages):
        page = doc.new_page(width=400, height=225)
        page.insert_text((40, 100), f"map page {i + 1}")
    data = doc.tobytes()
    return "data:application/pdf;base64," + base64.b64encode(data).decode()


def _page(**overrides) -> AppendixFigurePage:
    base = dict(
        brand="solargistix",
        figure_id="H2",
        title="Potential Off-Site Environmental Concerns",
        appendix_title="Appendix H - Environmental Concern Register and Findings Maps",
        legend=[
            {"label": "Project Boundary and Assessment Area", "kind": "fill", "color": "#C00000"},
            {"label": "Pipelines", "kind": "line", "color": "#C00000"},
            {"label": "Oil and Gas Wells", "kind": "point", "color": "#2E7D32"},
        ],
        notes=["Data sources: RRC wells and pipelines; accessed Oct 2026.", "Pipeline about 80 m west of the site."],
        title_block={
            "project": "Vial BESS, Hill County, TX",
            "client": "Artin Energy",
            "date": "26-Oct-2026",
            "revision": "V0",
            "prepared_by": "PB",
            "checked_by": "EM/AR",
        },
        page_number=108,
    )
    base.update(overrides)
    return AppendixFigurePage(**base)


def _text(pdf: bytes, index=0) -> str:
    with pymupdf.open(stream=pdf, filetype="pdf") as doc:
        return doc[index].get_text()


def test_page_is_landscape_appendix_size_with_all_blocks():
    pdf = compose_appendix_pdf([_page()])
    with pymupdf.open(stream=pdf, filetype="pdf") as doc:
        assert doc.page_count == 1
        assert (round(doc[0].rect.width), round(doc[0].rect.height)) == (780, 540)
    text = _text(pdf)
    for expected in (
        "Figure H2: Potential Off-Site Environmental Concerns",
        "APPENDIX H - ENVIRONMENTAL CONCERN REGISTER AND FINDINGS MAPS",
        "LEGEND",
        "Pipelines",
        "MAP INFORMATION",
        "Desktop Screening Only",
        "NOTES & DATA SOURCES",
        "Data sources: RRC wells and pipelines",
        "Vial BESS, Hill County, TX",
        "Artin Energy",
        "EM/AR",
        "Page | 108",
    ):
        assert expected in text, expected


def test_placeholder_when_no_map_and_no_page_number():
    text = _text(compose_appendix_pdf([_page(map_image=None, page_number=None)]))
    assert "Map image" in text
    assert "Page |" not in text


def test_png_map_and_scale_bar():
    pdf = compose_appendix_pdf([_page(map_image=_png_data_url(), map_width_m=16000)])
    with pymupdf.open(stream=pdf, filetype="pdf") as doc:
        assert len(doc[0].get_images()) >= 1
    assert "1 mi" in _text(pdf)


def test_pdf_map_uses_requested_page():
    pdf = compose_appendix_pdf([_page(map_image=_pdf_data_url(), map_pdf_page=2)])
    with pymupdf.open(stream=pdf, filetype="pdf") as doc:
        assert len(doc[0].get_images()) >= 1


def test_pdf_map_page_out_of_range():
    with pytest.raises(MapImageError, match="page 5 does not exist"):
        compose_appendix_pdf([_page(map_image=_pdf_data_url(pages=1), map_pdf_page=5)])


@pytest.mark.parametrize(
    "data_url, message",
    [
        ("not-a-data-url", "data URL"),
        ("data:image/gif;base64,R0lGODlhAQABAAAAACw=", "PNG, JPEG or PDF"),
        ("data:image/png;base64,@@@", "base64"),
        ("data:image/png;base64," + base64.b64encode(b"not an image").decode(), "could not be read"),
    ],
)
def test_bad_map_images_are_rejected(data_url, message):
    with pytest.raises(MapImageError, match=message):
        decode_map_image(data_url)


def test_large_map_is_downscaled():
    image = decode_map_image(_png_data_url(width=5000, height=2812))
    assert max(image.size) <= 2400


def test_start_page_renumbers_a_pack():
    pdf = compose_appendix_pdf([_page(figure_id="A1"), _page(figure_id="A2")], start_page=41)
    assert "Page | 41" in _text(pdf, 0)
    assert "Page | 42" in _text(pdf, 1)


def test_cir_brand_and_long_text_still_render():
    long_notes = ["Very long note " * 25] * 4
    pdf = compose_appendix_pdf(
        [_page(brand="cir", title="A" * 120, notes=long_notes, legend=[{"label": "Layer " * 12}] * 12)]
    )
    assert "Figure H2:" in _text(pdf)


@pytest.mark.parametrize(
    "width_m, label",
    # Largest round distance at or below a fifth of the map width.
    [(16000, "1 mi"), (80000, "5 mi"), (500, "250 ft"), (3000, "0.25 mi"), (2_350_000, "250 mi")],
)
def test_nice_scale_length(width_m, label):
    metres, text = nice_scale_length(width_m)
    assert text == label
    assert 0 < metres <= width_m


def test_model_rejects_bad_colour():
    with pytest.raises(ValueError):
        _page(legend=[{"label": "x", "color": "red"}])


def test_pdf_uses_only_avenir_next():
    pdf = compose_appendix_pdf([_page(brand="cir"), _page(theme={"name": "Acme", "wordmark": "ACME", "logo_builtin": None})])
    with pymupdf.open(stream=pdf, filetype="pdf") as doc:
        fonts = {font[3].split("+")[-1] for page in doc for font in page.get_fonts()}
    assert fonts and all(name.startswith("AvenirNextLTPro") for name in fonts), fonts


def test_state_wide_map_is_accepted():
    # A1 shows a whole state (Texas is ~2,350 km across): the width must not be rejected.
    pdf = compose_appendix_pdf([_page(map_image=_png_data_url(), map_width_m=2_350_000)])
    assert "250 mi" in _text(pdf)


def test_long_land_cover_legend_fits_all_rows():
    # B2 at its longest: the boundary plus all 15 NLCD classes (three labels wrap), every row drawn.
    labels = [
        "Project Boundary and Assessment Area", "Open Water", "Perennial Ice/Snow", "Developed, Open Space",
        "Developed, Low Intensity", "Developed, Medium Intensity", "Developed, High Intensity",
        "Barren Land (Rock/Sand/Clay)", "Deciduous Forest", "Evergreen Forest", "Mixed Forest", "Shrub/Scrub",
        "Grassland/Herbaceous", "Pasture/Hay", "Cultivated Crops", "Emergent Herbaceous Wetlands",
    ]
    legend = [{"label": label, "kind": "fill", "color": "#466B9F", "fill": "#466B9F"} for label in labels]
    flat = " ".join(_text(compose_appendix_pdf([_page(legend=legend)])).split())
    for label in labels:
        assert label in flat, label


def test_long_wrapping_legend_shrinks_text_instead_of_dropping_rows():
    # Wetland G1: sixteen rows, many wrapping over three lines (NWI types with codes and acres).
    labels = [
        "Project Boundary and Assessment Area",
        *[f"Freshwater Forested/Shrub Wetland - PFO1A, PSS1A | {n}.50 ac" for n in range(1, 13)],
        "Pipeline - Refined Products", "Transmission Lines", "1% Annual Chance Flood Hazard",
    ]
    legend = [{"label": label, "kind": "fill", "color": "#466B9F", "fill": "#466B9F"} for label in labels]
    flat = " ".join(_text(compose_appendix_pdf([_page(legend=legend)])).split())
    assert "12.50 ac" in flat and "1% Annual Chance Flood Hazard" in flat


def test_word_pdf_draws_legend_swatches_as_pictures():
    """pdf2docx loses small round shapes, so the PDF made for Word draws swatches as pictures."""
    legend = [
        {"label": "Boundary", "kind": "fill", "color": "#B22222"},
        {"label": "County", "kind": "line", "color": "#FFFF00"},
        {"label": "Well", "kind": "point", "color": "#0066FF"},
    ]

    def pictures(pdf):
        with pymupdf.open(stream=pdf, filetype="pdf") as doc:
            return len(doc[0].get_image_info())

    plain = compose_appendix_pdf([_page(legend=legend)])
    for_word = compose_appendix_pdf([_page(legend=legend)], for_word=True)
    assert pictures(for_word) == pictures(plain) + 3
    assert pictures(compose_appendix_pdf([_page(legend=legend)])) == pictures(plain)  # the flag does not stick
