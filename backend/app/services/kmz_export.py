"""KMZ packaging for Google Earth exports.

A KMZ is a zip holding ``doc.kml`` plus the images it references. EPSA exports
carry three screen overlays that stay fixed while the user pans: the CIR logo
(top left), the EPSA logo (top right) and a legend (bottom right). The frontend
report export (``frontend/src/components/report/utils/kmzExport.ts``) draws the
same overlays, so keep the layout constants below in step with it.
"""

import io
import math
import re
import zipfile
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Iterable, List, Optional

from PIL import Image, ImageDraw, ImageFont

STATIC_DIR = Path(__file__).resolve().parent.parent / "static"
CIR_LOGO_PATH = STATIC_DIR / "images" / "company_logo.png"
EPSA_LOGO_PATH = STATIC_DIR / "images" / "EPSA-logo-black.png"
FONT_REGULAR_PATH = STATIC_DIR / "fonts" / "AvenirNextLTPro-Regular.ttf"
FONT_BOLD_PATH = STATIC_DIR / "fonts" / "AvenirNextLTPro-Demi.ttf"

CIR_LOGO_HREF = "files/cir-logo.png"
EPSA_LOGO_HREF = "files/epsa-logo.png"
LEGEND_HREF = "files/legend.png"

KMZ_MEDIA_TYPE = "application/vnd.google-earth.kmz"

# Images are drawn at 2x and shown at 1x so they stay sharp on high-DPI screens.
SCALE = 2
LOGO_HEIGHT = 40
LOGO_PADDING = 8
EDGE_INSET = 12
# Clears Google Earth's navigation controls in the top-right corner.
EPSA_LOGO_RIGHT_INSET = 110
# Clears the "Google Earth" watermark and status bar at the bottom.
LEGEND_BOTTOM_OFFSET = 64


@dataclass(frozen=True)
class LegendItem:
    label: str
    color: str
    is_stroke: bool = False


@dataclass(frozen=True)
class OverlayImage:
    png: bytes
    width: int
    height: int


def _hex_to_rgb(hex_color: str) -> tuple:
    hex_color = hex_color.lstrip("#")
    return tuple(int(hex_color[i:i + 2], 16) for i in (0, 2, 4))


