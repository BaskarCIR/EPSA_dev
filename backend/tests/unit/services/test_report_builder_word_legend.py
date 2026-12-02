"""Word export: legend rows keep their swatch beside their label (word_export.py)."""
import io

from docx import Document
from docx.shared import Pt
from PIL import Image

from app.services.report_builder import word_export as w


def _png() -> io.BytesIO:
    out = io.BytesIO()
    Image.new("RGB", (20, 10), (200, 0, 0)).save(out, format="PNG")
    out.seek(0)
    return out


def _space_before(paragraph, points: float) -> None:
    paragraph.paragraph_format.space_before = Pt(points)


def test_split_legend_table_becomes_one_row_per_item():
    """pdf2docx's two-cell legend (swatches | label lines) is rebuilt as swatch-and-label rows."""
    doc = Document()
    table = doc.add_table(rows=1, cols=2)
    swatches, labels = table.rows[0].cells
    swatches.paragraphs[0].add_run().add_picture(_png(), width=Pt(28), height=Pt(16))
    for size in ((10, 10), (26, 4)):
        swatches.add_paragraph().add_run().add_picture(_png(), width=Pt(size[0]), height=Pt(size[1]))
    labels.paragraphs[0].add_run("Project Boundary and")
    _space_before(labels.add_paragraph("Assessment Area"), 2)
    _space_before(labels.add_paragraph("O&G Wells"), 13)
    _space_before(labels.add_paragraph("Pipelines"), 13)

    w._rebuild_legend_tables([[doc.element.body]])

    rows = table._tbl.findall(f"{w._W}tr")
    assert len(rows) == 3
    texts = [[w._text(p) for p in row.findall(f"{w._W}tc")[1].findall(f"{w._W}p")] for row in rows]
    assert texts == [["Project Boundary and", "Assessment Area"], ["O&G Wells"], ["Pipelines"]]
    assert all(row.findall(f"{w._W}tc")[0].find(f".//{w._W}drawing") is not None for row in rows)
    # The area swatch goes back to its PDF size; the point and line keep theirs.
    extents = [row.find(f".//{w._WP}extent") for row in rows]
    assert [round(int(e.get("cx")) / w._EMU_PER_PT) for e in extents] == [26, 10, 26]


def test_inline_legend_rows_get_true_swatch_size_and_a_raised_label():
    doc = Document()
    for label in ("Open Water", "Developed, Medium Intensity"):
        paragraph = doc.add_paragraph()
        paragraph.add_run().add_picture(_png(), width=Pt(28), height=Pt(16))
        paragraph.add_run(label)

    w._fix_legend_rows([[doc.element.body]])

    for paragraph in doc.paragraphs:
        extent = paragraph._p.find(f".//{w._WP}extent")
        assert (int(extent.get("cx")), int(extent.get("cy"))) == (26 * w._EMU_PER_PT, 13 * w._EMU_PER_PT)
        label = paragraph.runs[1]
        assert label.text.startswith(" ")  # a gap after the swatch
        assert label._r.find(f"{w._W}rPr/{w._W}position").get(f"{w._W}val") == "7"
        # Wrapped lines start under the label, not under the swatch.
        ind = paragraph._p.find(f"{w._W}pPr/{w._W}ind")
        assert int(ind.get(f"{w._W}hanging")) > 0
