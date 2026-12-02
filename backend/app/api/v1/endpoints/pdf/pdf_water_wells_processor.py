"""
Water Wells PDF processor

Groundwater wells near the site (data center water availability): summary, map and the
nearest wells. Its own section, after Nearby Water Body.
"""

from typing import List
from reportlab.lib.pagesizes import letter
from reportlab.lib.units import inch
from reportlab.platypus import Flowable, Paragraph, Spacer, Image

try:
    from .pdf_base_processor import BasePDFProcessor
    from .pdf_models import Section
    from .pdf_constants import TARGET_WIDTH, TARGET_HEIGHT
except ImportError:
    from pdf_base_processor import BasePDFProcessor
    from pdf_models import Section
    from pdf_constants import TARGET_WIDTH, TARGET_HEIGHT


class WaterWellsProcessor(BasePDFProcessor):
    def get_section_name(self) -> str:
        # Must match the frontend sectionName
        return "water-wells"

    def get_section_title(self) -> str:
        return "Water Wells"

    def process_section(self, section: Section) -> List[Flowable]:
        wells = (getattr(section, "waterWellsData", None) or {}).get("water_wells_analysis")
        if not isinstance(wells, dict) or wells.get("error"):
            return []

        title = self.add_section_title()
        title._bookmark_key = f"section_{self.get_section_name()}"
        title._bookmark_type = "section"
        out: List[Flowable] = [
            title,
            Paragraph(str(wells.get("analysis_summary") or ""), self.styles["DefinitionParagraph"]),
            Spacer(1, 0.15 * inch),
        ]
        screenshot = getattr(section, "waterWellsScreenshot", None)
        if isinstance(screenshot, str) and screenshot.strip():
            page_width = letter[0] - 1.5 * inch
            out.append(Image(self.decode_and_save_image(screenshot), width=page_width,
                             height=TARGET_HEIGHT * page_width / TARGET_WIDTH))
            number = self.state_manager.add_figure("water_wells_map", "Groundwater Wells Map", self.get_section_name())
            caption = Paragraph(f"{number}: Groundwater Wells Map", self.styles["FigureCaption"])
            caption._bookmark_key = "figure_water_wells_map"
            caption._bookmark_type = "figure"
            out.append(caption)
        for dataset in wells.get("datasets") or []:
            columns = (dataset or {}).get("columns") or []
            rows = (dataset or {}).get("table_data") or []
            if not columns or not rows:
                continue
            body = []
            for row in rows:
                cells = []
                for column in columns:
                    value = row.get(column.get("key"))
                    if column.get("key") == "within_site":
                        value = "Yes" if value else "No"
                    elif column.get("key") == "distance_miles":
                        value = f"{float(value):.2f}" if value not in (None, "") else "-"
                    cells.append(value)
                body.append(cells)
            out.extend(self.report_table([c.get("label", "") for c in columns], body, key="water_wells",
                                         title=dataset.get("title") or "Water Wells"))
        return out
