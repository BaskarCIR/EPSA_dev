"""
Nearby Gas Pipelines PDF processor

Renders the Nearby Gas Pipelines section with a summary, map screenshot, and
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


def _gas_pipeline_table_rows(gp: Any) -> List[Any]:
    """Return a list of pipeline row dicts. Empty tableData stays empty (no geojson fallback)."""
    if gp is None:
        return []
    if isinstance(gp, dict):
        table = gp.get("tableData")
        pipes = gp.get("pipelines")
    else:
        table = getattr(gp, "tableData", None)
        pipes = getattr(gp, "pipelines", None)

    if isinstance(table, list):
        return [r for r in table if isinstance(r, dict)]
    if isinstance(pipes, dict):
        feats = pipes.get("features") or []
        return [
            f.get("properties")
            for f in feats
            if isinstance(f, dict) and isinstance(f.get("properties"), dict)
        ]
    if isinstance(pipes, list):
        return [r for r in pipes if isinstance(r, dict)]
    return []


def _has_pipeline_identity(row: Any) -> bool:
    if not isinstance(row, dict):
        return False
    operator = row.get("operator")
    return bool(operator) and not is_placeholder_value(operator)


class GasPipelinesProcessor(BasePDFProcessor):
    def __init__(self, state_manager: DocumentStateManager, styles: dict):
        super().__init__(state_manager, styles)

        # Styles consistent with other processors
        self.header_style = ParagraphStyle(
            'GPHeaderStyle',
            parent=self.styles['Normal'],
            fontSize=10.5,
            leading=12,
            fontName='AvenirNext-Bold',
            alignment=TA_CENTER,
            textColor=colors.white,
        )

        self.data_style = ParagraphStyle(
            'GPDataStyle',
            parent=self.styles['Normal'],
            fontName='AvenirNext-Roman',
            fontSize=9,
            leading=11,
            alignment=TA_LEFT,
        )

        self.value_style = ParagraphStyle(
            'GPValueStyle',
            parent=self.styles['Normal'],
            fontName='AvenirNext-Roman',
            fontSize=9,
            leading=11,
            alignment=TA_RIGHT,
        )

    def get_section_name(self) -> str:
        # Must match the frontend sectionName
        return "gas-pipelines"

    def get_section_title(self) -> str:
        return "Nearby Gas Pipelines"

    def _format_number(self, value) -> str:
        try:
            if value is None:
                return "-"
            return f"{float(value):,.2f}"
        except Exception:
            return str(value) if value else "-"

    def process_section(self, section: Section) -> List[Flowable]:
        content: List[Flowable] = []

        # Expect section.gasPipelinesData with optional screenshot (gasPipelinesScreenshot)
        gp = getattr(section, 'gasPipelinesData', None)
        if not gp:
            # No data → skip creating this section
            return []

        # Add numbered section title and register in TOC
        section_title = self.add_section_title()
        section_title._bookmark_key = f"section_{self.get_section_name()}"
        section_title._bookmark_type = "section"
        content.append(section_title)

        # Summary paragraph similar to frontend
        # Handle both dicts and objects gracefully
        if isinstance(gp, dict):
            total = gp.get('total_pipelines', 0) or 0
            radius = gp.get('search_radius_miles', 0) or 0
        else:
            total = getattr(gp, 'total_pipelines', 0) or 0
            radius = getattr(gp, 'search_radius_miles', 0) or 0

        if total > 0:
            summary = (
                f"Within a {radius}-mile radius of the proposed site, there are {total} gas pipeline "
                f"facilities. The table below provides details of these facilities and their proximity to the site."
            )
        else:
            summary = (
                f"Within a {radius}-mile radius of the proposed site, there are <b>no</b> gas pipeline "
                f"facilities."
            )
        content.append(Paragraph(summary, self.styles['DefinitionParagraph']))
        content.append(Spacer(1, 0.2 * inch))

        # Screenshot (if provided)
        screenshot = getattr(section, 'gasPipelinesScreenshot', None)
        if screenshot:
            img_stream = self.decode_and_save_image(screenshot)
            page_width = letter[0] - 1.5 * inch
            scale_factor = page_width / TARGET_WIDTH
            scaled_height = TARGET_HEIGHT * scale_factor

            img = Image(img_stream, width=page_width, height=scaled_height)
            content.append(img)

            # Figure caption + LOF registration
            figure_number = self.state_manager.add_figure(
                "gas_pipelines_map", "Nearby Gas Pipelines Map", self.get_section_name()
            )
            caption = f"{figure_number}: Nearby Gas Pipelines Map"
            figure_caption = Paragraph(caption, self.styles['FigureCaption'])
            figure_caption._bookmark_key = "figure_gas_pipelines_map"
            figure_caption._bookmark_type = "figure"
            content.append(figure_caption)
            content.append(Spacer(1, 0.15 * inch))

        # Table only when there are real pipeline rows (Hurricane-style: no header-only table)
        table_rows = [r for r in _gas_pipeline_table_rows(gp) if _has_pipeline_identity(r)]

        headers = [
            Paragraph("Operator", self.header_style),
            Paragraph("Status", self.header_style),
            Paragraph("Type", self.header_style),
            Paragraph("Distance (mi)", self.header_style),
        ]
        rows = [headers]

        for r in table_rows:
            if isinstance(r, dict):
                operator = r.get('operator', '-')
                status = r.get('status', '-')
                typepipe = r.get('typepipe', '-')
                dist = r.get('distance_miles', None)
            else:
                operator = getattr(r, 'operator', '-')
                status = getattr(r, 'status', '-')
                typepipe = getattr(r, 'typepipe', '-')
                dist = getattr(r, 'distance_miles', None)

            rows.append([
                Paragraph(str(operator or '-'), self.data_style),
                Paragraph(str(status or '-'), self.data_style),
                Paragraph(str(typepipe or '-'), self.data_style),
                Paragraph(format_distance_miles(dist), self.value_style),
            ])

        # No data rows → skip creating this table entirely (no empty table, no filler text)
        if table_rows:
            table = Table(
                rows,
                colWidths=[2.5 * inch, 1.5 * inch, 1.5 * inch, 1.0 * inch],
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
                "nearby_gas_pipelines", "Nearby Gas Pipelines", self.get_section_name()
            )
            caption = f"{table_number}: Nearby Gas Pipelines"
            table_caption = Paragraph(caption, self.styles['TableCaption'])
            table_caption._bookmark_key = "table_nearby_gas_pipelines"
            table_caption._bookmark_type = "table"
            content.append(table_caption)
            content.append(Spacer(1, 0.1 * inch))
            content.append(table)
            content.append(Spacer(1, 0.2 * inch))

        return [KeepTogether(content)]


