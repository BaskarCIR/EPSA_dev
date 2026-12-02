"""
Zoning Section Processor for PDF Reports

This processor handles the Zoning section:
14. Zoning

Replicates exact logic from reports.py with modular integration.
"""

import logging
import base64
from typing import List, Optional, Any
from io import BytesIO
from reportlab.lib.units import inch
from reportlab.lib.pagesizes import letter
from reportlab.platypus import Flowable, KeepTogether, Paragraph, Spacer, Table, TableStyle, Image, PageBreak
from reportlab.lib import colors
from reportlab.lib.colors import HexColor
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.enums import TA_LEFT, TA_CENTER, TA_RIGHT, TA_JUSTIFY

# Handle both relative and absolute imports
try:
    from .pdf_base_processor import BasePDFProcessor
    from .pdf_models import Section
    from .pdf_numbering_manager import DocumentStateManager
    from .pdf_constants import TARGET_WIDTH, TARGET_HEIGHT
    from app.utils.narrative_format import is_placeholder_value
except ImportError:
    from pdf_base_processor import BasePDFProcessor
    from pdf_models import Section
    from pdf_numbering_manager import DocumentStateManager
    from pdf_constants import TARGET_WIDTH, TARGET_HEIGHT
    from app.utils.narrative_format import is_placeholder_value

logger = logging.getLogger(__name__)


def _is_zoning_placeholder(value: Any) -> bool:
    """True for empty/NA/Unknown values. Does not rewrite displayed cell text."""
    if is_placeholder_value(value):
        return True
    return str(value).strip().lower().startswith("unknown")


def _zone_field(zone: Any, name: str) -> Any:
    if isinstance(zone, dict):
        return zone.get(name)
    return getattr(zone, name, None)


def _is_real_zone_resource(zone: Any) -> bool:
    """Zone Resources rows need a real guide or link, not NA/Unknown placeholders."""
    has_resource = (
        not _is_zoning_placeholder(_zone_field(zone, "zone_guide"))
        or not _is_zoning_placeholder(_zone_field(zone, "zone_link"))
    )
    has_identity = (
        not _is_zoning_placeholder(_zone_field(zone, "zone_code"))
        or not _is_zoning_placeholder(_zone_field(zone, "zone_name"))
    )
    return has_resource and has_identity


