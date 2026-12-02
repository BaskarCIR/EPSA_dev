"""Appendix figure page composer.

Draws the landscape appendix page used in CIR desktop studies (Project Vial
Phase I ESA appendices, 10.83 x 7.5 in): heading with brand logo, map frame,
legend, map information with north arrow, notes and data sources, title block
and page number. Positions are in points from the top-left corner and match the
reference page; ``_y`` flips them for ReportLab.
"""

from __future__ import annotations

import base64
import binascii
import io
import logging
from contextvars import ContextVar
from dataclasses import dataclass
from pathlib import Path
from typing import Iterable, List, Optional, Tuple

from PIL import Image, UnidentifiedImageError
from reportlab.lib.colors import Color, HexColor, white
from reportlab.lib.utils import ImageReader, simpleSplit
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

from app.services.report_builder.models import AppendixFigurePage, LegendItem

logger = logging.getLogger(__name__)

PAGE_W, PAGE_H = 780.0, 540.0

STATIC_DIR = Path(__file__).resolve().parents[2] / "static"
FONT_DIR = STATIC_DIR / "fonts"
IMAGE_DIR = STATIC_DIR / "images"

# Frame geometry (top-left origin, points).
OUTER = (12.0, 13.0, 768.0, 528.0)
HEADER_BOTTOM = 79.0
MAP_RIGHT = 625.0
BODY_BOTTOM = 432.0
LEGEND_BOTTOM = 366.0
TITLE_BLOCK_LEFT = 452.0
MAP_IMAGE_BOX = (16.0, 86.0, 621.0, 426.0)
LOGO_BOX = (653.0, 16.0, 759.0, 76.0)
NORTH_ARROW_BOX = (735.0, 383.0, 766.0, 413.0)

MAX_IMAGE_BYTES = 25 * 1024 * 1024
MAX_IMAGE_SIDE = 2400  # px; keeps a 71-page pack well under the size target
PDF_RENDER_DPI = 200


class MapImageError(ValueError):
    """The supplied map image or PDF could not be read."""


@dataclass(frozen=True)
class BrandTheme:
    key: str
    name: str
    primary: str  # heading, borders, box titles, title-block labels
    accent: str  # rules, grid lines, page number
    label_fill: str  # title-block label cells
    logo_path: Optional[Path]
    wordmark: str


BRANDS = {
    "cir": BrandTheme(
        key="cir",
        name="Cleantech Industry Resources",
        primary="#2DA9DE",
        accent="#2DA9DE",
        label_fill="#E6F5FB",
        logo_path=IMAGE_DIR / "company_logo.png",
        wordmark="CLEANTECH INDUSTRY RESOURCES",
    ),
    "solargistix": BrandTheme(
        key="solargistix",
        name="Solargistix",
        primary="#F58220",
        accent="#E97132",
        label_fill="#FDEBDC",
        logo_path=IMAGE_DIR / "report_builder" / "solargistix_logo.png",
        wordmark="SOLARGISTIX",
    ),
}

TEXT = HexColor("#262626")
SUBTITLE = HexColor("#404040")
PLACEHOLDER_FILL = HexColor("#EEEEEE")
PLACEHOLDER_TEXT = HexColor("#8C8C8C")

_FONTS = {"regular": "Helvetica", "bold": "Helvetica-Bold", "italic": "Helvetica-Oblique"}
_fonts_ready = False


def _register_fonts() -> None:
    """Use Avenir Next (the CIR report font) when its files are present."""
    global _fonts_ready
    if _fonts_ready:
        return
    files = {
        "regular": ("RB-AvenirNext", "AvenirNextLTPro-Regular.ttf"),
        "bold": ("RB-AvenirNext-Bold", "AvenirNextLTPro-Bold.ttf"),
        "italic": ("RB-AvenirNext-Italic", "Avenir-Next-LT-Pro-Italic.ttf"),
    }
    try:
        for role, (name, filename) in files.items():
            if name not in pdfmetrics.getRegisteredFontNames():
                pdfmetrics.registerFont(TTFont(name, str(FONT_DIR / filename)))
            _FONTS[role] = name
    except Exception as exc:  # noqa: BLE001 - fall back to Helvetica, never fail the page
        logger.warning("Avenir Next fonts unavailable, using Helvetica: %s", exc)
    _fonts_ready = True


def _y(top: float) -> float:
    """Top-left y (points) to ReportLab's bottom-left y."""
    return PAGE_H - top


def _fit_size(text: str, font: str, size: float, width: float, min_size: float) -> float:
    while size > min_size and pdfmetrics.stringWidth(text, font, size) > width:
        size -= 0.5
    return size


def _truncate(text: str, font: str, size: float, width: float) -> str:
    if pdfmetrics.stringWidth(text, font, size) <= width:
        return text
    while text and pdfmetrics.stringWidth(text + "…", font, size) > width:
        text = text[:-1]
    return text.rstrip() + "…"


