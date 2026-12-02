"""Word (.docx) export of the appendix report.

The composed PDF is converted to Word with pdf2docx (as the main EPSA report
export does), so titles, notes, legends and the title block are editable Word
text and tables; only the maps stay pictures (taken out before the conversion
and put back as JPEG after, which keeps it fast and the file small). Each PDF page becomes one Word
section. The contents rows are made into links to a bookmark on each
appendix's first page.

If the conversion fails, the file falls back to one full-page picture per
figure page with a hand-built contents page (``_picture_docx``).
"""

from __future__ import annotations

import io
import logging
import os
import re
import tempfile
from typing import Optional

from docx import Document
from docx.enum.section import WD_ORIENT, WD_SECTION
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Emu, Pt, RGBColor
from docx.text.paragraph import Paragraph
from PIL import Image

from app.services.report_builder.appendix_page import PAGE_H, PAGE_W, ContentsSpec

logger = logging.getLogger(__name__)

# Pictures of the figure pages: sharp enough for map text, small enough for a 70-page file.
PAGE_DPI = 170
JPEG_QUALITY = 88
FONT = "Avenir Next LT Pro"
# A full-height picture on a full-height page can push Word onto an empty extra page.
_PICTURE_SHRINK = 0.995


def _rgb(hex_color: str) -> RGBColor:
    return RGBColor.from_string(hex_color.lstrip("#").upper())


def _style_run(run, size: float, color: str = "#000000", bold=False, italic=False, underline=False) -> None:
    run.font.name = FONT
    run.font.size = Pt(size)
    run.font.bold = bold
    run.font.italic = italic
    run.font.underline = underline
    run.font.color.rgb = _rgb(color)


def _tight(paragraph: Paragraph, before: float = 0, after: float = 0) -> Paragraph:
    fmt = paragraph.paragraph_format
    fmt.space_before = Pt(before)
    fmt.space_after = Pt(after)
    fmt.line_spacing = 1.0
    return paragraph


def _bookmark(paragraph: Paragraph, name: str, bookmark_id: int) -> None:
    start = OxmlElement("w:bookmarkStart")
    start.set(qn("w:id"), str(bookmark_id))
    start.set(qn("w:name"), name)
    end = OxmlElement("w:bookmarkEnd")
    end.set(qn("w:id"), str(bookmark_id))
    paragraph._p.insert(0, start)
    paragraph._p.append(end)


def _internal_link(paragraph: Paragraph, text: str, anchor: str, size: float) -> None:
    """A run of text that jumps to the bookmark ``anchor`` when clicked (Ctrl+click in Word)."""
    link = OxmlElement("w:hyperlink")
    link.set(qn("w:anchor"), anchor)
    link.set(qn("w:history"), "1")
    run = paragraph.add_run(text)
    _style_run(run, size, underline=True)
    link.append(run._r)  # moves the run inside the hyperlink
    paragraph._p.append(link)


def _no_borders(table) -> None:
    borders = OxmlElement("w:tblBorders")
    for edge in ("top", "left", "bottom", "right", "insideH", "insideV"):
        el = OxmlElement(f"w:{edge}")
        el.set(qn("w:val"), "nil")
        borders.append(el)
    table._tbl.tblPr.append(borders)


def _page_setup(section, margin_pt: float) -> None:
    section.orientation = WD_ORIENT.LANDSCAPE
    section.page_width = Pt(PAGE_W)
    section.page_height = Pt(PAGE_H)
    for side in ("left_margin", "right_margin", "top_margin", "bottom_margin"):
        setattr(section, side, Pt(margin_pt))
    section.header_distance = Pt(0)
    section.footer_distance = Pt(min(margin_pt, 18))


