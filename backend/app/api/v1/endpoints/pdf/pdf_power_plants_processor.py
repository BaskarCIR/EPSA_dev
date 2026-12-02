"""
Nearby Power Plants PDF processor

Renders the Nearby Power Plants section with a summary, map screenshot, and
table of facilities. Integrated with TOC/LOF/LOT via the numbering manager.
"""

from typing import Any, List
from reportlab.lib.pagesizes import letter
from reportlab.lib.units import inch
from reportlab.platypus import Flowable, KeepTogether, Paragraph, Spacer, Table, TableStyle, Image
from reportlab.lib import colors
from reportlab.lib.colors import HexColor
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.enums import TA_LEFT, TA_CENTER, TA_RIGHT

try:
    from .pdf_base_processor import BasePDFProcessor
    from .pdf_models import Section
    from .pdf_numbering_manager import DocumentStateManager
    from .pdf_constants import TARGET_WIDTH, TARGET_HEIGHT
    from app.utils.narrative_format import format_distance_miles, is_placeholder_value
except ImportError:
    from pdf_base_processor import BasePDFProcessor
    from pdf_models import Section
    from pdf_numbering_manager import DocumentStateManager
    from pdf_constants import TARGET_WIDTH, TARGET_HEIGHT
    from app.utils.narrative_format import format_distance_miles, is_placeholder_value


def _power_plant_table_rows(pp: Any) -> List[Any]:
    """Return a list of plant row dicts. Empty tableData stays empty (no geojson fallback)."""
    if pp is None:
        return []
    if isinstance(pp, dict):
        table = pp.get("tableData")
        plants = pp.get("powerplants")
    else:
        table = getattr(pp, "tableData", None)
        plants = getattr(pp, "powerplants", None)

    if isinstance(table, list):
        return [r for r in table if isinstance(r, dict)]
    if isinstance(plants, dict):
        feats = plants.get("features") or []
        return [
            f.get("properties")
            for f in feats
            if isinstance(f, dict) and isinstance(f.get("properties"), dict)
        ]
    if isinstance(plants, list):
        return [r for r in plants if isinstance(r, dict)]
    return []


def _has_power_plant_identity(row: Any) -> bool:
    if not isinstance(row, dict):
        return False
    name = row.get("name")
    return bool(name) and not is_placeholder_value(name)


