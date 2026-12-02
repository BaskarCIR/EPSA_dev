"""
Topography Analysis Section Processor for PDF Reports

This processor handles the Topography Analysis section:
12. Topography Analysis

Replicates exact logic from reports.py with modular integration.
"""

import logging
import base64
from typing import List, Optional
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

class TopographyProcessor(BasePDFProcessor):
    """Processes Topography Analysis section"""
    
    def __init__(self, state_manager: DocumentStateManager, styles: dict):
        super().__init__(state_manager, styles)
        
        # Create styles for topography table (EXACT from reports.py)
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
            alignment=TA_RIGHT
        )

    def get_section_name(self) -> str:
        return "topography-analysis"

    def get_section_title(self) -> str:
        return "Topography Analysis"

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
        """Process Topography Analysis section with EXACT reports.py logic"""
        logger.info("=== TOPOGRAPHY ANALYSIS PROCESSOR - EXACT LEGACY LOGIC ===")
        
        topo_content = []
        
        # Add numbered section title (using state manager)
        section_title = self.add_section_title()
        section_title._bookmark_key = f"section_{self.get_section_name()}"
        section_title._bookmark_type = "section"
        topo_content.append(section_title)
        
        # Optional descriptive text (EXACT from reports.py)
        if section.topographyData and section.topographyData.description:
            topo_content.append(Paragraph(
                section.topographyData.description,
                self.styles['DefinitionParagraph']
            ))
            topo_content.append(Spacer(1, 0.2*inch))
        
        # Optional map screenshot (EXACT from reports.py)
        if section.screenshot:
            img_stream = self.decode_and_save_image(section.screenshot)
            if img_stream:
                # Scale to page width (EXACT from reports.py)
                page_width = letter[0] - 1.5*inch  # Account for margins
                scale_factor = page_width / TARGET_WIDTH
                scaled_height = TARGET_HEIGHT * scale_factor
                
                img = Image(img_stream, width=page_width, height=scaled_height)
                topo_content.append(img)
                
                # Add figure caption and register in LOF
                figure_number = self.state_manager.add_figure("topography_map", "Topography Analysis Map", self.get_section_name())
                caption = f"{figure_number}: Topography Analysis Map"
                figure_caption = Paragraph(caption, self.styles['FigureCaption'])
                figure_caption._bookmark_key = "figure_topography_map"
                figure_caption._bookmark_type = "figure"
                topo_content.append(figure_caption)
                topo_content.append(Spacer(1, 0.2*inch))
        
        # Slope Summary Table (EXACT from reports.py)
        if section.topographyData and section.topographyData.tableData:
            # Build table headers (EXACT from reports.py)
            headers = [Paragraph(h, self.header_style) for h in ["Slope Range", "Area (acres)", "Percentage (%)"]]
            table_data = [headers]
            
            # Build table rows (EXACT from reports.py)
            for item in section.topographyData.tableData:
                table_data.append([
                    Paragraph(item.get('range', '-'), self.data_style),
                    Paragraph(item.get('area', '-'), self.data_style),
                    Paragraph(str(item.get('percentage', '-')), self.data_style)
                ])
            
            # Create and style table (EXACT from reports.py)
            tbl = Table(table_data, colWidths=[2*inch, 1.5*inch, 1.5*inch], repeatRows=1)
            tbl.setStyle(TableStyle([
                ('BACKGROUND', (0, 0), (-1, 0), HexColor('#0F9ED5')),
                ('TEXTCOLOR',   (0, 0), (-1, 0), colors.white),
                ('ALIGN',       (0, 0), (-1, 0), 'CENTER'),
                ('ALIGN',       (1, 1), (-1, -1), 'RIGHT'),
                ('GRID',        (0, 0), (-1, -1), 0.5, HexColor('#BFBFBF')),
                ('FONTNAME',    (0, 0), (-1, 0), 'AvenirNext-Bold'),
            ]))
            
            # Add table caption and register in LOT (ABOVE table)
            table_number = self.state_manager.add_table("slope_analysis", "Slope Analysis Summary", self.get_section_name())
            caption = f"{table_number}: Slope Analysis Summary"
            table_caption = Paragraph(caption, self.styles['TableCaption'])
            table_caption._bookmark_key = "table_slope_analysis"
            table_caption._bookmark_type = "table"
            topo_content.append(table_caption)
            topo_content.append(Spacer(1, 0.1*inch))
            topo_content.append(tbl)
            topo_content.append(Spacer(1, 0.2*inch))
        
        logger.info(f"=== TOPOGRAPHY ANALYSIS COMPLETED - {len(topo_content)} content items ===")
        return topo_content 