def _add_logo(paragraph: Paragraph, spec: ContentsSpec, logo_image: Optional[Image.Image]) -> None:
    theme = spec.theme
    picture: Optional[io.BytesIO] = None
    try:
        if logo_image is not None:
            picture = io.BytesIO()
            logo_image.save(picture, format="PNG")
        elif theme.logo_path and theme.logo_path.is_file():
            picture = io.BytesIO(theme.logo_path.read_bytes())
    except Exception as exc:  # noqa: BLE001 - a bad logo must not stop the export
        logger.warning("Contents logo could not be added to Word: %s", exc)
        picture = None
    if picture is not None:
        picture.seek(0)
        with Image.open(picture) as img:
            ratio = img.width / max(img.height, 1)
        picture.seek(0)
        height = 52.0
        width = min(100.0, height * ratio)
        paragraph.add_run().add_picture(picture, width=Pt(width), height=Pt(width / ratio))
        return
    _style_run(paragraph.add_run(theme.wordmark), 14, theme.primary, bold=True)


def _contents_page(doc, spec: ContentsSpec, logo_image: Optional[Image.Image]) -> None:
    theme = spec.theme
    usable = PAGE_W - 2 * 36

    # Accent bar across the top, as on the PDF page: indented out to the page edges.
    bar = _tight(doc.add_paragraph())
    bar.paragraph_format.left_indent = Pt(-36)
    bar.paragraph_format.right_indent = Pt(-36)
    shading = OxmlElement("w:shd")
    shading.set(qn("w:val"), "clear")
    shading.set(qn("w:fill"), theme.accent.lstrip("#"))
    ppr = bar._p.get_or_add_pPr()
    ppr.append(shading)
    _style_run(bar.add_run(" "), 4)

    head = doc.add_table(rows=1, cols=2)
    _no_borders(head)
    head.autofit = False
    left, right = head.rows[0].cells
    left.width, right.width = Pt(usable / 2), Pt(usable / 2)
    _add_logo(_tight(left.paragraphs[0], before=6), spec, logo_image)
    project = _tight(right.paragraphs[0], before=18)
    project.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    if spec.project:
        _style_run(project.add_run(spec.project), 11, theme.accent, italic=True)

    title = _tight(doc.add_paragraph(), before=20, after=4)
    title.alignment = WD_ALIGN_PARAGRAPH.CENTER
    _style_run(title.add_run(spec.title), 29, theme.primary, bold=True)
    subtitle = _tight(doc.add_paragraph(), after=30)
    subtitle.alignment = WD_ALIGN_PARAGRAPH.CENTER
    _style_run(subtitle.add_run(spec.subtitle), 13, bold=True)

    rows = doc.add_table(rows=1 + len(spec.entries), cols=2)
    _no_borders(rows)
    rows.alignment = WD_TABLE_ALIGNMENT.CENTER
    rows.autofit = False
    label_w, number_w = 420.0, 96.0
    heading_cells = rows.rows[0].cells
    for cell, text, align in (
        (heading_cells[0], spec.heading, WD_ALIGN_PARAGRAPH.LEFT),
        (heading_cells[1], spec.page_heading, WD_ALIGN_PARAGRAPH.RIGHT),
    ):
        p = _tight(cell.paragraphs[0], after=10)
        p.alignment = align
        _style_run(p.add_run(text), 11, theme.primary, bold=True)
    gap_after = 12.0 if len(spec.entries) <= 9 else max(2.0, 12.0 - (len(spec.entries) - 9))
    for row, entry in zip(rows.rows[1:], spec.entries):
        label_cell, number_cell = row.cells
        p = _tight(label_cell.paragraphs[0], after=gap_after)
        _internal_link(p, entry.label, _anchor(entry.destination), 11)
        n = _tight(number_cell.paragraphs[0], after=gap_after)
        n.alignment = WD_ALIGN_PARAGRAPH.RIGHT
        _internal_link(n, f".....{entry.page_number}", _anchor(entry.destination), 11)
    for row in rows.rows:
        row.cells[0].width, row.cells[1].width = Pt(label_w), Pt(number_w)

    # "Page | 40" bottom left and the report name bottom right, in this section's footer.
    section = doc.sections[0]
    footer = section.footer
    footer.is_linked_to_previous = False
    # A two-cell row rather than tabs: Word's Footer style has its own centre and right tab stops.
    table = footer.add_table(rows=1, cols=2, width=Pt(usable))
    _no_borders(table)
    table.autofit = False
    page_cell, name_cell = table.rows[0].cells
    page_cell.width, name_cell.width = Pt(usable / 2), Pt(usable / 2)
    if spec.page_number is not None:
        _style_run(_tight(page_cell.paragraphs[0]).add_run(f"Page | {spec.page_number}"), 8, theme.accent)
    name = _tight(name_cell.paragraphs[0])
    name.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    _style_run(name.add_run(spec.footer), 9, theme.accent)