def _font(path: Path, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(str(path), size * SCALE)


def _to_overlay(image: Image.Image) -> OverlayImage:
    buffer = io.BytesIO()
    image.save(buffer, format="PNG", optimize=True)
    return OverlayImage(buffer.getvalue(), image.width // SCALE, image.height // SCALE)


@lru_cache(maxsize=None)
def render_logo(path: Path) -> OverlayImage:
    """Draw a logo on a light rounded panel so it reads over satellite imagery."""
    logo = Image.open(path).convert("RGBA")
    logo_h = LOGO_HEIGHT * SCALE
    # Even widths keep the 1x display size a whole number of pixels.
    logo_w = round(logo.width * logo_h / logo.height / 2) * 2
    logo = logo.resize((logo_w, logo_h), Image.LANCZOS)

    pad = LOGO_PADDING * SCALE
    panel = Image.new("RGBA", (logo.width + 2 * pad, logo.height + 2 * pad), (0, 0, 0, 0))
    ImageDraw.Draw(panel).rounded_rectangle(
        (0, 0, panel.width - 1, panel.height - 1), radius=6 * SCALE, fill=(255, 255, 255, 235)
    )
    panel.alpha_composite(logo, (pad, pad))
    return _to_overlay(panel)


def render_legend(sections: List[tuple]) -> OverlayImage:
    """Draw the legend panel in the style of EPSA's on-map legend.

    ``sections`` is a list of ``(title, [LegendItem, ...])``; empty sections are
    skipped.
    """
    title_font = _font(FONT_BOLD_PATH, 13)
    item_font = _font(FONT_REGULAR_PATH, 12)
    pad, row_h, title_h, gap = 12 * SCALE, 20 * SCALE, 22 * SCALE, 8 * SCALE
    swatch_w, swatch_h, label_x = 18 * SCALE, 12 * SCALE, 26 * SCALE

    sections = [(title, items) for title, items in sections if items]
    measure = ImageDraw.Draw(Image.new("RGBA", (1, 1)))
    text_w = max(
        [measure.textlength(title, font=title_font) for title, _ in sections]
        + [label_x + measure.textlength(item.label, font=item_font)
           for _, items in sections for item in items]
    )
    width = math.ceil(text_w / 2) * 2 + 2 * pad
    height = 2 * pad + sum(title_h + len(items) * row_h for _, items in sections)
    height += gap * (len(sections) - 1)

    image = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    draw.rounded_rectangle(
        (0, 0, width - 1, height - 1), radius=8 * SCALE,
        fill=(24, 24, 27, 215), outline=(255, 255, 255, 40), width=SCALE,
    )

    y = pad
    for title, items in sections:
        draw.text((pad, y + title_h // 2), title, font=title_font, fill=(255, 255, 255, 255), anchor="lm")
        y += title_h
        for item in items:
            mid = y + row_h // 2
            rgb = _hex_to_rgb(item.color)
            if item.is_stroke:
                draw.line((pad, mid, pad + swatch_w, mid), fill=rgb, width=3 * SCALE)
            else:
                draw.rounded_rectangle(
                    (pad, mid - swatch_h // 2, pad + swatch_w, mid + swatch_h // 2),
                    radius=2 * SCALE, fill=rgb, outline=(255, 255, 255, 70), width=SCALE,
                )
            draw.text((pad + label_x, mid), item.label, font=item_font, fill=(235, 235, 235, 255), anchor="lm")
            y += row_h
        y += gap
    return _to_overlay(image)


def _screen_overlay(name: str, href: str, image: OverlayImage, overlay_xy: str, screen_xy: str) -> str:
    return f"""
    <ScreenOverlay>
      <name>{name}</name>
      <Icon><href>{href}</href></Icon>
      {overlay_xy}
      {screen_xy}
      <size x="{image.width}" y="{image.height}" xunits="pixels" yunits="pixels"/>
    </ScreenOverlay>"""


def screen_overlays_kml(legend: Optional[OverlayImage]) -> str:
    """KML for the logo and legend overlays, to place inside <Document>.

    ``legend`` is None when the export has no legend entries; the legend
    overlay is then left out.
    """
    return "".join([
        _screen_overlay(
            "CIR Logo", CIR_LOGO_HREF, render_logo(CIR_LOGO_PATH),
            '<overlayXY x="0" y="1" xunits="fraction" yunits="fraction"/>',
            f'<screenXY x="{EDGE_INSET}" y="{EDGE_INSET}" xunits="pixels" yunits="insetPixels"/>',
        ),
        _screen_overlay(
            "EPSA Logo", EPSA_LOGO_HREF, render_logo(EPSA_LOGO_PATH),
            '<overlayXY x="1" y="1" xunits="fraction" yunits="fraction"/>',
            f'<screenXY x="{EPSA_LOGO_RIGHT_INSET}" y="{EDGE_INSET}" xunits="insetPixels" yunits="insetPixels"/>',
        ),
        _screen_overlay(
            "Legend", LEGEND_HREF, legend,
            '<overlayXY x="1" y="0" xunits="fraction" yunits="fraction"/>',
            f'<screenXY x="{EDGE_INSET}" y="{LEGEND_BOTTOM_OFFSET}" xunits="insetPixels" yunits="pixels"/>',
        ) if legend else "",
    ])


def build_kmz(kml: str, legend: Optional[OverlayImage]) -> bytes:
    """Zip ``kml`` with the images that ``screen_overlays_kml`` references."""
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as kmz:
        # Google Earth reads the first .kml entry, so doc.kml must come first.
        kmz.writestr("doc.kml", kml)
        kmz.writestr(CIR_LOGO_HREF, render_logo(CIR_LOGO_PATH).png)
        kmz.writestr(EPSA_LOGO_HREF, render_logo(EPSA_LOGO_PATH).png)
        if legend:
            kmz.writestr(LEGEND_HREF, legend.png)
    return buffer.getvalue()


def kmz_filename(project_name: str) -> str:
    """The project name as a filename, minus characters Windows/macOS reject."""
    name = re.sub(r'[\\/:*?"<>|\x00-\x1f]', "", project_name or "").strip().rstrip(".")
    return f"{name or 'EPSA Project'}.kmz"


def legend_items_for(present: Iterable[str], catalogue: List[tuple]) -> List[LegendItem]:
    """Pick catalogue entries ``(key, label, color, is_stroke)`` whose key is present."""
    present = set(present)
    return [LegendItem(label, color, is_stroke) for key, label, color, is_stroke in catalogue if key in present]
