"""
Protected Species Analysis Section Processor for PDF Reports

This processor handles the standalone Protected Species Analysis section.
Replicates exact logic from reports.py with modular integration.
"""

import logging
import base64
from typing import Any, List, Optional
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
    from .pdf_models import Section, ProtectedSpeciesTableRow, EnvironmentalData
    from .pdf_numbering_manager import DocumentStateManager
    from .pdf_constants import TARGET_WIDTH, TARGET_HEIGHT
except ImportError:
    from pdf_base_processor import BasePDFProcessor
    from pdf_models import Section, ProtectedSpeciesTableRow, EnvironmentalData
    from pdf_numbering_manager import DocumentStateManager
    from pdf_constants import TARGET_WIDTH, TARGET_HEIGHT

logger = logging.getLogger(__name__)

class ProtectedSpeciesProcessor(BasePDFProcessor):
    """Processes Protected Species Analysis section"""
    
    def __init__(self, state_manager: DocumentStateManager, styles: dict):
        super().__init__(state_manager, styles)
        
        # Create styles for species table
        self.header_style = ParagraphStyle(
            'HeaderStyle',
            parent=self.styles['Normal'],
            fontSize=8,
            leading=11,
            fontName='AvenirNext-Bold',  # Use registered bold font name
            alignment=TA_CENTER,
            textColor=colors.white
        )
        
        self.data_style = ParagraphStyle(
            'DataStyle',
            parent=self.styles['Normal'],
            fontName='AvenirNext-Roman',  # Use registered regular font name
            fontSize=8,
            leading=10,
            alignment=TA_CENTER
        )
        
        # Bold style for survey_phase column
        self.bold_data_style = ParagraphStyle(
            'BoldDataStyle',
            parent=self.styles['Normal'],
            fontName='AvenirNext-Bold',  # Use registered bold font name
            fontSize=8,
            leading=10,
            alignment=TA_CENTER
        )

    def get_section_name(self) -> str:
        return "protected-species-analysis"

    def get_section_title(self) -> str:
        return "Protected Species Analysis"

    def decode_and_save_image(self, base64_image: str) -> BytesIO:
        """Decode base64 image and return as BytesIO stream"""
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
        
    def scalar_blank_to_na(value: Any) -> str:
        """Single report header field: None, empty, or whitespace-only -> 'NA'."""
        if value is None:
            return "NA"
        if isinstance(value, str):
            return "NA" if not value.strip() else value
        return str(value)

    def download_image_from_url(self, image_url: str) -> Optional[BytesIO]:
        """Download image from URL and return as BytesIO stream"""
        try:
            if not image_url:
                return None
            
            from app.services.report_assembly import image_bytes

            # The copy stored at report generation; older reports fetch the URL.
            raw = image_bytes(image_url, timeout=10)
            return BytesIO(raw) if raw else None
        except Exception as e:
            logger.warning(f"Error downloading image from URL {image_url}: {e}")
            return None

    def create_species_name_cell(self, common_name: str, scientific_name: str) -> Paragraph:
        """Create a cell with bold common name and italic scientific name in parentheses"""
        if scientific_name and scientific_name != "-":
            # Format: Bold common name, then italic (not bold) scientific name in parentheses
            # Example: Monarch butterfly (Danaus plexippus)
            # Use font tags to ensure bold works with custom fonts
            text = f"<font name='AvenirNext-Bold'>{common_name}</font> (<i>{scientific_name}</i>)"
        else:
            # Just bold common name if no scientific name
            text = f"<font name='AvenirNext-Bold'>{common_name}</font>"
        
        # Use regular style (not bold) so scientific name can be italic only
        return Paragraph(text, self.data_style)

    def create_image_cell(self, image_url: Optional[str]) -> Flowable:
        """Create a table cell with image or placeholder"""
        if image_url:
            # Try to download and display the image
            img_stream = self.download_image_from_url(image_url)
            if img_stream:
                try:
                    # Create a small image for table cell (max 0.8 inch height)
                    img = Image(img_stream, width=0.8*inch, height=0.8*inch, kind='proportional')
                    return img
                except Exception as e:
                    logger.warning(f"Error creating image from stream: {e}")
        
        # Return placeholder text if no image
        return Paragraph("-", self.data_style)

    def create_color_cell(self, color_hex: str) -> Flowable:
        """Create a table cell with colored square"""
        from reportlab.graphics.shapes import Drawing, Circle
        
        if not color_hex or color_hex == "-":
            return Paragraph("-", self.data_style)
        
        try:
            # Create a small drawing with colored circle
            d = Drawing(0.4*inch, 0.3*inch)
            color = HexColor(color_hex)
            circle = Circle(0.2*inch, 0.15*inch, 0.08*inch, 
                       fillColor=color,
                       strokeColor=colors.black,
                       strokeWidth=0.0*inch,
                       )
            d.add(circle)
            return d
        except Exception as e:
            logger.warning(f"Error creating color cell: {e}")
            return Paragraph("-", self.data_style)

    def process_section(self, section: Section) -> List[Flowable]:
        """Process Protected Species Analysis section"""
        logger.info("=== PROTECTED SPECIES ANALYSIS PROCESSOR ===")
        
        content = []
        
        # Add numbered section title (using state manager)
        section_title = self.add_section_title()
        section_title._bookmark_key = f"section_{self.get_section_name()}"
        section_title._bookmark_type = "section"
        content.append(section_title)
        content.append(Spacer(1, 0.2*inch))
        
        # Get environmental data (summary and count)
        env_data = section.environmentalData
        if section.protectedSpeciesData and not env_data:
            env_data = EnvironmentalData(
                critical_habitats_count=section.protectedSpeciesData.get('protected_species_count', 0),
                analysis_summary=section.protectedSpeciesData.get('analysis_summary', '')
            )
        
        # Add analysis summary if available
        if env_data and env_data.analysis_summary:
            content.append(Paragraph(
                env_data.analysis_summary,
                self.styles['DefinitionParagraph']
            ))
            content.append(Spacer(1, 0.2*inch))
        
        # Optional map screenshot
        if section.screenshot:
            img_stream = self.decode_and_save_image(section.screenshot)
            if img_stream:
                # Scale to page width
                page_width = letter[0] - 1.5*inch  # Account for margins
                scale_factor = page_width / TARGET_WIDTH
                scaled_height = TARGET_HEIGHT * scale_factor
                
                img = Image(img_stream, width=page_width, height=scaled_height)
                content.append(img)
                
                # Add figure caption and register in LOF
                figure_number = self.state_manager.add_figure(
                    "protected_species_map", 
                    "Protected Species Map", 
                    self.get_section_name()
                )
                caption = f"{figure_number}: Protected Species Map"
                figure_caption = Paragraph(caption, self.styles['FigureCaption'])
                figure_caption._bookmark_key = "figure_protected_species_map"
                figure_caption._bookmark_type = "figure"
                content.append(figure_caption)
                content.append(Spacer(1, 0.2*inch))
        
        # Species Table with 6 columns - matching PDF structure
        if section.protectedSpeciesTableData and len(section.protectedSpeciesTableData) > 0:
            # Register table in LOT for table of contents (before creating title)
            table_number = self.state_manager.add_table(
                    "protected_species", 
                "Protected Species Analysis Profile - USA", 
                self.get_section_name()
            )
            
            # Add prominent table title matching PDF structure
            table_title_style = ParagraphStyle(
                'TableTitleStyle',
                parent=self.styles['Normal'],
                fontName='AvenirNext-Bold',
                fontSize=11,
                leading=13,
                alignment=TA_LEFT,
                spaceAfter=0.15*inch
            )
            table_title = Paragraph(
                "Protected Species Analysis Profile - USA",
                table_title_style
            )
            # Set bookmark on Paragraph (not Table) for proper TOC handling
            table_title._bookmark_key = "table_protected_species"
            table_title._bookmark_type = "table"
            content.append(table_title)
            
            # Build table headers - 7 columns (added Color column)
            headers = [Paragraph(h, self.header_style) for h in 
                      ["Color",  # NEW COLUMN
                       "Survey Phase", 
                       "Images", 
                       "Species Name\n(Common & Scientific)", 
                       "Federal Status\n(USFWS)", 
                       "Listing Category", 
                       "Location"]]
            
            # Column widths optimized for 7 columns on letter size page
            # Total usable width: ~7 inches (8.5 - 1.5 margins)
            col_widths = [
                0.5*inch,   # Color (NEW)
                0.8*inch,   # Survey Phase (reduced from 0.9)
                0.8*inch,   # Images (reduced from 0.9)
                1.4*inch,   # Species Name (reduced from 1.5)
                1.0*inch,   # Federal Status (reduced from 1.1)
                0.9*inch,   # Listing Category (reduced from 1.0)
                0.9*inch    # Location (reduced from 1.0)
            ]
            
            table_data = [headers]
            
            # Build table rows
            for row in section.protectedSpeciesTableData:
                # Create color cell
                color_cell = self.create_color_cell(row.color or "-")
                
                # Create image cell
                image_cell = self.create_image_cell(row.image_url)
                
                # Create species name cell with common and scientific name
                species_name_cell = self.create_species_name_cell(
                    row.common_name or "-",
                    row.scientific_name or "-"
                )
                
                table_row = [
                    color_cell,  # NEW: Color column
                    Paragraph(row.survey_phase or "", self.bold_data_style),  # Bold survey_phase
                    image_cell,
                    species_name_cell,  # Already bold from create_species_name_cell
                    Paragraph(row.federal_status or "", self.data_style),
                    Paragraph(row.listing_category or "", self.data_style),
                    Paragraph(row.location or "", self.data_style)
                ]
                table_data.append(table_row)
            
            # Create and style table
            tbl = Table(table_data, colWidths=col_widths, repeatRows=1)
            tbl.setStyle(TableStyle([
                ('BACKGROUND', (0, 0), (-1, 0), HexColor('#0F9ED5')),
                ('TEXTCOLOR', (0, 0), (-1, 0), colors.white),
                ('ALIGN', (0, 0), (-1, 0), 'CENTER'),
                ('ALIGN', (0, 1), (0, -1), 'CENTER'),  # Center color column
                ('ALIGN', (2, 1), (2, -1), 'CENTER'),  # Center images column
                ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
                ('FONTNAME', (0, 0), (-1, 0), 'AvenirNext-Bold'),
                ('FONTSIZE', (0, 0), (-1, 0), 9),
                ('TOPPADDING', (0, 0), (-1, -1), 4),
                ('BOTTOMPADDING', (0, 0), (-1, -1), 4),
                ('LEFTPADDING', (0, 0), (-1, -1), 3),
                ('RIGHTPADDING', (0, 0), (-1, -1), 3),
                ('GRID', (0, 0), (-1, -1), 0.5, HexColor('#BFBFBF')),
                ('LINEBELOW', (0, 0), (-1, 0), 1, HexColor('#BFBFBF')),
            ]))
            
            # Add table (bookmark is already set on table_title Paragraph above)
            content.append(tbl)
            content.append(Spacer(1, 0.3*inch))
            
            # Add Field Description section below table (matching PDF structure)
            content.extend(self._create_field_description_section())
        
        return content
    
    def _create_field_description_section(self) -> List[Flowable]:
        """Create Field Description section with bullet points"""
        content = []
        
        # Field Description title
        field_desc_title = Paragraph(
            "<b>Field Description:</b>",
            ParagraphStyle(
                'FieldDescTitle',
                parent=self.styles['Normal'],
                fontName='AvenirNext-Bold',
                fontSize=10,
                leading=12,
                spaceBefore=0.1*inch,
                spaceAfter=0.1*inch
            )
        )
        content.append(field_desc_title)
        
        # Field descriptions as bullet points
        field_descriptions = [
            ("Phase:", "Indicates life cycle stage relevant to the area (e.g., breeding, migratory, resident)."),
            ("Common Name:", "Widely recognized name for public and outreach use."),
            ("Scientific Name:", "Always italicized; use binomial nomenclature."),
            ("Listing Status:", "Use official designations (e.g., Protected, Endangered, Threatened, Candidate)."),
            ("Geographical Range:", "Include area, where it can be historical information & distribution."),
            ("Habitat:", "Natural environment where a species lives, grows, and reproduces."),
            ("Status Category:", "Clarifies jurisdiction (e.g., Federally Protected, State Protected, Under Review)."),
            ("Address City:", "Locality within the region where species presence is recorded or monitored.")
        ]
        
        # Create styles for field description bullets
        # Bold style for field names
        field_name_style = ParagraphStyle(
            'FieldNameStyle',
            parent=self.styles['Normal'],
            fontName='AvenirNext-Bold',  # Use bold font directly
            fontSize=9,
            leading=11,
            leftIndent=0.2*inch,
            bulletIndent=0.1*inch,
            spaceAfter=0.05*inch
        )
        
        # Regular style for descriptions
        bullet_style = ParagraphStyle(
            'FieldDescBullet',
            parent=self.styles['Normal'],
            fontName='AvenirNext-Roman',
            fontSize=9,
            leading=11,
            leftIndent=0.2*inch,
            bulletIndent=0.1*inch,
            spaceAfter=0.05*inch
        )
        
        for field_name, description in field_descriptions:
            # Create bullet with bold field name and regular description
            # Use fontName substitution: bold font for field name, regular for description
            bullet_text = f"• <font name='AvenirNext-Bold'>{field_name}</font> {description}"
            bullet_para = Paragraph(bullet_text, bullet_style)
            content.append(bullet_para)
        
        content.append(Spacer(1, 0.2*inch))
        
        return content