def _anchor(destination: str) -> str:
    """Word bookmark names: letters, digits and underscores, starting with a letter."""
    return "".join(ch if ch.isalnum() else "_" for ch in destination)[:40]


def _page_pictures(pdf: bytes, skip_first: bool):
    import pymupdf

    with pymupdf.open(stream=pdf, filetype="pdf") as src:
        for index in range(1 if skip_first else 0, src.page_count):
            pix = src[index].get_pixmap(dpi=PAGE_DPI, alpha=False)
            img = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
            out = io.BytesIO()
            img.save(out, format="JPEG", quality=JPEG_QUALITY, optimize=True)
            out.seek(0)
            yield index, out


def _picture_docx(
    pdf: bytes,
    contents: Optional[ContentsSpec] = None,
    logo_image: Optional[Image.Image] = None,
) -> bytes:
    """Fallback Word file: a Word contents page, then each figure page as a full-page picture."""
    doc = Document()
    core = doc.core_properties
    core.title = "Appendix figures"
    core.author = "EPSA Report Builder"

    # Which PDF page each appendix starts on, to put its bookmark there.
    bookmarks = {}
    if contents is not None:
        _page_setup(doc.sections[0], 36)
        doc.sections[0].top_margin = Pt(0)
        _contents_page(doc, contents, logo_image)
        first = contents.page_number if contents.page_number is not None else 0
        bookmarks = {entry.page_number - first: _anchor(entry.destination) for entry in contents.entries}
        figures = doc.add_section(WD_SECTION.NEW_PAGE)
        figures.footer.is_linked_to_previous = False
    else:
        figures = doc.sections[0]
    _page_setup(figures, 0)

    width, height = Emu(Pt(PAGE_W) * _PICTURE_SHRINK), Emu(Pt(PAGE_H) * _PICTURE_SHRINK)
    for count, (index, picture) in enumerate(_page_pictures(pdf, skip_first=contents is not None)):
        p = _tight(doc.add_paragraph())
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.add_run().add_picture(picture, width=width, height=height)
        if index in bookmarks:
            _bookmark(p, bookmarks[index], count + 1)

    out = io.BytesIO()
    doc.save(out)
    return out.getvalue()


_W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
# PDF font names ("AvenirNext LT Pro Bold", "AvenirNextLTPro-It") to the installed family;
# pdf2docx already sets bold and italic on the runs.
_PDF_FONT = re.compile(r"^(?:[A-Z]{6}\+)?Avenir", re.IGNORECASE)


def _pdf_to_docx(pdf: bytes) -> bytes:
    from pdf2docx import Converter

    with tempfile.TemporaryDirectory(prefix="appendix-docx-") as folder:
        pdf_path = os.path.join(folder, "report.pdf")
        docx_path = os.path.join(folder, "report.docx")
        with open(pdf_path, "wb") as f:
            f.write(pdf)
        converter = Converter(pdf_path)
        try:
            converter.convert(docx_path)
        finally:
            converter.close()
        with open(docx_path, "rb") as f:
            return f.read()


