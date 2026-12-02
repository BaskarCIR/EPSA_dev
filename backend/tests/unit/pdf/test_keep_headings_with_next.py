"""Headings never sit alone at the bottom of a page; they move with their content."""

import io

import fitz
from reportlab.lib.pagesizes import letter
from reportlab.lib.units import inch
from reportlab.platypus import Image, KeepTogether, PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table
from reportlab.platypus.tableofcontents import TableOfContents

from app.api.v1.endpoints.pdf.pdf_base_processor import keep_headings_with_next
from tests.unit.pdf.helpers import make_styles


def _page_of(pdf: bytes, text: str) -> int:
    doc = fitz.open(stream=pdf, filetype="pdf")
    return next(i for i, page in enumerate(doc) if text in page.get_text())


def _build(story) -> bytes:
    buf = io.BytesIO()
    SimpleDocTemplate(buf, pagesize=letter).build(story)
    return buf.getvalue()


def _png(tmp_path) -> str:
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    path = str(tmp_path / "map.png")
    plt.figure(figsize=(6, 4))
    plt.savefig(path)
    plt.close()
    return path


def _filler(height):
    # Fill the page so only `height` points of space are left at the bottom.
    usable = letter[1] - 2 * inch
    return [Spacer(1, usable - height)]


def test_heading_moves_with_text_table_and_image(tmp_path):
    styles = make_styles()
    cases = {
        "Subsection A": [Paragraph("Body text " * 80, styles["DefinitionParagraph"])],
        "Table 9.1: Caption": [Table([["a", "b"]] * 30)],
        "Section B": [Spacer(1, 6), Image(_png(tmp_path), width=5 * inch, height=3.3 * inch)],
        "Power Mix": [KeepTogether([Image(_png(tmp_path), width=5 * inch, height=3.3 * inch),
                                    Paragraph("Figure 1.2: Power Mix", styles["FigureCaption"])])],
    }
    style_for = {"Subsection A": "SubsectionTitle", "Table 9.1: Caption": "TableCaption", "Section B": "SectionTitle",
                 "Power Mix": "RecommendationsTitle"}
    for title, content in cases.items():
        story = _filler(40) + [Paragraph(title, styles[style_for[title]])] + content
        unguarded = _build(list(story))
        guarded = _build(keep_headings_with_next(story))
        assert _page_of(unguarded, title) == 0, title  # the heading used to hang on page 1
        assert _page_of(guarded, title) == 1, title  # now it opens page 2 with its content


def test_heading_with_room_stays_and_oversized_content_does_not_loop(tmp_path):
    styles = make_styles()
    story = [Paragraph("Section C", styles["SectionTitle"]), Paragraph("Short text.", styles["DefinitionParagraph"])]
    assert len(fitz.open(stream=_build(keep_headings_with_next(story)), filetype="pdf")) == 1

    # A heading followed by an image taller than any free space: at the top of a page it stays put.
    story = [PageBreak(), Paragraph("Section D", styles["SectionTitle"]),
             Image(_png(tmp_path), width=6 * inch, height=8.6 * inch)]
    pdf = _build(keep_headings_with_next(story))
    assert _page_of(pdf, "Section D") == 1


def test_content_that_cannot_be_measured_early_still_builds():
    # A TableOfContents only wraps during layout; measuring it up front crashed the export.
    styles = make_styles()
    buf = io.BytesIO()
    story = [Paragraph("Table of Contents", styles["SectionTitle"]), TableOfContents()]
    SimpleDocTemplate(buf, pagesize=letter).multiBuild(keep_headings_with_next(story))
    assert buf.getvalue()