# --------------------------------------------------------------------------- map image


def decode_map_image(data_url: str, pdf_page: int = 1) -> Image.Image:
    """Read a PNG, JPEG or PDF data URL into an RGB image no larger than MAX_IMAGE_SIDE."""
    if not data_url.startswith("data:") or "," not in data_url:
        raise MapImageError("Map must be sent as a data URL")
    header, payload = data_url.split(",", 1)
    mime = header[5:].split(";", 1)[0].strip().lower()
    try:
        raw = base64.b64decode(payload, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise MapImageError("Map data is not valid base64") from exc
    return decode_map_bytes(raw, mime, pdf_page)


def decode_map_bytes(raw: bytes, mime: str, pdf_page: int = 1) -> Image.Image:
    """Read PNG, JPEG or PDF bytes into an RGB image no larger than MAX_IMAGE_SIDE."""
    mime = (mime or "").lower()
    if len(raw) > MAX_IMAGE_BYTES:
        raise MapImageError("Map file is larger than 25 MB")

    if mime == "application/pdf":
        image = _render_pdf_page(raw, pdf_page)
    elif mime in ("image/png", "image/jpeg", "image/jpg"):
        try:
            image = Image.open(io.BytesIO(raw))
            image.load()
        except (UnidentifiedImageError, OSError) as exc:
            raise MapImageError("Map image could not be read") from exc
    else:
        raise MapImageError("Map must be a PNG, JPEG or PDF file")

    if image.mode not in ("RGB", "L"):
        background = Image.new("RGB", image.size, (255, 255, 255))
        rgba = image.convert("RGBA")
        background.paste(rgba, mask=rgba.split()[-1])
        image = background
    elif image.mode == "L":
        image = image.convert("RGB")
    image.thumbnail((MAX_IMAGE_SIDE, MAX_IMAGE_SIDE), Image.Resampling.LANCZOS)
    return image


def _render_pdf_page(raw: bytes, page_number: int) -> Image.Image:
    try:
        import pymupdf
    except ImportError as exc:  # pragma: no cover - installed with pdf2docx
        raise MapImageError("PDF maps are not supported on this server") from exc
    try:
        doc = pymupdf.open(stream=raw, filetype="pdf")
    except Exception as exc:  # noqa: BLE001
        raise MapImageError("Map PDF could not be opened") from exc
    with doc:
        if page_number > doc.page_count:
            raise MapImageError(f"Map PDF has {doc.page_count} page(s); page {page_number} does not exist")
        pix = doc[page_number - 1].get_pixmap(dpi=PDF_RENDER_DPI, alpha=False)
        return Image.frombytes("RGB", (pix.width, pix.height), pix.samples)


def _image_reader(image: Image.Image) -> ImageReader:
    buf = io.BytesIO()
    image.save(buf, format="JPEG", quality=88, optimize=True)
    buf.seek(0)
    return ImageReader(buf)


def _contain(img_w: float, img_h: float, box: Tuple[float, float, float, float]):
    """Largest rect with the image's aspect inside box, centred. Returns x0, top, w, h."""
    x0, top, x1, bottom = box
    bw, bh = x1 - x0, bottom - top
    scale = min(bw / img_w, bh / img_h)
    w, h = img_w * scale, img_h * scale
    return x0 + (bw - w) / 2, top + (bh - h) / 2, w, h


# --------------------------------------------------------------------------- scale bar


def nice_scale_length(map_width_m: float) -> Tuple[float, str]:
    """A round distance about a fifth of the map width, in miles or feet."""
    target_mi = map_width_m / 1609.344 / 5
    if target_mi >= 0.1:
        steps = [0.1, 0.25, 0.5, 1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000]
        miles = max([s for s in steps if s <= target_mi] or [steps[0]])
        label = f"{miles:g} mi"
        return miles * 1609.344, label
    target_ft = target_mi * 5280
    steps_ft = [50, 100, 200, 250, 500]
    feet = max([s for s in steps_ft if s <= target_ft] or [steps_ft[0]])
    return feet * 0.3048, f"{feet:g} ft"


def _draw_scale_bar(c: canvas.Canvas, map_rect, map_width_m: float) -> None:
    x0, top, w, h = map_rect
    metres, label = nice_scale_length(map_width_m)
    bar_w = metres / map_width_m * w
    if bar_w < 20 or bar_w > w * 0.6:
        return
    pad = 6.0
    box_w = bar_w + 2 * pad + pdfmetrics.stringWidth(label, _FONTS["regular"], 7) + 4
    box_h = 22.0
    bx, by_top = x0 + 8, top + h - box_h - 8
    c.setFillColor(Color(1, 1, 1, alpha=0.85))
    c.setStrokeColor(Color(0, 0, 0, alpha=0.4))
    c.setLineWidth(0.5)
    c.rect(bx, _y(by_top + box_h), box_w, box_h, stroke=1, fill=1)
    seg = bar_w / 4
    bar_top = by_top + 7
    for i in range(4):
        c.setFillColor(HexColor("#000000") if i % 2 == 0 else white)
        c.setStrokeColor(HexColor("#000000"))
        c.rect(bx + pad + i * seg, _y(bar_top + 4), seg, 4, stroke=1, fill=1)
    c.setFillColor(TEXT)
    c.setFont(_FONTS["regular"], 6)
    c.drawCentredString(bx + pad, _y(bar_top + 12), "0")
    c.setFont(_FONTS["regular"], 7)
    c.drawString(bx + pad + bar_w + 4, _y(bar_top + 4), label)


# --------------------------------------------------------------------------- page parts


def _draw_frame(c: canvas.Canvas, theme: BrandTheme) -> None:
    primary, accent = HexColor(theme.primary), HexColor(theme.accent)
    x0, top, x1, bottom = OUTER
    c.setStrokeColor(primary)
    c.setLineWidth(1.5)
    c.rect(x0, _y(bottom), x1 - x0, bottom - top, stroke=1, fill=0)
    c.setLineWidth(1.0)
    c.setStrokeColor(accent)
    c.line(x0, _y(HEADER_BOTTOM), x1, _y(HEADER_BOTTOM))
    c.line(x0, _y(BODY_BOTTOM), x1, _y(BODY_BOTTOM))
    c.setStrokeColor(primary)
    c.line(MAP_RIGHT, _y(HEADER_BOTTOM), MAP_RIGHT, _y(BODY_BOTTOM))
    c.line(MAP_RIGHT, _y(LEGEND_BOTTOM), x1, _y(LEGEND_BOTTOM))
    c.line(TITLE_BLOCK_LEFT, _y(BODY_BOTTOM), TITLE_BLOCK_LEFT, _y(bottom))


def _draw_header(
    c: canvas.Canvas, page: AppendixFigurePage, theme: BrandTheme, logo_image: Optional[Image.Image] = None
) -> None:
    heading = f"Figure {page.figure_id.strip()}: {page.title.strip()}"
    width = LOGO_BOX[0] - 25 - 10
    size = _fit_size(heading, _FONTS["bold"], 14, width, 10)
    heading = _truncate(heading, _FONTS["bold"], size, width)
    c.setFillColor(HexColor(theme.primary))
    c.setFont(_FONTS["bold"], size)
    c.drawString(25, _y(30 + size * 0.85), heading)

    if page.appendix_title.strip():
        sub = page.appendix_title.strip().upper()
        sub_size = _fit_size(sub, _FONTS["bold"], 11, width, 7.5)
        sub = _truncate(sub, _FONTS["bold"], sub_size, width)
        c.setFillColor(SUBTITLE)
        c.setFont(_FONTS["bold"], sub_size)
        c.drawString(25, _y(53 + sub_size * 0.85), sub)

    _draw_logo(c, theme, logo_image)


def _draw_logo(c: canvas.Canvas, theme: BrandTheme, logo_image: Optional[Image.Image] = None) -> None:
    if logo_image is not None:
        try:
            x, top, w, h = _contain(logo_image.width, logo_image.height, LOGO_BOX)
            c.drawImage(ImageReader(logo_image), x, _y(top + h), w, h, mask="auto")
            return
        except Exception as exc:  # noqa: BLE001 - a bad logo must not stop the page
            logger.warning("Uploaded logo could not be drawn: %s", exc)
    if theme.logo_path and theme.logo_path.is_file():
        try:
            with Image.open(theme.logo_path) as logo:
                x, top, w, h = _contain(logo.width, logo.height, LOGO_BOX)
            c.drawImage(
                str(theme.logo_path), x, _y(top + h), w, h, mask="auto", preserveAspectRatio=True
            )
            return
        except Exception as exc:  # noqa: BLE001 - a missing logo must not stop the page
            logger.warning("Brand logo %s could not be drawn: %s", theme.logo_path, exc)
    x0, top, x1, bottom = LOGO_BOX
    size = _fit_size(theme.wordmark, _FONTS["bold"], 14, x1 - x0, 6)
    c.setFillColor(HexColor(theme.primary))
    c.setFont(_FONTS["bold"], size)
    c.drawCentredString((x0 + x1) / 2, _y((top + bottom) / 2 + size / 3), theme.wordmark)


def _draw_map(c: canvas.Canvas, page: AppendixFigurePage, image: Optional[Image.Image]) -> None:
    x0, top, x1, bottom = MAP_IMAGE_BOX
    if image is None:
        c.setFillColor(PLACEHOLDER_FILL)
        c.rect(x0, _y(bottom), x1 - x0, bottom - top, stroke=0, fill=1)
        c.setFillColor(PLACEHOLDER_TEXT)
        c.setFont(_FONTS["bold"], 14)
        c.drawCentredString((x0 + x1) / 2, _y((top + bottom) / 2), "Map image")
        c.setFont(_FONTS["italic"], 9)
        c.drawCentredString(
            (x0 + x1) / 2, _y((top + bottom) / 2 + 16), "Upload a PNG, JPEG or PDF (16:9 fills the frame)"
        )
        return
    rect = _contain(image.width, image.height, MAP_IMAGE_BOX)
    x, img_top, w, h = rect
    c.drawImage(_image_reader(image), x, _y(img_top + h), w, h)
    if page.map_width_m:
        _draw_scale_bar(c, rect, page.map_width_m)


# Set while composing the PDF that becomes the Word file: pdf2docx drops small
# round shapes, turns thick lines into thin borders and shifts the labels next
# to vector swatches, so every legend swatch is drawn as a small picture.
_FOR_WORD: ContextVar[bool] = ContextVar("report_builder_pdf_for_word", default=False)


def _swatch_picture(item: LegendItem, w: float, h: float, compact: bool) -> ImageReader:
    """The swatch box as a picture, drawn as ``_draw_swatch`` draws it on the PDF page."""
    from PIL import ImageDraw

    scale = 12  # pixels per point
    W, H = round(w * scale), round(h * scale)
    img = Image.new("RGB", (W, H), (255, 255, 255))
    draw = ImageDraw.Draw(img)
    if item.kind == "line":
        half = 2.25 * scale / 2
        draw.rectangle((0, H / 2 - half, W, H / 2 + half), fill=item.color)
    elif item.kind == "dashed":
        half = 2.25 * scale / 2
        for x0 in range(0, W, 7 * scale):
            draw.rectangle((x0, H / 2 - half, min(x0 + 4 * scale, W), H / 2 + half), fill=item.color)
    elif item.kind == "point":
        r = 4.0 * scale
        draw.ellipse((W / 2 - r, H / 2 - r, W / 2 + r, H / 2 + r), fill=item.color, outline="#000000", width=round(0.6 * scale))
    else:
        # The PDF stroke is centred on the box edge; half of it falls outside, so draw it inside at half width.
        edge = round((1.25 if compact else 1.75) * scale / 2)
        draw.rectangle((0, 0, W - 1, H - 1), fill=item.fill or "#FFFFFF", outline=item.color, width=max(edge, 1))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    buf.seek(0)
    return ImageReader(buf)


def _draw_swatch(c: canvas.Canvas, item: LegendItem, x: float, top: float, compact: bool = False) -> None:
    w, h = (22.0, 10.0) if compact else (26.0, 13.0)
    stroke = HexColor(item.color)
    if _FOR_WORD.get():
        c.drawImage(_swatch_picture(item, w, h, compact), x, _y(top + h), w, h)
    elif item.kind in ("line", "dashed"):
        c.setStrokeColor(stroke)
        c.setLineWidth(2.25)
        if item.kind == "dashed":
            c.setDash(4, 3)
        c.line(x, _y(top + h / 2), x + w, _y(top + h / 2))
        c.setDash()
    elif item.kind == "point":
        c.setFillColor(stroke)
        c.setStrokeColor(HexColor("#000000"))
        c.setLineWidth(0.6)
        c.circle(x + w / 2, _y(top + h / 2), 4.0, stroke=1, fill=1)
    else:
        c.setStrokeColor(stroke)
        c.setLineWidth(1.25 if compact else 1.75)
        if item.fill:
            c.setFillColor(HexColor(item.fill))
        c.rect(x, _y(top + h), w, h, stroke=1, fill=1 if item.fill else 0)


# Legends longer than this use compact rows (as the editor does, FigurePage.tsx):
# B2 lists the boundary plus up to 15 land-cover classes.
COMPACT_LEGEND_ROWS = 12


def _draw_legend(c: canvas.Canvas, legend: List[LegendItem], theme: BrandTheme) -> None:
    c.setFillColor(HexColor(theme.primary))
    c.setFont(_FONTS["bold"], 9)
    c.drawString(631, _y(84 + 9 * 0.85), "LEGEND")
    if not legend:
        return
    compact = len(legend) > COMPACT_LEGEND_ROWS
    base_font, base_line, base_row, swatch_h = (7.0, 8.4, 11.0, 10.0) if compact else (8.0, 10.0, 14.0, 13.0)
    label_x, label_w = 663.0, 768.0 - 663.0 - 4.0
    top, limit = 104.0, LEGEND_BOTTOM - 6.0
    # Smaller text (down to 65%) when long labels would not fit even 1.5 pt apart, so no row is lost.
    for k in (1.0, 0.95, 0.9, 0.85, 0.8, 0.75, 0.7, 0.65):
        font_size, line_h, min_row = base_font * k, base_line * k, base_row * k
        wrapped = [simpleSplit(item.label, _FONTS["regular"], font_size, label_w)[:3] for item in legend]
        heights = [max(len(lines) * line_h, min_row) for lines in wrapped]
        if sum(heights) + 1.5 * (len(legend) - 1) <= limit - top:
            break
    # 7 pt between rows when there is room (as on the page), closer for long legends.
    gap = max(1.5, min(7.0, (limit - top - sum(heights)) / max(len(legend) - 1, 1)))
    for item, lines, row_h in zip(legend, wrapped, heights):
        if top + row_h > limit + 0.5:
            break
        _draw_swatch(c, item, 632.0, top + (row_h - swatch_h) / 2, compact)
        c.setFillColor(TEXT)
        c.setFont(_FONTS["regular"], font_size)
        text_top = top + (row_h - len(lines) * line_h) / 2
        for i, line in enumerate(lines):
            c.drawString(label_x, _y(text_top + line_h * 0.8 + i * line_h), line)
        top += row_h + gap


def _draw_north_arrow(c: canvas.Canvas) -> None:
    x0, top, x1, bottom = NORTH_ARROW_BOX
    cx = (x0 + x1) / 2
    tip, base = top + 9, bottom
    c.setStrokeColor(HexColor("#000000"))
    c.setLineWidth(0.6)
    c.setFillColor(HexColor("#000000"))
    left = c.beginPath()
    left.moveTo(cx, _y(tip))
    left.lineTo(cx - 6, _y(base))
    left.lineTo(cx, _y(base - 5))
    left.close()
    c.drawPath(left, stroke=1, fill=1)
    right = c.beginPath()
    right.moveTo(cx, _y(tip))
    right.lineTo(cx + 6, _y(base))
    right.lineTo(cx, _y(base - 5))
    right.close()
    c.setFillColor(white)
    c.drawPath(right, stroke=1, fill=1)
    c.setFillColor(HexColor("#000000"))
    c.setFont(_FONTS["bold"], 8)
    c.drawCentredString(cx, _y(top + 7), "N")


def _draw_map_information(c: canvas.Canvas, page: AppendixFigurePage, theme: BrandTheme) -> None:
    info = page.map_information
    c.setFillColor(HexColor(theme.primary))
    c.setFont(_FONTS["bold"], 9)
    c.drawString(632, _y(370 + 9 * 0.85), "MAP INFORMATION")
    width = NORTH_ARROW_BOX[0] - 632 - 3
    rows = [
        ("Assessment Type:", info.assessment_type),
        ("Coordinate System:", info.coordinate_system + ("*" if info.coordinate_note else "")),
    ]
    top = 383.0
    for label, value in rows:
        c.setFillColor(HexColor("#000000"))
        c.setFont(_FONTS["italic"], 7)
        c.drawString(632, _y(top + 6), label)
        c.setFont(_FONTS["regular"], 7)
        c.drawString(632, _y(top + 14.5), _truncate(value, _FONTS["regular"], 7, width))
        top += 21
    if info.coordinate_note:
        note = "*" + info.coordinate_note
        size = _fit_size(note, _FONTS["regular"], 5, 768 - 632 - 4, 3.5)
        c.setFont(_FONTS["regular"], size)
        c.drawString(632, _y(426), _truncate(note, _FONTS["regular"], size, 768 - 632 - 4))
    _draw_north_arrow(c)


def _draw_notes(c: canvas.Canvas, page: AppendixFigurePage, theme: BrandTheme) -> None:
    c.setFillColor(HexColor(theme.primary))
    c.setFont(_FONTS["bold"], 9)
    c.drawString(18, _y(436 + 9 * 0.85), "NOTES & DATA SOURCES")
    if not page.notes:
        return
    text_x, width = 36.0, TITLE_BLOCK_LEFT - 36.0 - 8.0
    top_limit, bottom_limit = 449.0, 508.0
    size = 9.0
    while True:
        line_h = size + 2.2
        blocks = [simpleSplit(note, _FONTS["regular"], size, width) for note in page.notes]
        total = sum(len(b) for b in blocks) * line_h
        if total <= bottom_limit - top_limit or size <= 6.5:
            break
        size -= 0.5
    c.setFillColor(HexColor("#000000"))
    c.setFont(_FONTS["regular"], size)
    top = top_limit
    for number, lines in enumerate(blocks, start=1):
        for i, line in enumerate(lines):
            if top + line_h > bottom_limit + 1:
                return
            if i == 0:
                c.drawString(18, _y(top + size), f"{number}.")
            c.drawString(text_x, _y(top + size), line)
            top += line_h


def _draw_page_number(c: canvas.Canvas, page: AppendixFigurePage, theme: BrandTheme) -> None:
    if page.page_number is None:
        return
    c.setFillColor(HexColor(theme.accent))
    c.setFont(_FONTS["regular"], 8)
    c.drawString(19, _y(514 + 8 * 0.85), f"Page | {page.page_number}")


def _cell(c, x0, x1, top, bottom, text, font, size, color, fill=None, grid=None, align="center"):
    if fill is not None:
        c.setFillColor(fill)
        c.rect(x0, _y(bottom), x1 - x0, bottom - top, stroke=0, fill=1)
    text = _truncate(text, font, size, x1 - x0 - 6)
    c.setFillColor(color)
    c.setFont(font, size)
    baseline = _y((top + bottom) / 2 + size * 0.35)
    if align == "left":
        c.drawString(x0 + 11, baseline, text)
    else:
        c.drawCentredString((x0 + x1) / 2, baseline, text)


def _draw_title_block(c: canvas.Canvas, page: AppendixFigurePage, theme: BrandTheme) -> None:
    tb = page.title_block
    primary, label_fill, accent = HexColor(theme.primary), HexColor(theme.label_fill), HexColor(theme.accent)
    xs = (452.0, 531.0, 624.0, 696.0, 768.0)
    rows = (432.0, 456.0, 480.0, 504.0, 528.0)
    bold, regular = _FONTS["bold"], _FONTS["regular"]

    _cell(c, xs[0], xs[1], rows[0], rows[1], "Project", bold, 9, primary, fill=label_fill, align="left")
    _cell(c, xs[1], xs[4], rows[0], rows[1], tb.project, bold, 9, TEXT)
    pairs = (
        ("Client", tb.client, "Figure No.", page.figure_id.strip()),
        ("Date", tb.date, "Revision", tb.revision),
        ("Prepared by", tb.prepared_by, "Checked by", tb.checked_by),
    )
    for r, (l1, v1, l2, v2) in enumerate(pairs, start=1):
        top, bottom = rows[r], rows[r + 1]
        _cell(c, xs[0], xs[1], top, bottom, l1, bold, 9, primary, fill=label_fill, align="left")
        _cell(c, xs[1], xs[2], top, bottom, v1, regular, 9, TEXT)
        _cell(c, xs[2], xs[3], top, bottom, l2, bold, 9, primary, fill=label_fill, align="left")
        _cell(c, xs[3], xs[4], top, bottom, v2, regular, 9, TEXT)

    c.setStrokeColor(accent)
    c.setLineWidth(0.75)
    for y in rows[1:-1]:
        c.line(xs[0], _y(y), xs[4], _y(y))
    c.line(xs[1], _y(rows[0]), xs[1], _y(rows[-1]))
    for x in (xs[2], xs[3]):
        c.line(x, _y(rows[1]), x, _y(rows[-1]))


# --------------------------------------------------------------------------- public API


def theme_for(page: AppendixFigurePage) -> BrandTheme:
    """Drawing colours for a page: its own theme if it has one, else its brand."""
    if page.theme is None:
        return BRANDS[page.brand]
    t = page.theme
    return BrandTheme(
        key="custom",
        name=t.name,
        primary=t.primary,
        accent=t.accent,
        label_fill=t.label_fill,
        logo_path=BRANDS["cir"].logo_path if t.logo_builtin == "cir" and not t.logo_file_id else None,
        wordmark=t.wordmark or t.name.upper(),
    )


def decode_logo(raw: bytes) -> Image.Image:
    """Read an uploaded PNG/JPEG logo, keeping transparency."""
    try:
        image = Image.open(io.BytesIO(raw))
        image.load()
    except (UnidentifiedImageError, OSError) as exc:
        raise MapImageError("Logo image could not be read") from exc
    image = image.convert("RGBA")
    image.thumbnail((900, 900), Image.Resampling.LANCZOS)
    return image


def _draw_page(
    c: canvas.Canvas,
    page: AppendixFigurePage,
    image: Optional[Image.Image] = None,
    logo_image: Optional[Image.Image] = None,
) -> None:
    theme = theme_for(page)
    if image is None and page.map_image:
        image = decode_map_image(page.map_image, page.map_pdf_page)
    c.setFillColor(white)
    c.rect(0, 0, PAGE_W, PAGE_H, stroke=0, fill=1)
    _draw_map(c, page, image)
    _draw_header(c, page, theme, logo_image)
    _draw_legend(c, page.legend, theme)
    _draw_map_information(c, page, theme)
    _draw_notes(c, page, theme)
    _draw_title_block(c, page, theme)
    _draw_page_number(c, page, theme)
    _draw_frame(c, theme)


@dataclass(frozen=True)
class ContentsEntry:
    label: str  # "Appendix A - Regional Location and Site Boundary Map"
    page_number: int
    destination: str  # bookmark on the appendix's first page; the row links to it


@dataclass(frozen=True)
class ContentsSpec:
    """The "Appendices" list page printed before the figures."""

    theme: BrandTheme
    title: str
    subtitle: str
    heading: str
    page_heading: str
    footer: str
    project: str
    page_number: Optional[int]
    entries: Tuple[ContentsEntry, ...]


# Contents page geometry (top-left origin, points), after the CIR / Solargistix reference page.
CONTENTS_LOGO_BOX = (28.0, 20.0, 128.0, 72.0)
CONTENTS_LEFT, CONTENTS_RIGHT = 132.0, 648.0
CONTENTS_FIRST_ROW, CONTENTS_LAST_ROW = 243.0, 490.0
CONTENTS_ROW_GAP = 30.0


def contents_row_gap(count: int) -> float:
    """30 pt between rows, closer when many sections would run past the footer."""
    if count <= 1:
        return CONTENTS_ROW_GAP
    return min(CONTENTS_ROW_GAP, (CONTENTS_LAST_ROW - CONTENTS_FIRST_ROW) / (count - 1))


def _draw_contents_logo(c: canvas.Canvas, theme: BrandTheme, logo_image: Optional[Image.Image]) -> None:
    sources: list = []
    if logo_image is not None:
        sources.append(logo_image)
    if theme.logo_path and theme.logo_path.is_file():
        sources.append(theme.logo_path)
    for source in sources:
        try:
            if isinstance(source, Image.Image):
                x, top, w, h = _contain(source.width, source.height, CONTENTS_LOGO_BOX)
                c.drawImage(ImageReader(source), x, _y(top + h), w, h, mask="auto")
            else:
                with Image.open(source) as logo:
                    x, top, w, h = _contain(logo.width, logo.height, CONTENTS_LOGO_BOX)
                c.drawImage(str(source), x, _y(top + h), w, h, mask="auto")
            return
        except Exception as exc:  # noqa: BLE001 - a bad logo must not stop the page
            logger.warning("Contents logo could not be drawn: %s", exc)
    x0, top, x1, bottom = CONTENTS_LOGO_BOX
    size = _fit_size(theme.wordmark, _FONTS["bold"], 14, x1 - x0, 6)
    c.setFillColor(HexColor(theme.primary))
    c.setFont(_FONTS["bold"], size)
    c.drawString(x0, _y((top + bottom) / 2 + size / 3), theme.wordmark)


def _draw_contents_page(
    c: canvas.Canvas, spec: ContentsSpec, logo_image: Optional[Image.Image], targets: frozenset = frozenset()
) -> None:
    theme = spec.theme
    primary, accent, black = HexColor(theme.primary), HexColor(theme.accent), HexColor("#000000")
    c.setFillColor(white)
    c.rect(0, 0, PAGE_W, PAGE_H, stroke=0, fill=1)
    c.setFillColor(accent)
    c.rect(0, _y(10), PAGE_W, 10, stroke=0, fill=1)
    _draw_contents_logo(c, theme, logo_image)

    if spec.project:
        size = _fit_size(spec.project, _FONTS["italic"], 11, 300, 7)
        c.setFillColor(accent)
        c.setFont(_FONTS["italic"], size)
        c.drawRightString(738, _y(49), spec.project)

    center = PAGE_W / 2
    if spec.title:
        size = _fit_size(spec.title, _FONTS["bold"], 29, 640, 14)
        c.setFillColor(primary)
        c.setFont(_FONTS["bold"], size)
        c.drawCentredString(center, _y(114 + size * 0.35), spec.title)
    if spec.subtitle:
        size = _fit_size(spec.subtitle, _FONTS["bold"], 13, 640, 8)
        c.setFillColor(black)
        c.setFont(_FONTS["bold"], size)
        c.drawCentredString(center, _y(150 + size * 0.35), spec.subtitle)

    c.setFillColor(primary)
    c.setFont(_FONTS["bold"], 11)
    c.drawString(CONTENTS_LEFT, _y(217), spec.heading)
    c.drawRightString(CONTENTS_RIGHT, _y(217), spec.page_heading)

    gap = contents_row_gap(len(spec.entries))
    size = 11.0 if gap >= 22 else max(7.0, gap * 0.5)
    for index, entry in enumerate(spec.entries):
        baseline = _y(CONTENTS_FIRST_ROW + index * gap + size * 0.35)
        number = f".....{entry.page_number}"
        c.setFont(_FONTS["regular"], size)
        number_w = pdfmetrics.stringWidth(number, _FONTS["regular"], size)
        label = _truncate(entry.label, _FONTS["regular"], size, CONTENTS_RIGHT - CONTENTS_LEFT - number_w - 24)
        label_w = pdfmetrics.stringWidth(label, _FONTS["regular"], size)
        c.setFillColor(black)
        c.drawString(CONTENTS_LEFT, baseline, label)
        c.drawRightString(CONTENTS_RIGHT, baseline, number)
        c.setStrokeColor(black)
        c.setLineWidth(0.6)
        c.line(CONTENTS_LEFT, baseline - 2, CONTENTS_LEFT + label_w, baseline - 2)
        # The whole row links to the appendix's first page.
        if entry.destination in targets:
            c.linkRect("", entry.destination, (CONTENTS_LEFT, baseline - 4, CONTENTS_RIGHT, baseline + size), relative=0, thickness=0)

    c.setFillColor(accent)
    if spec.page_number is not None:
        c.setFont(_FONTS["regular"], 8)
        c.drawString(19, _y(514 + 8 * 0.85), f"Page | {spec.page_number}")
    if spec.footer:
        c.setFont(_FONTS["regular"], 9)
        c.drawRightString(760, _y(514 + 9 * 0.85), _truncate(spec.footer, _FONTS["regular"], 9, 400))


def compose_appendix_pdf(
    pages: Iterable[AppendixFigurePage],
    start_page: Optional[int] = None,
    images: Optional[List[Optional[Image.Image]]] = None,
    logo_image: Optional[Image.Image] = None,
    contents: Optional[ContentsSpec] = None,
    bookmarks: Optional[List[Optional[str]]] = None,
    for_word: bool = False,
) -> bytes:
    """Render appendix figure pages into one landscape PDF.

    ``start_page`` renumbers the pages consecutively; otherwise each page keeps
    its own ``page_number``. ``images`` (aligned with ``pages``) supplies maps
    already read from storage; otherwise ``map_image`` data URLs are decoded.
    Raises ``MapImageError`` for an unreadable map. ``for_word`` shapes the PDF
    for conversion to Word (see ``_FOR_WORD``).
    """
    token = _FOR_WORD.set(for_word)
    try:
        return _compose(pages, start_page, images, logo_image, contents, bookmarks)
    finally:
        _FOR_WORD.reset(token)


def _compose(pages, start_page, images, logo_image, contents, bookmarks) -> bytes:
    _register_fonts()
    buf = io.BytesIO()
    # Start pages in Avenir so the PDF carries no unused Helvetica resource.
    c = canvas.Canvas(buf, pagesize=(PAGE_W, PAGE_H), pageCompression=1, initialFontName=_FONTS["regular"])
    c.setTitle("Appendix figures")
    c.setAuthor("EPSA Report Builder")
    count = 0
    if contents is not None:
        _draw_contents_page(c, contents, logo_image, frozenset(b for b in bookmarks or [] if b))
        c.bookmarkPage("contents", fit="Fit")
        c.addOutlineEntry("Contents", "contents", level=0)
        c.showPage()
    outline = {e.destination: e.label for e in contents.entries} if contents is not None else {}
    for index, page in enumerate(pages):
        if start_page is not None:
            page = page.model_copy(update={"page_number": start_page + index})
        image = images[index] if images is not None and index < len(images) else None
        _draw_page(c, page, image, logo_image)
        bookmark = bookmarks[index] if bookmarks is not None and index < len(bookmarks) else None
        if bookmark:
            c.bookmarkPage(bookmark, fit="Fit")
            if bookmark in outline:
                c.addOutlineEntry(outline[bookmark], bookmark, level=0)
        c.showPage()
        count += 1
    if count == 0:
        raise ValueError("At least one page is required")
    c.save()
    return buf.getvalue()


PREVIEW_DPI = 150


def render_pdf_page_png(pdf: bytes, page_number: int = 1, dpi: int = PREVIEW_DPI) -> bytes:
    """Rasterise one page of a composed PDF to PNG for the on-screen preview."""
    import pymupdf

    with pymupdf.open(stream=pdf, filetype="pdf") as doc:
        pix = doc[page_number - 1].get_pixmap(dpi=dpi, alpha=False)
        return pix.tobytes("png")


def brand_options() -> List[dict]:
    return [
        {
            "key": theme.key,
            "name": theme.name,
            "primary": theme.primary,
            "accent": theme.accent,
            "has_logo": bool(theme.logo_path and theme.logo_path.is_file()),
        }
        for theme in BRANDS.values()
    ]


__all__ = [
    "BRANDS",
    "ContentsEntry",
    "ContentsSpec",
    "MapImageError",
    "PAGE_H",
    "PAGE_W",
    "brand_options",
    "compose_appendix_pdf",
    "decode_logo",
    "decode_map_bytes",
    "decode_map_image",
    "nice_scale_length",
    "render_pdf_page_png",
    "theme_for",
]