def _fix_fonts(doc) -> None:
    for fonts in doc.element.body.iter(f"{_W}rFonts"):
        for attr in ("ascii", "hAnsi", "eastAsia", "cs"):
            value = fonts.get(f"{_W}{attr}")
            if value and _PDF_FONT.match(value):
                fonts.set(f"{_W}{attr}", FONT)


def _fix_picture_tabs(doc) -> None:
    """pdf2docx sometimes sets a tab stop after an inline picture (a legend swatch)
    but leaves out the tab itself, so the label runs into the picture."""
    for paragraph in doc.element.body.iter(f"{_W}p"):
        p_pr = paragraph.find(f"{_W}pPr")
        if p_pr is None or p_pr.find(f"{_W}tabs") is None:
            continue
        runs = [child for child in paragraph if child.tag == f"{_W}r"]
        for picture, text in zip(runs, runs[1:]):
            if picture.find(f"{_W}drawing") is not None and text.find(f"{_W}t") is not None:
                tab = OxmlElement("w:r")
                tab.append(OxmlElement("w:tab"))
                picture.addnext(tab)


# Legend swatches as the PDF page draws them (appendix_page._draw_swatch), in points.
_SWATCH = (26.0, 13.0)
_SWATCH_COMPACT = (22.0, 10.0)
# Half the cap height of the 8 pt legend labels, in points.
_LABEL_HALF_CAP = 2.9
# rPr children that must come after w:position (ECMA-376 order).
_AFTER_POSITION = {f"{_W}{name}" for name in ("sz", "szCs", "highlight", "u", "effect", "bdr", "shd", "fitText", "vertAlign", "rtl", "cs", "em", "lang", "eastAsianLayout", "specVanish", "oMath")}


# The en space between swatch and label, in points (half the 8 pt label size).
_LABEL_GAP = 4.0


def _indent(paragraph) -> int:
    ind = paragraph.find(f"{_W}pPr/{_W}ind")
    try:
        return int(ind.get(f"{_W}left", 0)) if ind is not None else 0
    except ValueError:
        return 0


def _set_indent(paragraph, left: int, align: str, hanging: int = 0) -> None:
    p_pr = paragraph.find(f"{_W}pPr")
    if p_pr is None:
        p_pr = OxmlElement("w:pPr")
        paragraph.insert(0, p_pr)
    ind = p_pr.find(f"{_W}ind")
    if ind is None:
        ind = OxmlElement("w:ind")
        p_pr.append(ind)
    ind.set(qn("w:left"), str(left))
    if hanging:
        ind.attrib.pop(qn("w:firstLine"), None)
        ind.set(qn("w:hanging"), str(hanging))
    else:
        ind.attrib.pop(qn("w:hanging"), None)
        ind.set(qn("w:firstLine"), "0")
    jc = p_pr.find(f"{_W}jc")
    if jc is not None:
        jc.set(qn("w:val"), align)


def _is_label_line(paragraph) -> bool:
    """A legend label's wrapped second line: plain text, no picture, no space above."""
    if paragraph.find(f".//{_W}drawing") is not None or not _text(paragraph):
        return False
    spacing = paragraph.find(f"{_W}pPr/{_W}spacing")
    if spacing is not None and spacing.get(f"{_W}before", "0") not in ("0", ""):
        return False
    return all(b.get(f"{_W}val", "true") in ("0", "false") for b in paragraph.iter(f"{_W}b"))


def _legend_rows(blocks) -> list:
    """Paragraphs that are a legend row: a small inline picture (the swatch), then the label."""
    rows = []
    for paragraph in _paragraphs(blocks):
        runs = [child for child in paragraph if child.tag == f"{_W}r"]
        if not runs or runs[0].find(f"{_W}drawing") is None:
            continue
        extent = runs[0].find(f".//{_WP}extent")
        if extent is None:
            continue
        cx, cy = int(extent.get("cx", 0)), int(extent.get("cy", 0))
        if not (0 < cx <= 40 * _EMU_PER_PT and 0 < cy <= 20 * _EMU_PER_PT):
            continue
        if any(run.find(f"{_W}t") is not None for run in runs[1:]):
            rows.append(paragraph)
    return rows


