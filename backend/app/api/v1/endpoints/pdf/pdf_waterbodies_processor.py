"""
Nearby Water Bodies PDF processor

Renders the Nearby Water Bodies section with a summary, map screenshot, and table.
Integrated with TOC/LOF via the numbering manager.
"""

from typing import List
from reportlab.lib.pagesizes import letter
from reportlab.lib.units import inch
from reportlab.platypus import Flowable, Paragraph, Spacer, Image, Table, TableStyle
from reportlab.lib import colors
from reportlab.lib.colors import HexColor

from app.utils.narrative_format import format_distance_miles

try:
    from .pdf_base_processor import BasePDFProcessor
    from .pdf_models import Section
    from .pdf_numbering_manager import DocumentStateManager
    from .pdf_constants import TARGET_WIDTH, TARGET_HEIGHT, COLORS
except ImportError:
    from pdf_base_processor import BasePDFProcessor
    from pdf_models import Section
    from pdf_numbering_manager import DocumentStateManager
    from pdf_constants import TARGET_WIDTH, TARGET_HEIGHT, COLORS


class WaterBodiesProcessor(BasePDFProcessor):
    def __init__(self, state_manager: DocumentStateManager, styles: dict):
        super().__init__(state_manager, styles)

    def get_section_name(self) -> str:
        # Must match the frontend sectionName
        return "nearby-water-body"

    def get_section_title(self) -> str:
        return "Nearby Water Body"

    def process_section(self, section: Section) -> List[Flowable]:
        content: List[Flowable] = []

        # Expect section.waterbodiesData with optional screenshot (waterbodiesScreenshot)
        wb = getattr(section, 'waterbodiesData', None)
        if not wb:
            # No data → skip creating this section
            return []

        # Add numbered section title and register in TOC
        section_title = self.add_section_title()
        section_title._bookmark_key = f"section_{self.get_section_name()}"
        section_title._bookmark_type = "section"
        content.append(section_title)

        # Summary paragraph - handle both 0 and >0 water bodies
        if isinstance(wb, dict):
            total = wb.get('total_waterbodies', 0) or 0
            radius = wb.get('search_radius_miles', 0) or 0
            message = wb.get('message', '')
        else:
            total = getattr(wb, 'total_waterbodies', 0) or 0
            radius = getattr(wb, 'search_radius_miles', 0) or 0
            message = getattr(wb, 'message', '')
        
        if total > 0:
            summary = (
                f"Within a {radius}-mile radius of the proposed datacenter site, there are {total} water body features identified. "
                f"This analysis is critical for datacenter due diligence, particularly from a cooling water perspective. "
                f"The proximity of these water bodies presents potential opportunities for cooling water supply, which is essential for datacenter operations. "
                f"However, utilizing these water resources for cooling purposes will require a comprehensive feasibility study to assess water quality, availability, extraction capacity, and environmental impacts. "
                f"Additionally, the use of these water bodies for cooling may require regulatory permitting processes, including water rights applications, environmental impact assessments, and compliance with local, state, and federal water regulations. "
                f"The proximity of these water bodies may also influence site design considerations, including setback requirements and flood risk mitigation."
            )
        else:
            summary = (
                f"Within a {radius}-mile radius of the proposed datacenter site, <b>no</b> water body features were identified. "
                f"This finding is important for datacenter due diligence, particularly from a cooling water perspective. "
                f"The absence of nearby surface water bodies means that alternative cooling water sources will need to be evaluated, such as groundwater wells, municipal water supply, or closed-loop cooling systems. "
                f"A comprehensive feasibility study should be conducted to assess available water resources, including groundwater availability, water rights, and the feasibility of alternative cooling technologies. "
                f"Additionally, site design considerations should account for the lack of nearby surface water, including stormwater management requirements and potential impacts on environmental permitting processes. "
                f"This analysis helps inform cooling system design decisions and ensures compliance with local, state, and federal water regulations."
            )
        
        content.append(Paragraph(summary, self.styles['DefinitionParagraph']))
        content.append(Spacer(1, 0.2 * inch))

        # Screenshot (if provided)
        screenshot = self.pick_section_screenshot(section, "waterbodiesScreenshot")
        if screenshot:
            img_stream = self.decode_and_save_image(screenshot)
            page_width = letter[0] - 1.5 * inch
            scale_factor = page_width / TARGET_WIDTH
            scaled_height = TARGET_HEIGHT * scale_factor

            img = Image(img_stream, width=page_width, height=scaled_height)
            content.append(img)

            # Figure caption + LOF registration
            figure_number = self.state_manager.add_figure(
                "waterbodies_map", "Nearby Water Bodies Map", self.get_section_name()
            )
            caption = f"{figure_number}: Nearby Water Bodies Map"
            figure_caption = Paragraph(caption, self.styles['FigureCaption'])
            figure_caption._bookmark_key = "figure_waterbodies_map"
            figure_caption._bookmark_type = "figure"
            content.append(figure_caption)

        rows = []
        if isinstance(wb, dict):
            nested = wb.get("waterbodies") if isinstance(wb.get("waterbodies"), dict) else {}
            features = nested.get("features") or wb.get("tableData") or wb.get("features") or []
        else:
            nested = getattr(wb, "waterbodies", None)
            if isinstance(nested, dict):
                features = nested.get("features") or []
            else:
                features = getattr(nested, "features", None) or getattr(wb, "tableData", None) or []
        if not isinstance(features, list):
            features = []

        for feature in features[:50]:
            props = feature.get("properties") if isinstance(feature, dict) else None
            src = props if isinstance(props, dict) else (feature if isinstance(feature, dict) else {})
            dist = src.get("distance_from_edge", src.get("distance_miles"))
            try:
                dist_text = format_distance_miles(dist)
            except (TypeError, ValueError):
                dist_text = str(dist) if dist not in (None, "") else "-"
            rows.append([
                str(src.get("id3dhp") or "-"),
                str(src.get("featuretypelabel") or src.get("feature_type") or "-"),
                dist_text,
            ])

        if rows:
            table_data = [["ID", "Feature Type", "Distance (mi)"]] + rows
            table = Table(table_data, colWidths=[2.4 * inch, 2.6 * inch, 1.4 * inch])
            table.setStyle(TableStyle([
                ("BACKGROUND", (0, 0), (-1, 0), HexColor(COLORS["SECTION_BLUE"])),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("ALIGN", (0, 0), (1, -1), "LEFT"),
                ("ALIGN", (2, 0), (2, -1), "RIGHT"),
                ("FONTNAME", (0, 0), (-1, 0), "AvenirNext-Bold"),
                ("FONTSIZE", (0, 0), (-1, 0), 9),
                ("BOTTOMPADDING", (0, 0), (-1, 0), 12),
                ("TOPPADDING", (0, 0), (-1, 0), 8),
                ("BACKGROUND", (0, 1), (-1, -1), HexColor(COLORS["WHITE"])),
                ("FONTNAME", (0, 1), (-1, -1), "AvenirNext-Roman"),
                ("FONTSIZE", (0, 1), (-1, -1), 8),
                ("GRID", (0, 0), (-1, -1), 0.5, HexColor(COLORS["BORDER_GRAY"])),
                ("LINEBELOW", (0, 0), (-1, 0), 1, HexColor(COLORS["BORDER_GRAY"])),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [HexColor(COLORS["WHITE"]), HexColor("#F5F5F5")]),
                ("TOPPADDING", (0, 1), (-1, -1), 6),
                ("BOTTOMPADDING", (0, 1), (-1, -1), 6),
            ]))
            table_number = self.state_manager.add_table(
                "waterbodies", "Nearby Water Bodies", self.get_section_name()
            )
            table_caption = Paragraph(
                f"{table_number}: Nearby Water Bodies",
                self.styles["TableCaption"],
            )
            table_caption._bookmark_key = "table_waterbodies"
            table_caption._bookmark_type = "table"
            content.append(Spacer(1, 0.15 * inch))
            content.append(Paragraph("Water Bodies List", self.styles["SubsectionTitle"]))
            content.append(Spacer(1, 0.1 * inch))
            content.append(table_caption)
            content.append(Spacer(1, 0.1 * inch))
            content.append(table)

        return content
