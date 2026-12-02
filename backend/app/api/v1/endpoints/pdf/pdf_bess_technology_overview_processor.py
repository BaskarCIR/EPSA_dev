"""
BESS Technology Overview — same content as the report UI section.

Overview copy, Battery Technology diagram, utility-scale services diagram,
and formatted safety requirements. This is static product copy, not a
placeholder.
"""

from __future__ import annotations

import html
import logging
import os
import re
from typing import List, Optional, Sequence

from reportlab.lib.pagesizes import letter
from reportlab.lib.units import inch
from reportlab.platypus import Flowable, Image, Paragraph, Spacer

try:
    from .pdf_base_processor import BasePDFProcessor
    from .pdf_models import Section
    from .pdf_numbering_manager import DocumentStateManager
except ImportError:
    from pdf_base_processor import BasePDFProcessor
    from pdf_models import Section
    from pdf_numbering_manager import DocumentStateManager

logger = logging.getLogger(__name__)

_PROCESSOR_DIR = os.path.dirname(os.path.abspath(__file__))
# pdf/ -> endpoints/ -> v1/ -> api/ -> app/  => app/static/images
# pdf/ -> ... -> backend/ -> repo/frontend/public/img
_IMAGE_SEARCH_DIRS = [
    os.path.abspath(os.path.join(_PROCESSOR_DIR, "..", "..", "..", "..", "static", "images")),
    os.path.abspath(os.path.join(_PROCESSOR_DIR, "..", "..", "..", "..", "..", "..", "frontend", "public", "img")),
]


def _find_static_image(*filenames: str) -> Optional[str]:
    for directory in _IMAGE_SEARCH_DIRS:
        for name in filenames:
            path = os.path.join(directory, name)
            if os.path.isfile(path):
                return path
    return None


def _canonical_overview() -> str:
    from app.api.v1.bess_static import technology_overview

    return technology_overview()


def _canonical_safety() -> str:
    from app.api.v1.bess_static import safety_requirements

    return safety_requirements()


def _split_overview(text: str) -> List[str]:
    normalized = re.sub(r"\s+", " ", text).strip()
    marker = "These are classified"
    idx = normalized.find(marker)
    if idx > 0:
        return [normalized[:idx].strip(), normalized[idx:].strip()]
    return [normalized] if normalized else []


def _safety_chunks(text: str) -> List[tuple[str, str]]:
    t = re.sub(r"\s+", " ", text).strip()
    keys = ["A. System Certification", "B. Site Access", "C. NFPA 70"]
    found = [(k, t.find(k)) for k in keys if t.find(k) >= 0]
    found.sort(key=lambda x: x[1])
    chunks: List[tuple[str, str]] = []
    for i, (key, start) in enumerate(found):
        end = found[i + 1][1] if i + 1 < len(found) else len(t)
        body = t[start + len(key) : end].strip().lstrip("-: ").strip()
        chunks.append((key, body))
    return chunks


class BessTechnologyOverviewProcessor(BasePDFProcessor):
    """Renders the full Technology Overview section used on the report page."""

    def get_section_name(self) -> str:
        return "technology-overview"

    def get_section_title(self) -> str:
        return "Technology Overview"

    def _add_static_figure(self, filenames: Sequence[str], caption: str) -> None:
        path = _find_static_image(*filenames)
        if not path:
            logger.warning("Technology overview image not found: %s (searched %s)", filenames, _IMAGE_SEARCH_DIRS)
            self.content.append(
                Paragraph(f"[Image not available: {caption}]", self.styles["Normal"])
            )
            return
        page_width = letter[0] - 1.5 * inch
        try:
            from PIL import Image as PILImage

            with PILImage.open(path) as im:
                w, h = im.size
            height = page_width * (h / float(w)) if w else page_width * 0.45
        except Exception:
            height = page_width * 0.45
        self.content.append(Image(path, width=page_width, height=height))
        figure_number = self.state_manager.add_figure(
            re.sub(r"[^a-z0-9]+", "_", caption.lower()).strip("_")[:40],
            caption,
            self.get_section_name(),
        )
        self.content.append(Paragraph(f"{figure_number}: {caption}", self.styles["FigureCaption"]))
        self.content.append(Spacer(1, 0.15 * inch))

    def process_section(self, section: Section) -> List[Flowable]:
        self.content = []
        data = getattr(section, "technologyOverviewData", None) or {}
        if not isinstance(data, dict):
            data = {}

        display_title = (data.get("title") or "BESS Technology Overview").strip()
        section_number = self.start_section(display_title)
        numbered_title = f"{section_number}. {display_title}"
        section_title = Paragraph(numbered_title, self.styles["SectionTitle"])
        section_title._bookmark_key = "section_technology_overview"
        section_title._bookmark_type = "section"
        self.content.append(section_title)

        body = (data.get("content") or "").strip() or _canonical_overview()
        for para in _split_overview(body):
            self.content.append(Paragraph(html.escape(para), self.styles["Normal"]))
            self.content.append(Spacer(1, 0.1 * inch))

        self.content.append(Paragraph("Battery Technology Overview", self.styles["SubsectionTitle"]))
        self.content.append(Spacer(1, 0.08 * inch))
        self._add_static_figure(
            ("Battery Technology.png", "Battery_Technology.png"),
            "Battery Technology",
        )

        self.content.append(
            Paragraph(
                "Services offered by Utility - Scale Battery Energy Storage Systems",
                self.styles["SubsectionTitle"],
            )
        )
        self.content.append(Spacer(1, 0.08 * inch))
        self.content.append(Paragraph("Battery Uses Overview", self.styles["Normal"]))
        self.content.append(Spacer(1, 0.06 * inch))
        self._add_static_figure(
            ("Battery Uses.png", "Battery_Uses.png"),
            "Battery Uses",
        )

        safety_title = (data.get("safety_title") or "BESS Safety Requirements").strip()
        safety_body = (data.get("safety_content") or data.get("safetyContent") or "").strip() or _canonical_safety()
        self.content.append(Paragraph(safety_title, self.styles["SubsectionTitle"]))
        self.content.append(Spacer(1, 0.08 * inch))

        chunks = _safety_chunks(safety_body)
        if not chunks:
            self.content.append(Paragraph(html.escape(safety_body), self.styles["Normal"]))
        else:
            for title, body_text in chunks:
                if title.startswith("A. System Certification"):
                    parts = [p.strip() for p in re.split(r"\s+o\s+", body_text) if p.strip()]
                    intro = parts[0] if parts else ""
                    items = parts[1:]
                    heading = html.escape(title)
                    if intro:
                        heading = f"<b>{heading}</b> {html.escape(intro)}"
                    else:
                        heading = f"<b>{heading}</b>"
                    self.content.append(Paragraph(heading, self.styles["Normal"]))
                    for item in items:
                        self.content.append(
                            Paragraph(f"• {html.escape(item)}", self.styles["Normal"])
                        )
                    self.content.append(Spacer(1, 0.1 * inch))
                else:
                    self.content.append(
                        Paragraph(
                            f"<b>{html.escape(title)}:</b> {html.escape(body_text)}",
                            self.styles["Normal"],
                        )
                    )
                    self.content.append(Spacer(1, 0.1 * inch))

        self.content.append(Spacer(1, 0.2 * inch))
        return self.content