def _fix_legend_rows(pages: list[list]) -> None:
    """pdf2docx sizes each swatch picture from a padded box (28 x 16 pt for a 26 x 13 pt swatch),
    which stretches it, makes every row taller so long legends run out of their box, and leaves
    the label sitting low against the swatch. Put the swatch back at its size, leave a gap, and
    raise the label to the middle of the swatch."""
    from app.services.report_builder.appendix_page import COMPACT_LEGEND_ROWS

    for blocks in pages:
        rows = _legend_rows(blocks)
        if not rows:
            continue
        w, h = _SWATCH_COMPACT if len(rows) > COMPACT_LEGEND_ROWS else _SWATCH
        rise = str(max(0, round((h / 2 - _LABEL_HALF_CAP) * 2)))  # half-points
        # One indent for every row (pdf2docx shifts some), and wrapped label lines under the label.
        indents = [_indent(p) for p in rows]
        left = max(set(indents), key=indents.count)
        label_left = left + round((w + _LABEL_GAP) * 20)  # twips
        for paragraph in rows:
            # A long label wraps under itself, not under the swatch (hanging indent at the label).
            tab = paragraph.find(f"{_W}pPr/{_W}tabs/{_W}tab")
            start = int(tab.get(f"{_W}pos")) if tab is not None and str(tab.get(f"{_W}pos", "")).isdigit() else label_left
            _set_indent(paragraph, start, "left", hanging=max(start - left, 1))
            after = paragraph.getnext()
            while after is not None and after.tag == f"{_W}p" and _is_label_line(after):
                _set_indent(after, label_left, "left")
                after = after.getnext()
        for paragraph in rows:
            runs = [child for child in paragraph if child.tag == f"{_W}r"]
            for ext in runs[0].iter(f"{_WP}extent", f"{_A}ext"):
                ext.set("cx", str(round(w * _EMU_PER_PT)))
                ext.set("cy", str(round(h * _EMU_PER_PT)))
            labels = [run for run in runs[1:] if run.find(f"{_W}t") is not None]
            if not any(run.find(f"{_W}tab") is not None for run in runs[1:]):
                first = labels[0].find(f"{_W}t")
                first.text = " " + (first.text or "").lstrip()
                first.set("{http://www.w3.org/XML/1998/namespace}space", "preserve")
            for run in labels:
                r_pr = run.find(f"{_W}rPr")
                if r_pr is None:
                    r_pr = OxmlElement("w:rPr")
                    run.insert(0, r_pr)
                for old in r_pr.findall(f"{_W}position"):
                    r_pr.remove(old)
                position = OxmlElement("w:position")
                position.set(qn("w:val"), rise)
                later = next((child for child in r_pr if child.tag in _AFTER_POSITION), None)
                if later is not None:
                    later.addprevious(position)
                else:
                    r_pr.append(position)


def _spacing(paragraph, before: int = 0, line: Optional[int] = None) -> None:
    p_pr = paragraph.find(f"{_W}pPr")
    if p_pr is None:
        p_pr = OxmlElement("w:pPr")
        paragraph.insert(0, p_pr)
    spacing = p_pr.find(f"{_W}spacing")
    if spacing is None:
        spacing = OxmlElement("w:spacing")
        p_pr.insert(0, spacing)
    spacing.set(qn("w:before"), str(before))
    spacing.set(qn("w:after"), "0")
    spacing.set(qn("w:line"), str(line if line is not None else 240))
    spacing.set(qn("w:lineRule"), "exact" if line is not None else "auto")