class ZoningProcessor(BasePDFProcessor):
    """Processes Zoning section"""
    
    def __init__(self, state_manager: DocumentStateManager, styles: dict):
        super().__init__(state_manager, styles)
        
        # Create styles for zoning table (EXACT from reports.py)
        self.header_style = ParagraphStyle(
            'HeaderStyle',
            parent=self.styles['Normal'],
            fontSize=10.5,
            leading=12,
            fontName='AvenirNext-Bold',
            alignment=TA_CENTER,
            textColor=colors.white
        )
        
        self.data_style = ParagraphStyle(
            'DataStyle',
            parent=self.styles['Normal'],
            fontName='AvenirNext-Roman',
            fontSize=9,
            leading=11,
            alignment=TA_JUSTIFY
        )

    def get_section_name(self) -> str:
        return "AHJ & Zoning"

    def get_section_title(self) -> str:
        return "AHJ & Zoning Analysis"

    def decode_and_save_image(self, base64_image: str) -> BytesIO:
        """Decode base64 image and return as BytesIO stream (EXACT from reports.py)"""
        try:
            # Remove data URL prefix if present
            if base64_image.startswith('data:image'):
                base64_image = base64_image.split(',')[1]
            
            # Decode the base64 image
            image_data = base64.b64decode(base64_image)
            return BytesIO(image_data)
        except Exception as e:
            logger.error(f"Error decoding image: {e}")
            return None

    def process_section(self, section: Section) -> List[Flowable]:
        """Process Zoning section with enhanced AHJ and energy project filtering"""
        logger.info("=== ZONING PROCESSOR - ENHANCED WITH AHJ AND ENERGY FILTERING ===")
        
        zoning_content = []
        
        # Add numbered section title (using state manager)
        section_title = self.add_section_title()
        section_title._bookmark_key = f"section_{self.get_section_name()}"
        section_title._bookmark_type = "section"
        zoning_content.append(section_title)
        
        # Add AHJ information as first line
        if section.ahjInfo:
            ahj = section.ahjInfo
            if ahj.source == "nearest_ahj":
                distance = f", approximately {ahj.distance_miles:g} miles from the site" if ahj.distance_miles is not None else ""
                ahj_text = (f"The site does not fall under any Authority Having Jurisdiction (AHJ); the nearest AHJ is "
                            f"{ahj.name}{distance}.")
            else:
                ahj_text = f"Authority Having Jurisdiction: {ahj.name}"
            ahj_paragraph = Paragraph(ahj_text, self.styles['DefinitionParagraph'])
            zoning_content.append(ahj_paragraph)
            zoning_content.append(Spacer(1, 0.2*inch))
        
        # Omit rows with no real zone identity. Keep NA / Unknown as-is on
        # remaining cells — do not rewrite those labels.
        real_zoning_rows = [
            row for row in (section.zoningTableData or [])
            if (
                not _is_zoning_placeholder(getattr(row, "zone_code", None))
                or not _is_zoning_placeholder(getattr(row, "zone_name", None))
            )
        ]

        # Add static zoning analysis summary (EXACT from reports.py)
        static_zoning_summary = ("Zoning regulations are critical for determining permissible land uses and development parameters. "
                                "EPSA conducted a comprehensive zoning analysis leveraging county-level zoning databases and identified "
                                "zoning classifications within the project area. This analysis provides essential information for "
                                "understanding development constraints and regulatory compliance requirements. It is recommended to "
                                "contact the local planning department or county assessor's office directly to obtain official zoning "
                                "maps, permitted use tables, and setback requirements. Additionally, consulting with local zoning "
                                "officials will ensure compliance with current regulations and identify any recent zoning amendments "
                                "that may impact the proposed project development.")
        if real_zoning_rows:
            static_zoning_summary += " Refer to the table below for detailed zoning information."
        zoning_content.append(Paragraph(static_zoning_summary, self.styles['DefinitionParagraph']))
        zoning_content.append(Spacer(1, 0.8*inch))
        
        # Add map screenshot(s) - handle both single string and array for multiple AOIs
        if section.screenshot:
            # Handle both single screenshot (string) and multiple screenshots (list)
            screenshots = section.screenshot if isinstance(section.screenshot, list) else [section.screenshot]
            
            for idx, screenshot_data in enumerate(screenshots):
                if not screenshot_data:
                    continue
                    
                img_stream = self.decode_and_save_image(screenshot_data)
                if img_stream:
                    page_width = letter[0] - 1.5*inch  # Account for margins
                    scale_factor = page_width / TARGET_WIDTH
                    scaled_height = TARGET_HEIGHT * scale_factor
                    
                    img = Image(img_stream, width=page_width, height=scaled_height)
                    zoning_content.append(img)
                    
                    # Add figure caption and register in LOF
                    figure_label = f"Zoning Analysis Map{' - Area ' + str(idx + 1) if len(screenshots) > 1 else ''}"
                    figure_number = self.state_manager.add_figure(f"zoning_map_{idx}", figure_label, self.get_section_name())
                    caption = f"{figure_number}: {figure_label}"
                    figure_caption = Paragraph(caption, self.styles['FigureCaption'])
                    figure_caption._bookmark_key = f"figure_zoning_map_{idx}"
                    figure_caption._bookmark_type = "figure"
                    zoning_content.append(figure_caption)
                    zoning_content.append(Spacer(1, 0.3*inch))
        
        if real_zoning_rows:
            # Create headers (basic zoning information only)
            headers = [Paragraph(h, self.header_style) for h in [
                "Zone Code", "Zone Name", "Zone Type", "Zone Sub Type"
            ]]
            col_widths = [1.2*inch, 2.0*inch, 1.2*inch, 1.2*inch]
            
            table_data = [headers]
            
            # Add rows with wrapped text (basic zoning information only)
            for row in real_zoning_rows:
                table_row = [
                    Paragraph(row.zone_code or "-", self.data_style),
                    Paragraph(row.zone_name or "-", self.data_style),
                    Paragraph(row.zone_type or "-", self.data_style),
                    Paragraph(row.zone_sub_type or "-", self.data_style)
                ]
                table_data.append(table_row)
            
            # Create table with specific column widths (EXACT from reports.py)
            table = Table(table_data, colWidths=col_widths, repeatRows=1)
            
            # Style table (EXACT from reports.py)
            table.setStyle(TableStyle([
                ('BACKGROUND', (0, 0), (-1, 0), HexColor('#0F9ED5')),
                ('TEXTCOLOR', (0, 0), (-1, 0), colors.white),
                ('ALIGN', (0, 0), (-1, 0), 'CENTER'),
                ('FONTNAME', (0, 0), (-1, 0), 'AvenirNext-Bold'),
                ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
                ('TOPPADDING', (0, 0), (-1, -1), 6),
                ('BOTTOMPADDING', (0, 0), (-1, -1), 6),
                ('GRID', (0, 0), (-1, -1), 0.5, HexColor('#BFBFBF')),
                ('LINEBELOW', (0, 0), (-1, 0), 1, HexColor('#BFBFBF')),
            ]))
            
            # Add table caption and register in LOT (ABOVE table)
            table_number = self.state_manager.add_table("zoning_analysis", "Zoning Analysis", self.get_section_name())
            caption = f"{table_number}: Zoning Analysis"
            table_caption = Paragraph(caption, self.styles['TableCaption'])
            table_caption._bookmark_key = "table_zoning_analysis"
            table_caption._bookmark_type = "table"
            zoning_content.append(table_caption)
            zoning_content.append(Spacer(1, 0*inch))
            zoning_content.append(table)
        
        # Hurricane-style: only emit Zone Resources when a row has real
        # guide/link data. Unknown / NA placeholder rows do not count.
        zones_with_resources = [
            zone for zone in (section.zoneResourcesData or [])
            if _is_real_zone_resource(zone)
        ]

        if zones_with_resources:
            zoning_content.append(Spacer(1, 0.3*inch))
            
            has_zone_guide = any(
                not _is_zoning_placeholder(_zone_field(zone, "zone_guide"))
                for zone in zones_with_resources
            )

            # Create headers based on available data
            if has_zone_guide:
                headers = [Paragraph(h, self.header_style) for h in [
                    "Zone Code", "Zone Name", "Zone Guide", "Zoning Link"
                ]]
                col_widths = [1.2*inch, 2.0*inch, 2.5*inch, 1.3*inch]
            else:
                headers = [Paragraph(h, self.header_style) for h in [
                    "Zone Code", "Zone Name", "Zoning Link"
                ]]
                col_widths = [1.2*inch, 2.0*inch, 2.8*inch]
            
            table_data = [headers]
            
            # Add rows for all zones with resource data
            for zone in zones_with_resources:
                zone_guide = _zone_field(zone, "zone_guide") or "-"
                
                zone_link = _zone_field(zone, "zone_link") or "-"
                if zone_link != "-" and str(zone_link).startswith("http"):
                    zone_link = f'<link href="{zone_link}" color="blue">{zone_link}</link>'
                
                zone_code = _zone_field(zone, "zone_code") or "-"
                zone_name = _zone_field(zone, "zone_name") or "-"
                if has_zone_guide:
                    table_row = [
                        Paragraph(zone_code, self.data_style),
                        Paragraph(zone_name, self.data_style),
                        Paragraph(zone_guide, self.data_style),
                        Paragraph(zone_link, self.data_style)
                    ]
                else:
                    table_row = [
                        Paragraph(zone_code, self.data_style),
                        Paragraph(zone_name, self.data_style),
                        Paragraph(zone_link, self.data_style)
                    ]
                table_data.append(table_row)
            
            resources_table = Table(table_data, colWidths=col_widths, repeatRows=1)
            
            resources_table.setStyle(TableStyle([
                ('BACKGROUND', (0, 0), (-1, 0), HexColor('#0F9ED5')),
                ('TEXTCOLOR', (0, 0), (-1, 0), colors.white),
                ('ALIGN', (0, 0), (-1, 0), 'CENTER'),
                ('FONTNAME', (0, 0), (-1, 0), 'AvenirNext-Bold'),
                ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
                ('TOPPADDING', (0, 0), (-1, -1), 6),
                ('BOTTOMPADDING', (0, 0), (-1, -1), 6),
                ('GRID', (0, 0), (-1, -1), 0.5, HexColor('#BFBFBF')),
                ('LINEBELOW', (0, 0), (-1, 0), 1, HexColor('#BFBFBF')),
            ]))
            
            table_number = self.state_manager.add_table("zone_resources", "Zone Resources", self.get_section_name())
            caption = f"{table_number}: Zone Resources"
            table_caption = Paragraph(caption, self.styles['TableCaption'])
            table_caption._bookmark_key = "table_zone_resources"
            table_caption._bookmark_type = "table"
            zoning_content.append(table_caption)
            zoning_content.append(Spacer(1, 0*inch))
            zoning_content.append(resources_table)
        
        # Add Energy Project Permitted Land Uses section
        if section.energyProjectUses and section.energyProjectUses.has_energy_uses:
            zoning_content.append(Spacer(1, 0.3*inch))
            
            # Add subsection title
            energy_title = Paragraph("Energy Project Permitted Land Uses", self.styles['SubsectionTitle'])
            zoning_content.append(energy_title)
            zoning_content.append(Spacer(1, 0.2*inch))
            
            # Add as-of-right uses
            if section.energyProjectUses.as_of_right:
                as_of_right_title = Paragraph("✅ As of Right:", self.styles['SubsectionTitle'])
                zoning_content.append(as_of_right_title)
                for use in section.energyProjectUses.as_of_right:
                    use_paragraph = Paragraph(f"• {use}", self.styles['DefinitionParagraph'])
                    zoning_content.append(use_paragraph)
                zoning_content.append(Spacer(1, 0.1*inch))
            
            # Add conditional uses
            if section.energyProjectUses.conditional_uses:
                conditional_title = Paragraph("⚠️ Conditional:", self.styles['SubsectionTitle'])
                zoning_content.append(conditional_title)
                for use in section.energyProjectUses.conditional_uses:
                    use_paragraph = Paragraph(f"• {use}", self.styles['DefinitionParagraph'])
                    zoning_content.append(use_paragraph)
                zoning_content.append(Spacer(1, 0.1*inch))
            
            # Add prohibited uses
            if section.energyProjectUses.prohibited:
                prohibited_title = Paragraph("❌ Prohibited:", self.styles['SubsectionTitle'])
                zoning_content.append(prohibited_title)
                for use in section.energyProjectUses.prohibited:
                    use_paragraph = Paragraph(f"• {use}", self.styles['DefinitionParagraph'])
                    zoning_content.append(use_paragraph)
                zoning_content.append(Spacer(1, 0.1*inch))
        
        # Add fallback message if no energy uses found
        elif section.energyProjectUses and section.energyProjectUses.fallback_message:
            zoning_content.append(Spacer(1, 0.3*inch))
            fallback_paragraph = Paragraph(section.energyProjectUses.fallback_message, self.styles['DefinitionParagraph'])
            zoning_content.append(fallback_paragraph)
        
        logger.info(f"=== ZONING COMPLETED - {len(zoning_content)} content items ===")
        return zoning_content 