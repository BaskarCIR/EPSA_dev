"""
Land & Ownership Details PDF Processor

Processes land ownership sections with EXACT same logic as reports.py.
Includes comprehensive parcel information with detailed ownership, market value, and location data.
"""

import io
import logging
from typing import List, Optional
from reportlab.platypus import Flowable, Paragraph, Spacer, Image, Table, TableStyle, KeepTogether, PageBreakIfNotEmpty
from reportlab.lib.units import inch
from reportlab.lib.enums import TA_CENTER, TA_JUSTIFY, TA_LEFT
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib import colors
from reportlab.lib.colors import HexColor

# Handle both relative and absolute imports
try:
    from .pdf_base_processor import BasePDFProcessor
    from .pdf_numbering_manager import DocumentStateManager
    from .pdf_models import Section, ParcelData, LandOwnershipTableRow
    from .pdf_constants import TARGET_WIDTH, TARGET_HEIGHT
    from .pdf_utils import decode_and_save_image
except ImportError:
    # Fallback for direct execution
    from pdf_base_processor import BasePDFProcessor
    from pdf_numbering_manager import DocumentStateManager
    from pdf_models import Section, ParcelData, LandOwnershipTableRow
    from pdf_constants import TARGET_WIDTH, TARGET_HEIGHT
    from pdf_utils import decode_and_save_image

logger = logging.getLogger(__name__)


def _usd_or_na(value) -> str:
    """"$1,234,567" for a real amount; "NA" when the county record has none ("-", empty, None or 0)."""
    try:
        amount = float(str(value).replace("$", "").replace(",", "").strip())
    except (TypeError, ValueError):
        return "NA"
    return f"${amount:,.0f}" if amount > 0 else "NA"