def _before(paragraph) -> int:
    spacing = paragraph.find(f"{_W}pPr/{_W}spacing")
    try:
        return int(float(spacing.get(f"{_W}before", 0))) if spacing is not None else 0
    except ValueError:
        return 0


def _cell(width: int, children: list) -> OxmlElement:
    tc = OxmlElement("w:tc")
    tc_pr = OxmlElement("w:tcPr")
    tc_w = OxmlElement("w:tcW")
    tc_w.set(qn("w:w"), str(width))
    tc_w.set(qn("w:type"), "dxa")
    v_align = OxmlElement("w:vAlign")
    v_align.set(qn("w:val"), "center")
    tc_pr.append(tc_w)
    tc_pr.append(v_align)
    tc.append(tc_pr)
    for child in children:
        tc.append(child)
    return tc


def _rebuild_legend_tables(pages: list[list]) -> None:
    """For legends with point or line symbols, pdf2docx makes a two-cell table: every swatch
    stacked in one cell, every label line in the other, each spaced on its own, so the labels
    drift away from their swatches down the legend. Rebuild it as one row per legend item,
    with the row heights and gaps the PDF page uses (appendix_page._draw_legend)."""
    from app.services.report_builder.appendix_page import COMPACT_LEGEND_ROWS, LEGEND_BOTTOM

    for blocks in pages:
        tables = [t for block in blocks for t in block.iter(f"{_W}tbl")]
        for table in tables:
            rows = table.findall(f"{_W}tr")
            if len(rows) != 1:
                continue
            cells = rows[0].findall(f"{_W}tc")
            if len(cells) != 2:
                continue
            left = cells[0].findall(f"{_W}p")
            pictures = [p for p in left if p.find(f".//{_W}drawing") is not None]
            if not pictures or any(_text(p) for p in left):
                continue
            if any(
                int(e.get("cx", 0)) > 40 * _EMU_PER_PT or int(e.get("cy", 0)) > 20 * _EMU_PER_PT
                for p in pictures
                for e in p.iter(f"{_WP}extent")
            ):
                continue
            right = cells[1].findall(f"{_W}p")
            labels = [p for p in right if _text(p)]
            if len(labels) < len(pictures) or any(p.find(f".//{_W}drawing") is not None for p in right):
                continue
            # Each item starts where the space above a label line is largest.
            starts = {0} | set(sorted(range(1, len(labels)), key=lambda i: -_before(labels[i]))[: len(pictures) - 1])
            items: list[list] = []
            for i, label in enumerate(labels):
                if i in starts:
                    items.append([])
                items[-1].append(label)

            compact = len(items) > COMPACT_LEGEND_ROWS
            line_h, min_row, swatch = (8.4, 11.0, _SWATCH_COMPACT) if compact else (10.0, 14.0, _SWATCH)
            heights = [max(len(lines) * line_h, min_row) for lines in items]
            gap = max(1.5, min(7.0, (LEGEND_BOTTOM - 6.0 - 104.0 - sum(heights)) / max(len(items) - 1, 1)))

            for picture in pictures:
                _spacing(picture)
                _set_indent(picture, 0, "center")
                for ext in picture.iter(f"{_WP}extent", f"{_A}ext"):
                    # Area swatches back to their size; points and lines keep their own.
                    if int(ext.get("cx", 0)) >= 20 * _EMU_PER_PT and int(ext.get("cy", 0)) >= 12 * _EMU_PER_PT:
                        ext.set("cx", str(round(swatch[0] * _EMU_PER_PT)))
                        ext.set("cy", str(round(swatch[1] * _EMU_PER_PT)))
            for label in labels:
                _spacing(label, line=round(line_h * 20))
                _set_indent(label, 0, "left")

            grid = table.find(f"{_W}tblGrid")
            widths = [round(31 * 20), round(105 * 20)]  # swatch column, label column (pt → twips)
            if grid is not None:
                for col, width in zip(grid.findall(f"{_W}gridCol"), widths):
                    col.set(qn("w:w"), str(width))
            rows[0].getparent().remove(rows[0])
            for picture, lines, row_h in zip(pictures, items, heights):
                tr = OxmlElement("w:tr")
                tr_pr = OxmlElement("w:trPr")
                height = OxmlElement("w:trHeight")
                height.set(qn("w:hRule"), "exact")
                height.set(qn("w:val"), str(round((row_h + gap) * 20)))
                tr_pr.append(height)
                tr.append(tr_pr)
                tr.append(_cell(widths[0], [picture]))
                tr.append(_cell(widths[1], lines))
                table.append(tr)


