"""Quality of Life PDF processor: AreaVibes livability of the project's AHJ (or nearest urban centre)."""

import logging
from typing import List, Optional

from reportlab.lib.colors import HexColor, white
from reportlab.lib.pagesizes import letter
from reportlab.lib.units import inch
from reportlab.platypus import Flowable, Image, Paragraph, Spacer

try:
    from .pdf_base_processor import BasePDFProcessor
    from .pdf_constants import TARGET_HEIGHT, TARGET_WIDTH
    from .pdf_models import Section
except ImportError:
    from pdf_base_processor import BasePDFProcessor
    from pdf_constants import TARGET_HEIGHT, TARGET_WIDTH
    from pdf_models import Section

logger = logging.getLogger(__name__)

# AreaVibes palette: blue livability score, then grades from green (A) to red (F).
SCORE_COLOR = "#2B7BB9"
GRADE_COLORS = {"A": "#8DA33D", "B": "#B5C33A", "C": "#F5B841", "D": "#F0883C", "F": "#E8533A"}
NO_GRADE_COLOR = "#BDBDBD"


def grade_color(grade: Optional[str]) -> str:
    return GRADE_COLORS.get(str(grade or "").strip()[:1].upper(), NO_GRADE_COLOR)


class LivabilityBadges(Flowable):
    """A row of filled circles (score, then one per indicator grade) with labels underneath."""

    def __init__(self, items: List[tuple], width: float):
        super().__init__()
        self.items = items  # (value text, label, hex colour)
        self.width = width
        self.radius = min(0.27 * inch, width / max(len(items), 1) / 2 - 3)
        self.height = 2 * self.radius + 0.42 * inch

    def wrap(self, avail_width, avail_height):
        return self.width, self.height

    def draw(self):
        c = self.canv
        step = self.width / len(self.items)
        cy = self.height - self.radius - 1
        for i, (value, label, color) in enumerate(self.items):
            cx = step * (i + 0.5)
            c.setFillColor(HexColor(color))
            c.setStrokeColor(HexColor(color))
            c.circle(cx, cy, self.radius, stroke=0, fill=1)
            c.setFillColor(white)
            c.setFont("AvenirNext-Bold", 11 if len(value) <= 2 else 9)
            c.drawCentredString(cx, cy - 4, value)
            c.setFillColor(HexColor("#2B6CB0"))
            c.setFont("AvenirNext-Roman", 7.5)
            words, lines = label.split(), [""]
            for word in words:  # wrap the label onto at most two lines under the circle
                trial = f"{lines[-1]} {word}".strip()
                if c.stringWidth(trial, "AvenirNext-Roman", 7.5) <= step - 4 or not lines[-1]:
                    lines[-1] = trial
                elif len(lines) < 2:
                    lines.append(word)
            for j, line in enumerate(lines):
                c.drawCentredString(cx, cy - self.radius - 10 - j * 9, line)


class QualityOfLifeProcessor(BasePDFProcessor):
    def get_section_name(self) -> str:
        return "quality-of-life"

    def get_section_title(self) -> str:
        return "Quality of Life"

    def process_section(self, section: Section) -> List[Flowable]:
        data = section.qualityOfLifeData or {}
        title = self.add_section_title()
        title._bookmark_key = f"section_{self.get_section_name()}"
        title._bookmark_type = "section"
        content: List[Flowable] = [title, Paragraph(data.get("analysis_summary") or
                                                    "Quality of life data is not available.", self.styles["DefinitionParagraph"])]
        place = data.get("place") or {}
        screenshot = self.pick_section_screenshot(section)
        img_stream = self.decode_and_save_image(screenshot) if screenshot else None
        if img_stream:
            # The AHJ outline(s) the livability data belongs to.
            page_width = letter[0] - 1.5 * inch
            number = self.state_manager.add_figure("quality_of_life_map", "Authority Having Jurisdiction Map",
                                                   self.get_section_name())
            caption = Paragraph(f"{number}: Authority Having Jurisdiction Map", self.styles["FigureCaption"])
            caption._bookmark_key = "figure_quality_of_life_map"
            caption._bookmark_type = "figure"
            content += [Spacer(1, 0.15 * inch),
                        Image(img_stream, width=page_width, height=TARGET_HEIGHT * page_width / TARGET_WIDTH), caption]
        livability = data.get("livability") or {}
        grades = data.get("grades") or []
        if livability.get("score") is not None or grades:
            items = []
            if livability.get("score") is not None:
                items.append((f"{livability['score']:g}" if isinstance(livability["score"], (int, float))
                              else str(livability["score"]), "Livability", SCORE_COLOR))
            items += [(g.get("grade") or "N/A", g.get("label") or "", grade_color(g.get("grade"))) for g in grades]
            city = ", ".join(p for p in (place.get("city"), place.get("state_code")) if p)
            name = f"Quality of Life Indicators{f' - {city}' if city else ''}"
            number = self.state_manager.add_figure("quality_of_life_badges", name, self.get_section_name())
            caption = Paragraph(f"{number}: {name}", self.styles["FigureCaption"])
            caption._bookmark_key = "figure_quality_of_life_badges"
            caption._bookmark_type = "figure"
            content += [Spacer(1, 0.15 * inch), LivabilityBadges(items, self.FRAME_WIDTH), caption]
        rows = [[r["metric"], r["value"]] for r in data.get("table_data") or []]
        if rows:
            name = f"Livability Summary - {place.get('city', '')}, {place.get('state_code', '')}".strip(" -,")
            content += self.report_table(["Metric", "Value"], rows, key="quality_of_life_summary", title=name)
        content.append(Paragraph(f"Data source: {data.get('source') or 'AreaVibes livability index'}",
                                 self.styles["FigureCaption"]))
        return content
