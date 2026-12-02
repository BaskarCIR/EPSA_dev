"""
Hurricane Analysis Section Processor for PDF Reports

This processor handles the Hurricane Analysis section:
16. Hurricane Analysis

Replicates exact logic from reports.py with modular integration 
and consistent fonts.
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
except ImportError:
    from pdf_base_processor import BasePDFProcessor
    from pdf_models import Section
    from pdf_numbering_manager import DocumentStateManager
    from pdf_constants import TARGET_WIDTH, TARGET_HEIGHT

logger = logging.getLogger(__name__)

class HurricaneProcessor(BasePDFProcessor):
    """Processes Hurricane Analysis section"""
    
    def __init__(self, state_manager: DocumentStateManager, styles: dict):
        super().__init__(state_manager, styles)
        
        # Create styles for hurricane table (EXACT from reports.py but with consistent fonts)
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
        return "hurricanes"

    def get_section_title(self) -> str:
        return "Hurricane Analysis"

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
        """Process Hurricane Analysis section with EXACT reports.py logic"""
        logger.info("=== HURRICANE PROCESSOR - EXACT LEGACY LOGIC ===")
        
        hurricane_content = []
        
        # Add numbered section title (using state manager)
        section_title = self.add_section_title()
        section_title._bookmark_key = f"section_{self.get_section_name()}"
        section_title._bookmark_type = "section"
        hurricane_content.append(section_title)
        
        # Add analysis summary (EXACT from reports.py)
        if section.environmentalData and section.environmentalData.analysis_summary:
            hurricane_content.append(Paragraph(section.environmentalData.analysis_summary, self.styles['DefinitionParagraph']))
            hurricane_content.append(Spacer(1, 0.2*inch))
        else:
            # Default summary when no analysis summary is provided (EXACT from reports.py)
            default_summary = ("This hurricane analysis examines historical tropical storm and hurricane activity within the project area. "
                             "The analysis considers storm tracks, intensities, and frequencies to assess potential weather-related risks "
                             "that may impact project planning, design, and operations. Understanding hurricane patterns is essential "
                             "for proper infrastructure design and risk management planning.")
            hurricane_content.append(Paragraph(default_summary, self.styles['DefinitionParagraph']))
            hurricane_content.append(Spacer(1, 0.2*inch))
        
        # Add map screenshot (EXACT from reports.py)
        if section.screenshot:
            img_stream = self.decode_and_save_image(section.screenshot)
            if img_stream:
                page_width = letter[0] - 1.5*inch  # Account for margins
                scale_factor = page_width / TARGET_WIDTH
                scaled_height = TARGET_HEIGHT * scale_factor
                
                img = Image(img_stream, width=page_width, height=scaled_height)
                hurricane_content.append(img)
                
                # Add figure caption and register in LOF (FIXED: proper numbering instead of "hurricanes.hurricanes")
                figure_number = self.state_manager.add_figure("hurricane_analysis", "Hurricane Analysis Map", self.get_section_name())
                caption = f"{figure_number}: Hurricane Analysis Map"
                figure_caption = Paragraph(caption, self.styles['FigureCaption'])
                figure_caption._bookmark_key = "figure_hurricane_analysis"
                figure_caption._bookmark_type = "figure"
                hurricane_content.append(figure_caption)
                hurricane_content.append(Spacer(1, 0.3*inch))
        
        # Add hurricane table only if data is available (EXACT from reports.py)
        if section.hurricaneTableData and len(section.hurricaneTableData) > 0:
            # Create headers (EXACT from reports.py)
            headers = [Paragraph(h, self.header_style) for h in [
                "Storm ID", "Name", "Category", "Max Wind Speed", "Date Range"
            ]]
            col_widths = [1.2*inch, 1.8*inch, 1*inch, 1.5*inch, 2*inch]
            
            table_data = [headers]
            
            # Add rows with wrapped text (EXACT from reports.py)
            for row in section.hurricaneTableData:
                table_row = [
                    Paragraph(row.storm_id, self.data_style),
                    Paragraph(row.name, self.data_style),
                    Paragraph(row.category, self.data_style),
                    Paragraph(row.max_wind_speed or "-", self.data_style),
                    Paragraph(row.date_range or "-", self.data_style)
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
            table_number = self.state_manager.add_table("hurricane_analysis", "Hurricane Analysis", self.get_section_name())
            caption = f"{table_number}: Hurricane Analysis"
            table_caption = Paragraph(caption, self.styles['TableCaption'])
            table_caption._bookmark_key = "table_hurricane_analysis"
            table_caption._bookmark_type = "table"
            hurricane_content.append(table_caption)
            hurricane_content.append(Spacer(1, 0*inch))
            hurricane_content.append(table)
            hurricane_content.append(Spacer(1, 0.2*inch))
        else:
            # Add note when no hurricane data is available (EXACT from reports.py)
            no_data_text = ("Note: No specific hurricane data is available for this location within our current database. "
                          "This may indicate that the area has not been directly impacted by named storms in recent "
                          "historical records, or storm track data may not be available for this region. Consider "
                          "consulting local meteorological services for additional historical weather information.")
            hurricane_content.append(Paragraph(no_data_text, self.styles['DefinitionParagraph']))
            hurricane_content.append(Spacer(1, 0.2*inch))
        
        logger.info(f"=== HURRICANE COMPLETED - {len(hurricane_content)} content items ===")
        return hurricane_content 