def _pages(doc) -> list[list]:
    """The body's blocks grouped by PDF page: pdf2docx ends every page with a section break."""
    pages: list[list] = [[]]
    for block in doc.element.body.iterchildren():
        if block.tag == f"{_W}sectPr":
            continue
        pages[-1].append(block)
        if block.find(f".//{_W}sectPr") is not None:
            pages.append([])
    return [page for page in pages if page]


def _paragraphs(blocks) -> list:
    return [p for block in blocks for p in block.iter(f"{_W}p")]


def _text(paragraph) -> str:
    return " ".join("".join(t.text or "" for t in paragraph.iter(f"{_W}t")).split())


def _link_paragraph(paragraph, anchor: str) -> None:
    runs = [child for child in paragraph if child.tag == f"{_W}r"]
    if not runs:
        return
    link = OxmlElement("w:hyperlink")
    link.set(qn("w:anchor"), anchor)
    link.set(qn("w:history"), "1")
    runs[0].addprevious(link)
    for run in runs:
        link.append(run)


def _mark_page(blocks, name: str, bookmark_id: int) -> None:
    paragraphs = _paragraphs(blocks)
    if not paragraphs:
        return
    start = OxmlElement("w:bookmarkStart")
    start.set(qn("w:id"), str(bookmark_id))
    start.set(qn("w:name"), name)
    end = OxmlElement("w:bookmarkEnd")
    end.set(qn("w:id"), str(bookmark_id))
    first = paragraphs[0]
    p_pr = first.find(f"{_W}pPr")
    if p_pr is not None:
        p_pr.addnext(start)
    else:
        first.insert(0, start)
    first.append(end)


# Maps go into Word as JPEG pictures rendered from the PDF (map and scale bar together).
MAP_DPI = 200
# Pictures at least this big on a page (pt²) are maps; the logo and legend swatches are far smaller.
_MAP_MIN_AREA = 150 * 100
_A = "{http://schemas.openxmlformats.org/drawingml/2006/main}"
_WP = "{http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing}"
_EMU_PER_PT = 12700


def _jpeg(pix) -> bytes:
    img = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
    out = io.BytesIO()
    img.save(out, format="JPEG", quality=JPEG_QUALITY, optimize=True)
    return out.getvalue()


def _take_out_maps(pdf: bytes) -> tuple[bytes, int, dict[int, bytes]]:
    """The PDF with each map swapped for a blank stand-in, its page count, and each page's map as JPEG.

    pdf2docx is slow on large pictures (it re-renders the map area at 4x and stores
    lossless PNG), so it converts only the text and tables; the maps are put back after.
    """
    import pymupdf

    maps: dict[int, bytes] = {}
    with pymupdf.open(stream=pdf, filetype="pdf") as doc:
        stand_ins = {}
        for index, page in enumerate(doc):
            for info in page.get_image_info(xrefs=True):
                rect = pymupdf.Rect(info["bbox"])
                if info.get("xref") and rect.width * rect.height >= _MAP_MIN_AREA:
                    maps[index] = _jpeg(page.get_pixmap(clip=rect, dpi=MAP_DPI, alpha=False))
                    stand_ins.setdefault(info["xref"], page)
                    # The picture carries the scale bar and credits drawn over the map; their text
                    # would also come through as Word text and print twice, a little offset.
                    words = [pymupdf.Rect(w[:4]) for w in page.get_text("words") if rect.contains(pymupdf.Rect(w[:4]))]
                    for box in words:
                        page.add_redact_annot(box, fill=False)
                    if words:
                        page.apply_redactions(
                            images=pymupdf.PDF_REDACT_IMAGE_NONE,
                            graphics=pymupdf.PDF_REDACT_LINE_ART_NONE,
                            text=pymupdf.PDF_REDACT_TEXT_REMOVE,
                        )
                    break
        count = doc.page_count
        if not maps:
            return pdf, count, maps
        blank = io.BytesIO()
        Image.new("RGB", (16, 9), (236, 236, 236)).save(blank, format="PNG")
        for xref, page in stand_ins.items():
            page.replace_image(xref, stream=blank.getvalue())
        return doc.tobytes(garbage=3, deflate=True), count, maps


