"""
References Section Processor for PDF Reports

This processor handles the References section that appears at the end of the PDF.
Generates a simple bulleted list of all data sources used in the analysis.
"""

import logging
from typing import List
from reportlab.platypus import Flowable, Paragraph, Spacer
from reportlab.lib.units import inch
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.enums import TA_JUSTIFY

# Handle both relative and absolute imports
try:
    from .pdf_base_processor import BasePDFProcessor
    from .pdf_numbering_manager import DocumentStateManager
    from .pdf_models import Section
except ImportError:
    from pdf_base_processor import BasePDFProcessor
    from pdf_numbering_manager import DocumentStateManager
    from pdf_models import Section

logger = logging.getLogger(__name__)

class ReferencesProcessor(BasePDFProcessor):
    """Processes References section with a simple bulleted list of data sources"""
    
    def __init__(self, state_manager: DocumentStateManager, styles: dict):
        super().__init__(state_manager, styles)
        
        # Create reference list style
        self.reference_style = ParagraphStyle(
            'ReferenceListStyle',
            parent=self.styles.get('DefinitionParagraph', self.styles['Normal']),
            fontName='AvenirNext-Roman',
            fontSize=10,
            leading=12,
            alignment=TA_JUSTIFY,
            leftIndent=0.25*inch,
            bulletIndent=0.1*inch,
            spaceBefore=3,
            spaceAfter=3,
            bulletFontName='AvenirNext-Roman',
            bulletFontSize=10
        )

    def get_section_name(self) -> str:
        return "references"

    def get_section_title(self) -> str:
        return "References"
    
    def get_references_list(self) -> List[str]:
        """Return the complete list of references used in EPSA reports"""
        return [
            "National Renewable Energy Laboratory (NREL) PVWatts API v8, 2024. National Solar Radiation Database (NSRDB). U.S. Department of Energy. Accessed: 2024.",
            
            "U.S. Fish and Wildlife Service Critical Habitat Database, 2024. Threatened and Endangered Species Data. U.S. Department of Interior. Accessed: 2024.",
            
            "National Register of Historic Places, 2024. Archaeological Sites and Historic Properties Database. National Park Service. Accessed: 2024.",
            
            "Federal Emergency Management Agency (FEMA) Digital Flood Insurance Rate Maps, 2024. Flood Zone Database. U.S. Department of Homeland Security. Accessed: 2024.",
            
            "U.S. Department of Agriculture Natural Resources Conservation Service, 2024. Soil Survey Geographic Database (SSURGO). Web Soil Survey. Accessed: 2024.",
            
            "National Oceanic and Atmospheric Administration (NOAA), 2024. Hurricane Database (HURDAT) and Weather Station Data. U.S. Department of Commerce. Accessed: 2024.",   
            
            "OpenStreetMap Foundation, 2024. Road Network and Building Footprint Data. OpenStreetMap Contributors. https://www.openstreetmap.org. Accessed: 2024.",
            
            "Mapbox, 2024. Satellite Imagery and Vector Tile Services. Mapbox Inc. https://www.mapbox.com. Accessed: 2024.",
            
            "U.S. Fish and Wildlife Service National Wetlands Inventory, 2024. Federal Wetlands Database. U.S. Department of Interior. Accessed: 2024.",
            
            "State and Local Wetlands Databases, 2024. County and State Environmental Protection Agencies. Various state sources. Accessed: 2024.",
            
            "Conservation Easements Database, 2024. Federal and State Conservation Areas. Multiple conservation agencies. Accessed: 2024.",
            
            "U.S. Geological Survey (USGS), 2024. Topographic and Geographic Boundary Data. U.S. Department of Interior. Accessed: 2024.",
            
            "Local News Archives and Government Records, 2024. County townhall meeting minutes, solar ordinances, and policy documents. Various local sources. Accessed: 2024.",
            
            "Electrical Infrastructure Databases, 2024. Transmission lines, substations, and distribution networks. Various utility companies and regulatory agencies. Accessed: 2024."
        ]

    def process_section(self, section: Section = None) -> List[Flowable]:
        """Process References section with simple bulleted list"""
        logger.info("=== REFERENCES PROCESSOR ===")
        
        references_content = []
        
        # Add numbered section title
        section_title = self.add_section_title()
        section_title._bookmark_key = f"section_{self.get_section_name()}"
        section_title._bookmark_type = "section"
        references_content.append(section_title)
        references_content.append(Spacer(1, 0.2*inch))
        
        # Get all references
        references = self.get_references_list()
        
        # Add each reference as a bulleted item
        for reference in references:
            # Create bulleted paragraph
            bullet_text = f"• {reference}"
            ref_paragraph = Paragraph(bullet_text, self.reference_style)
            references_content.append(ref_paragraph)
        
        references_content.append(Spacer(1, 0.2*inch))
        
        logger.info(f"=== REFERENCES COMPLETED - {len(references)} references added ===")
        return references_content