class LandOwnershipProcessor(BasePDFProcessor):
    """
    Processor for Land & Ownership Details sections.
    
    Uses EXACT same logic as reports.py with zero changes.
    """
    
    def get_section_name(self) -> str:
        return "ownership-title"
    
    def get_section_title(self) -> str:
        return "Land & Ownership Details"
    
    def process_section(self, section: Section) -> List[Flowable]:
        """
        Process Land & Ownership Details section using EXACT same logic as reports.py.
        
        Returns:
            List containing a single KeepTogether flowable (like legacy)
        """
        logger.info("=== LAND & OWNERSHIP PROCESSOR - EXACT LEGACY LOGIC ===")
        
        # Check if parcel data exists (EXACT same as reports.py)
        if not section.parcelData:
            logger.warning("No parcel data provided")
            return []
        
        # Create Land & Ownership Details content (EXACT same as reports.py)
        ownership_content = []
        parcel_data = section.parcelData
        
        # Add numbered section title with bookmark attachment (EXACT same as other processors)
        section_number = self.start_section()
        
        # Create section title paragraph and attach bookmark information (EXACT same as other processors)
        section_title = Paragraph(f"{section_number}. Land & Ownership Details", self.styles['SectionTitle'])
        section_title._bookmark_key = "section_land_ownership_details"
        section_title._bookmark_type = "section"
        ownership_content.append(section_title)
        
        # Combine description and analysis summary into one paragraph (EXACT same as reports.py)
        description = ("This section provides comprehensive land and ownership information for parcels within the project area. "
                      "The analysis includes property details, ownership records, land values, and environmental characteristics "
                      "essential for project development planning. Each parcel is analyzed individually with detailed property "
                      "information sourced from public records and geographic information systems.")
        
        # Add analysis summary to the description if available (EXACT same as reports.py)
        if parcel_data.analysis_summary:
            combined_description = f"{description} {parcel_data.analysis_summary}"
        else:
            combined_description = description
        
        ownership_content.append(Paragraph(combined_description, self.styles['DefinitionParagraph']))
        ownership_content.append(Spacer(1, 0.2*inch))
        
        # Process each parcel (EXACT same logic as reports.py)
        if parcel_data.parcels:
            for i, parcel in enumerate(parcel_data.parcels):
                # Add parcel section header (EXACT same as reports.py)
                parcel_title = f"Parcel {i + 1}"
                if parcel.apn_pin and parcel.apn_pin != "-":
                    parcel_title += f" - APN/PIN: {parcel.apn_pin}"
                
                ownership_content.append(Paragraph(parcel_title, self.styles['RecommendationsTitle']))
                ownership_content.append(Spacer(1, 0.1*inch))
                
                # Add map screenshot if available. Prefer the per-parcel highlighted
                # screenshot for this parcel; fall back to the whole-AOI overview image.
                parcel_screenshot = None
                if section.parcelScreenshots and i < len(section.parcelScreenshots):
                    parcel_screenshot = section.parcelScreenshots[i]
                if not parcel_screenshot:
                    parcel_screenshot = section.screenshot
                if parcel_screenshot:
                    img_stream = decode_and_save_image(parcel_screenshot)
                    page_width = letter[0] - 1.5*inch  # Account for margins
                    scale_factor = page_width / TARGET_WIDTH
                    scaled_height = TARGET_HEIGHT * scale_factor
                    
                    img = Image(img_stream, width=page_width, height=scaled_height)
                    ownership_content.append(img)
                    
                    # Add numbered figure for TOC/LOF (following modular pattern)
                    figure_number = self.state_manager.add_figure(
                        f"parcel_{i+1}_location_map", 
                        f"Parcel {i + 1} Location Map", 
                        self.get_section_name()
                    )
                    figure_caption = Paragraph(f"{figure_number}: Parcel {i + 1} Location Map", self.styles['FigureCaption'])
                    figure_caption._bookmark_key = f"figure_parcel_{i+1}_location_map"
                    figure_caption._bookmark_type = "figure"
                    
                    ownership_content.append(figure_caption)
                # Spacer must not come before PageBreakIfNotEmpty: if the map ended the page, a Spacer
                # on the new page prevents the break from being skipped and causes a blank page.
                # Start parcel details table on a new page; skip if already on a fresh page.
                ownership_content.append(PageBreakIfNotEmpty())
                
                # Create styles for the table (EXACT same as reports.py with AvenirNext fonts)
                header_style = ParagraphStyle(
                    'HeaderStyle',
                    parent=self.styles['Normal'],
                    fontSize=10.5,
                    leading=12,
                    fontName='AvenirNext-Bold',  # Explicit AvenirNext font
                    alignment=TA_CENTER,
                    textColor=colors.white
                )
                
                section_header_style = ParagraphStyle(
                    'SectionHeaderStyle',
                    parent=self.styles['Normal'],
                    fontSize=10.5,
                    leading=12,
                    fontName='AvenirNext-Bold',  # Explicit AvenirNext font
                    alignment=TA_LEFT,
                    textColor=colors.white
                )
                
                field_style = ParagraphStyle(
                    'FieldStyle',
                    parent=self.styles['Normal'],
                    fontName='AvenirNext-Bold',  # Explicit AvenirNext font
                    fontSize=9,
                    leading=11,
                    alignment=TA_LEFT
                )
                
                data_style = ParagraphStyle(
                    'DataStyle',
                    parent=self.styles['Normal'],
                    fontName='AvenirNext-Roman',  # Explicit AvenirNext font
                    fontSize=9,
                    leading=11,
                    alignment=TA_LEFT
                )
                
                # Build table data - proper horizontal format without sub-headers (EXACT same as reports.py)
                table_data = []
                
                # Add main table header (EXACT same as reports.py)
                table_data.append([
                    Paragraph("Parcel Information", header_style),
                    Paragraph("", header_style)
                ])
                
                # Parcel Details Section (EXACT same logic as reports.py)
                if (parcel.apn_pin and parcel.apn_pin != "-") or \
                   (parcel.acres and parcel.acres != "-") or \
                   (parcel.adjacent_acres_same_owner and parcel.adjacent_acres_same_owner != "-") or \
                   (parcel.elevation and parcel.elevation != "-") or \
                   (parcel.flood_zones and parcel.flood_zones != "-") or \
                   (parcel.flood_zone_subtypes and parcel.flood_zone_subtypes != "-"):
                    # Add section header row
                    table_data.append([
                        Paragraph("Parcel Details", section_header_style),
                        Paragraph("", section_header_style)
                    ])
                    
                    # Add data rows only if they have values (EXACT same as reports.py)
                    if parcel.apn_pin and parcel.apn_pin != "-":
                        table_data.append([Paragraph("APN/PIN", field_style), Paragraph(parcel.apn_pin, data_style)])
                    if parcel.acres and parcel.acres != "-":
                        table_data.append([Paragraph("Acres", field_style), Paragraph(str(parcel.acres), data_style)])
                    if parcel.adjacent_acres_same_owner and parcel.adjacent_acres_same_owner != "-":
                        table_data.append([Paragraph("Adjacent Acres (Same Owner)", field_style), Paragraph(str(parcel.adjacent_acres_same_owner), data_style)])
                    if parcel.elevation and parcel.elevation != "-":
                        table_data.append([Paragraph("Elevation", field_style), Paragraph(parcel.elevation, data_style)])
                    if parcel.flood_zones and parcel.flood_zones != "-":
                        table_data.append([Paragraph("Flood Zone(s)", field_style), Paragraph(parcel.flood_zones, data_style)])
                    if parcel.flood_zone_subtypes and parcel.flood_zone_subtypes != "-":
                        table_data.append([Paragraph("Flood Zone Subtype(s)", field_style), Paragraph(parcel.flood_zone_subtypes, data_style)])
                
                # Ownership Details Section (EXACT same logic as reports.py)
                if (parcel.owner and parcel.owner != "-") or \
                   (parcel.owner_address and parcel.owner_address != "-"):
                    table_data.append([
                        Paragraph("Ownership Details", section_header_style),
                        Paragraph("", section_header_style)
                    ])
                    
                    if parcel.owner and parcel.owner != "-":
                        table_data.append([Paragraph("Owner", field_style), Paragraph(parcel.owner, data_style)])
                    if parcel.owner_address and parcel.owner_address != "-":
                        table_data.append([Paragraph("Owner Address", field_style), Paragraph(parcel.owner_address, data_style)])
                
                # Location Info Section (EXACT same logic as reports.py)
                if (parcel.location and parcel.location != "-") or \
                   (parcel.county and parcel.county != "-") or \
                   (parcel.municipality and parcel.municipality != "-") or \
                   (parcel.county_link and parcel.county_link != "-"):
                    table_data.append([
                        Paragraph("Location Info", section_header_style),
                        Paragraph("", section_header_style)
                    ])
                    
                    if parcel.location and parcel.location != "-":
                        table_data.append([Paragraph("Location", field_style), Paragraph(parcel.location, data_style)])
                    if parcel.county and parcel.county != "-":
                        table_data.append([Paragraph("County", field_style), Paragraph(parcel.county, data_style)])
                    if parcel.municipality and parcel.municipality != "-":
                        table_data.append([Paragraph("Municipality", field_style), Paragraph(parcel.municipality, data_style)])
                    if parcel.county_link and parcel.county_link != "-":
                        if parcel.county_link.startswith("http"):
                            link_text = f'<link href="{parcel.county_link}" color="blue">View County Record</link>'
                        else:
                            link_text = f'<link href="https://{parcel.county_link}" color="blue">View County Record</link>'
                        table_data.append([Paragraph("County Link", field_style), Paragraph(link_text, data_style)])
                
                # Market & Use: always listed; a value the county record lacks reads "NA", never "$0".
                table_data.append([
                    Paragraph("Market & Use", section_header_style),
                    Paragraph("", section_header_style)
                ])
                for label, value in (
                    ("Total Market Value", parcel.total_market_value),
                    ("Land Market Value", parcel.land_market_value),
                    ("Improvements Market Value", parcel.improvements_market_value),
                    ("Sale Price", parcel.sale_price),
                ):
                    table_data.append([Paragraph(label, field_style), Paragraph(_usd_or_na(value), data_style)])

                # Other Section (EXACT same logic as reports.py)
                if (parcel.last_updated and parcel.last_updated != "-") or \
                   (parcel.land_cover and parcel.land_cover != "-") or \
                   (parcel.crop_cover and parcel.crop_cover != "-"):
                    table_data.append([
                        Paragraph("Other", section_header_style),
                        Paragraph("", section_header_style)
                    ])
                    
                    if parcel.last_updated and parcel.last_updated != "-":
                        table_data.append([Paragraph("Last Updated", field_style), Paragraph(parcel.last_updated, data_style)])
                    if parcel.land_cover and parcel.land_cover != "-":
                        table_data.append([Paragraph("Land Cover", field_style), Paragraph(parcel.land_cover, data_style)])
                    if parcel.crop_cover and parcel.crop_cover != "-":
                        table_data.append([Paragraph("Crop Cover", field_style), Paragraph(parcel.crop_cover, data_style)])
                
                # Create table with proper styling (EXACT same as reports.py)
                if table_data:
                    col_widths = [2.5*inch, 4*inch]  # Data column, Values column
                    table = Table(table_data, colWidths=col_widths)
                    
                    # Build style commands (EXACT same as reports.py)
                    style_commands = [
                        ('VALIGN', (0, 0), (-1, -1), 'TOP'),
                        ('TOPPADDING', (0, 0), (-1, -1), 6),
                        ('BOTTOMPADDING', (0, 0), (-1, -1), 6),
                        ('LEFTPADDING', (0, 0), (-1, -1), 8),
                        ('RIGHTPADDING', (0, 0), (-1, -1), 8),
                        ('GRID', (0, 0), (-1, -1), 0.5, HexColor('#BFBFBF')),
                        # Main header row (Parcel Information)
                        ('BACKGROUND', (0, 0), (-1, 0), HexColor('#0F9ED5')),
                        ('SPAN', (0, 0), (1, 0)),  # Span across both columns
                    ]
                    
                    # Find and style section headers (EXACT same logic as reports.py)
                    for row_idx, row_data in enumerate(table_data[1:], start=1):  # Skip first header row
                        if len(row_data) >= 1:
                            # Check if this is a section header (blue background rows)
                            paragraph_text = ""
                            if hasattr(row_data[0], 'text'):
                                paragraph_text = row_data[0].text
                            elif hasattr(row_data[0], '_content') and row_data[0]._content:
                                paragraph_text = str(row_data[0]._content[0])
                            
                            if paragraph_text in ["Parcel Details", "Ownership Details", "Location Info", "Market & Use", "Other"]:
                                style_commands.extend([
                                    ('BACKGROUND', (0, row_idx), (-1, row_idx), HexColor('#0F9ED5')),
                                    ('SPAN', (0, row_idx), (1, row_idx)),  # Span across both columns
                                ])
                    
                    table.setStyle(TableStyle(style_commands))
                    
                    # Add table with numbered caption for TOC (following modular pattern)
                    table_number = self.state_manager.add_table(
                        f"parcel_{i+1}_details", 
                        f"Parcel {i + 1} Details", 
                        self.get_section_name()
                    )
                    
                    # Create table caption with bookmark information
                    table_caption = Paragraph(f"{table_number}: Parcel {i + 1} Details", self.styles['TableCaption'])
                    table_caption._bookmark_key = f"table_parcel_{i+1}_details"
                    table_caption._bookmark_type = "table"
                    
                    # Add caption before table (following modular pattern for LOT integration)
                    ownership_content.append(table_caption)
                    ownership_content.append(Spacer(1, 0.1*inch))
                    ownership_content.append(table)
                
                # Page break before next parcel — no Spacer before break (avoids blank page if table filled sheet)
                if i < len(parcel_data.parcels) - 1:
                    ownership_content.append(PageBreakIfNotEmpty())
        
        logger.info(f"=== LAND & OWNERSHIP COMPLETED - {len(ownership_content)} content items ===")
        
        # Return content wrapped in KeepTogether (EXACT same as reports.py)
        return [KeepTogether(ownership_content)] 