def _put_back_maps(doc, pages: list[list], maps: dict[int, bytes]) -> None:
    min_area = _MAP_MIN_AREA * _EMU_PER_PT * _EMU_PER_PT
    for index, jpeg in maps.items():
        r_id = None
        for block in pages[index]:
            for drawing in block.iter(f"{_WP}inline", f"{_WP}anchor"):
                extent = drawing.find(f"{_WP}extent")
                if extent is None or int(extent.get("cx", 0)) * int(extent.get("cy", 0)) < min_area:
                    continue
                if r_id is None:
                    r_id, _image = doc.part.get_or_add_image(io.BytesIO(jpeg))
                for blip in drawing.iter(f"{_A}blip"):
                    blip.set(qn("r:embed"), r_id)
    used = {blip.get(qn("r:embed")) for blip in doc.element.body.iter(f"{_A}blip")}
    for r_id, rel in list(doc.part.rels.items()):
        if rel.reltype.endswith("/image") and r_id not in used:
            doc.part.drop_rel(r_id)


def _editable_docx(pdf: bytes, contents: Optional[ContentsSpec]) -> bytes:
    light_pdf, page_count, maps = _take_out_maps(pdf)
    doc = Document(io.BytesIO(_pdf_to_docx(light_pdf)))
    pages = _pages(doc)
    if len(pages) != page_count:
        raise ValueError(f"Word conversion made {len(pages)} pages from {page_count}")
    core = doc.core_properties
    core.title = "Appendix figures"
    core.author = "EPSA Report Builder"
    _fix_fonts(doc)
    _fix_picture_tabs(doc)
    _fix_legend_rows(pages)
    _rebuild_legend_tables(pages)
    _put_back_maps(doc, pages, maps)

    if contents is not None:
        first = contents.page_number if contents.page_number is not None else 0
        targets = {}
        for number, entry in enumerate(contents.entries, start=1):
            anchor = _anchor(entry.destination)
            targets[" ".join(entry.label.split())] = anchor
            targets[f".....{entry.page_number}"] = anchor
            index = entry.page_number - first
            if 0 < index < len(pages):
                _mark_page(pages[index], anchor, number)
        for paragraph in _paragraphs(pages[0]):
            anchor = targets.get(_text(paragraph))
            if anchor:
                _link_paragraph(paragraph, anchor)

    out = io.BytesIO()
    doc.save(out)
    return out.getvalue()


def compose_appendix_docx(
    pdf: bytes,
    contents: Optional[ContentsSpec] = None,
    logo_image: Optional[Image.Image] = None,
) -> bytes:
    """The report as an editable Word file: ``pdf`` is the composed report (contents page first when given)."""
    try:
        return _editable_docx(pdf, contents)
    except Exception:  # noqa: BLE001 - a conversion problem must not stop the export
        logger.exception("Editable Word conversion failed; exporting pages as pictures")
        return _picture_docx(pdf, contents=contents, logo_image=logo_image)


__all__ = ["compose_appendix_docx"]