class PowerPlantsProcessor(BasePDFProcessor):
    def __init__(self, state_manager: DocumentStateManager, styles: dict):
        super().__init__(state_manager, styles)

        # Styles consistent with other processors
        self.header_style = ParagraphStyle(
            'PPHeaderStyle',
            parent=self.styles['Normal'],
            fontSize=10.5,
            leading=12,
            fontName='AvenirNext-Bold',
            alignment=TA_CENTER,
            textColor=colors.white,
        )

        self.data_style = ParagraphStyle(
            'PPDataStyle',
            parent=self.styles['Normal'],
            fontName='AvenirNext-Roman',
            fontSize=9,
            leading=11,
            alignment=TA_LEFT,
        )

        self.value_style = ParagraphStyle(
            'PPValueStyle',
            parent=self.styles['Normal'],
            fontName='AvenirNext-Roman',
            fontSize=9,
            leading=11,
            alignment=TA_RIGHT,
        )

    def get_section_name(self) -> str:
        # Must match the frontend sectionName
        return "power-plants"

    def get_section_title(self) -> str:
        return "Nearby Power Plants"

    def _format_number(self, value) -> str:
        try:
            if value is None:
                return "-"
            return f"{float(value):,.0f}"
        except Exception:
            return str(value) if value else "-"

    def process_section(self, section: Section) -> List[Flowable]:
        content: List[Flowable] = []

        # Expect section.powerPlantsData with optional screenshot (powerPlantsScreenshot)
        pp = getattr(section, 'powerPlantsData', None)
        if not pp:
            # No data → skip creating this section
            return []

        # Add numbered section title and register in TOC
        section_title = self.add_section_title()
        section_title._bookmark_key = f"section_{self.get_section_name()}"
        section_title._bookmark_type = "section"
        content.append(section_title)

        # Summary paragraph similar to frontend
        # Handle both dicts and objects gracefully
        if isinstance(pp, dict):
            total = pp.get('total_powerplants', 0) or 0
            radius = pp.get('search_radius_miles', 0) or 0
        else:
            total = getattr(pp, 'total_powerplants', 0) or 0
            radius = getattr(pp, 'search_radius_miles', 0) or 0
        
        if total > 0:
            summary = (
                f"Within a {radius}-mile radius of the proposed solar site, there are {total} power generation "
                f"facilities, which may include solar, wind, hydro, and other types of plants. The table below "
                f"provides details of these facilities and their proximity to the site."
            )
        else:
            summary = (
                f"Within a {radius}-mile radius of the proposed solar site, there are <b>no</b> power generation "
                f"facilities."
            )
        content.append(Paragraph(summary, self.styles['DefinitionParagraph']))
        
        # Compute total combined installed capacity (MW) from rows if available
        total_capacity_mw = 0.0
        # We'll compute after we resolve table_rows below, but initialize a placeholder here
        computed_capacity_placeholder_index = len(content)
        content.append(Spacer(1, 0.2 * inch))

        # Screenshot (if provided)
        screenshot = getattr(section, 'powerPlantsScreenshot', None)
        if screenshot:
            img_stream = self.decode_and_save_image(screenshot)
            page_width = letter[0] - 1.5 * inch
            scale_factor = page_width / TARGET_WIDTH
            scaled_height = TARGET_HEIGHT * scale_factor

            img = Image(img_stream, width=page_width, height=scaled_height)
            content.append(img)

            # Figure caption + LOF registration
            figure_number = self.state_manager.add_figure(
                "power_plants_map", "Nearby Power Plants Map", self.get_section_name()
            )
            caption = f"{figure_number}: Nearby Power Plants Map"
            figure_caption = Paragraph(caption, self.styles['FigureCaption'])
            figure_caption._bookmark_key = "figure_power_plants_map"
            figure_caption._bookmark_type = "figure"
            content.append(figure_caption)
            content.append(Spacer(1, 0.15 * inch))

        # Table only when there are real plant rows (Hurricane-style: no header-only table)
        table_rows = [r for r in _power_plant_table_rows(pp) if _has_power_plant_identity(r)]

        headers = [
            Paragraph("Name", self.header_style),
            Paragraph("Fuel", self.header_style),
            Paragraph("Owner", self.header_style),
            Paragraph("Capacity (MW)", self.header_style),
            Paragraph("Started Year", self.header_style),
            Paragraph("Retired Year", self.header_style),
            Paragraph("Distance (mi)", self.header_style),
        ]
        rows = [headers]

        for r in table_rows:
            if isinstance(r, dict):
                name = r.get('name', '-')
                fuel = r.get('fuel', '-')
                owner = r.get('owner', '-')
                cap = r.get('capacity_mw', None)
                started = r.get('started_year', '-')
                retired = r.get('retired_year', '-')
                dist = r.get('distance_miles', None)
            else:
                name = getattr(r, 'name', '-')
                fuel = getattr(r, 'fuel', '-')
                owner = getattr(r, 'owner', '-')
                cap = getattr(r, 'capacity_mw', None)
                started = getattr(r, 'started_year', '-')
                retired = getattr(r, 'retired_year', '-')
                dist = getattr(r, 'distance_miles', None)

            # Sum capacity if numeric
            try:
                if cap not in (None, ''):
                    total_capacity_mw += float(cap)
            except Exception:
                pass

            rows.append([
                Paragraph(str(name or '-'), self.data_style),
                Paragraph(str(fuel or '-'), self.data_style),
                Paragraph(str(owner or '-'), self.data_style),
                Paragraph(self._format_number(cap) if cap not in (None, '') else '-', self.value_style),
                Paragraph(str(started or '-'), self.data_style),
                Paragraph(str(retired or '-'), self.data_style),
                Paragraph(format_distance_miles(dist), self.value_style),
            ])

        # Insert combined capacity paragraph before the spacer we added earlier
        if table_rows:
            if total_capacity_mw > 0:
                combined_para = Paragraph(
                    f"Total combined installed capacity: <b>{self._format_number(total_capacity_mw)}</b> MW.",
                    self.styles['DefinitionParagraph']
                )
            else:
                combined_para = Paragraph(
                    "Total combined installed capacity: <b>No</b> capacity data was reported for the identified facilities.",
                    self.styles['DefinitionParagraph']
                )
            content.insert(computed_capacity_placeholder_index, combined_para)

        # No data rows → skip creating this table entirely (no empty table, no filler text)
        if table_rows:
            table = Table(
                rows,
                colWidths=[1.0 * inch, 0.7 * inch, 1.6 * inch, 1.0 * inch, 1.0 * inch, 1.0 * inch, 1.0 * inch],
                repeatRows=1,
            )
            table.setStyle(
                TableStyle(
                    [
                        ('BACKGROUND', (0, 0), (-1, 0), HexColor('#0F9ED5')),
                        ('TEXTCOLOR', (0, 0), (-1, 0), colors.white),
                        ('FONTNAME', (0, 0), (-1, 0), 'AvenirNext-Bold'),
                        ('ALIGN', (0, 0), (-1, 0), 'CENTER'),
                        ('ALIGN', (3, 1), (3, -1), 'RIGHT'),
                        ('ALIGN', (6, 1), (6, -1), 'RIGHT'),
                        ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
                        ('TOPPADDING', (0, 0), (-1, -1), 4),
                        ('BOTTOMPADDING', (0, 0), (-1, -1), 4),
                        ('GRID', (0, 0), (-1, -1), 0.5, HexColor('#BFBFBF')),
                        ('LINEBELOW', (0, 0), (-1, 0), 1, HexColor('#BFBFBF')),
                        ('WORDWRAP', (0, 0), (-1, -1), 'CJK'),
                    ]
                )
            )

            # LOT entry above table
            table_number = self.state_manager.add_table(
                "nearby_power_plants", "Nearby Power Plants", self.get_section_name()
            )
            caption = f"{table_number}: Nearby Power Plants"
            table_caption = Paragraph(caption, self.styles['TableCaption'])
            table_caption._bookmark_key = "table_nearby_power_plants"
            table_caption._bookmark_type = "table"
            content.append(table_caption)
            content.append(Spacer(1, 0.1 * inch))
            content.append(table)
            content.append(Spacer(1, 0.2 * inch))

        return [KeepTogether(content)]


