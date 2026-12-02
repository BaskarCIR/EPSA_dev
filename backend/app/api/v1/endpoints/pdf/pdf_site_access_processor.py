"""
Site Access PDF Processor

Processes site access sections with EXACT same logic as reports.py.
Includes transportation infrastructure analysis with roads, airports, and ports.
"""

import io
import logging
from typing import List, Optional
from reportlab.platypus import Flowable, Paragraph, Spacer, Image, Table, TableStyle, KeepTogether, PageBreak
from reportlab.lib.units import inch
from reportlab.lib.enums import TA_CENTER, TA_JUSTIFY
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib import colors
from reportlab.lib.colors import HexColor

# Handle both relative and absolute imports
try:
    from .pdf_base_processor import BasePDFProcessor
    from .pdf_numbering_manager import DocumentStateManager
    from .pdf_models import Section, SiteAccessData
except ImportError:
    # Fallback for direct execution
    from pdf_base_processor import BasePDFProcessor
    from pdf_numbering_manager import DocumentStateManager
    from pdf_models import Section, SiteAccessData

logger = logging.getLogger(__name__)

class SiteAccessProcessor(BasePDFProcessor):
    """
    Processor for Site Access sections.
    
    Uses EXACT same logic as reports.py with zero changes.
    """
    
    def get_section_name(self) -> str:
        return "site-access"
    
    def get_section_title(self) -> str:
        return "Site Access"
    
    def process_section(self, section: Section) -> List[Flowable]:
        """
        Process Site Access section using EXACT same logic as reports.py.
        
        Returns:
            List containing a single KeepTogether flowable (like legacy)
        """
        logger.info("=== SITE ACCESS PROCESSOR - EXACT LEGACY LOGIC ===")
        
        # Check if site access data exists (EXACT same as reports.py)
        if not section.siteAccessData:
            logger.warning("No site access data provided")
            return []
        
        # Create site access content (EXACT same as reports.py)
        site_access_content = []
        access_data = section.siteAccessData
        
        # Add numbered section title with bookmark attachment (EXACT same as Executive Summary/County Sentiment)
        section_number = self.start_section()
        
        # Create section title paragraph and attach bookmark information (EXACT same as other processors)
        section_title = Paragraph(f"{section_number}. Site Access", self.styles['SectionTitle'])
        section_title._bookmark_key = "section_site_access"
        section_title._bookmark_type = "section"
        site_access_content.append(section_title)
        
        # Add description (EXACT same as reports.py)
        description = ("This analysis provides critical infrastructure accessibility information for the project site. "
                      "It identifies the nearest transportation hubs including roads for equipment delivery, "
                      "airports for personnel and urgent material transport, and ports for large-scale equipment shipping. "
                      "Understanding these access points is essential for project logistics planning, cost estimation, "
                      "and construction scheduling. The specific access points and their distances are illustrated in the table below.")
        site_access_content.append(Paragraph(description, self.styles['DefinitionParagraph']))
        site_access_content.append(Spacer(1, 0.2*inch))
        
        # Define table styles (EXACT same as reports.py)
        header_style = ParagraphStyle(
            'HeaderStyle',
            parent=self.styles['Normal'],
            fontSize=10.5,
            leading=12,
            fontName='AvenirNext-Bold',
            alignment=TA_CENTER,
            textColor=colors.white
        )
        
        data_style = ParagraphStyle(
            'DataStyle',
            parent=self.styles['Normal'],
            fontName='AvenirNext-Roman',
            fontSize=9,
            leading=11,
            alignment=TA_JUSTIFY
        )
        
        # Build table data with headers (EXACT same as reports.py)
        headers = [Paragraph(h, header_style) for h in ["Type", "Name", "Distance", "Travel Time"]]
        table_data = [headers]
        
        # Add road data (EXACT same logic as reports.py)
        road_distance = access_data.nearestRoad.get("distance (miles)", "N/A")
        if isinstance(road_distance, (int, float)):
            if road_distance == 0:
                road_distance_str = "-"
            else:
                road_distance_str = f"{road_distance:.1f} miles"
        else:
            road_distance_str = "-" if road_distance in ["N/A", "unavailable"] else str(road_distance)
        
        road_name = access_data.nearestRoad.get("name", "N/A")
        road_name_display = "-" if road_name in ["N/A", "unavailable"] else road_name
        
        road_travel_time = access_data.nearestRoad.get("travelTime", "N/A")
        road_travel_time_display = "-" if road_travel_time in ["N/A", "unavailable"] else road_travel_time
        
        table_data.append([
            Paragraph("Road", data_style),
            Paragraph(road_name_display, data_style),
            Paragraph(road_distance_str, data_style),
            Paragraph(road_travel_time_display, data_style)
        ])
        
        # Add airport data (EXACT same logic as reports.py)
        airport_distance = access_data.nearestAirport.get("distance (miles)", "N/A")
        if isinstance(airport_distance, (int, float)):
            if airport_distance == 0:
                airport_distance_str = "-"
            else:
                airport_distance_str = f"{airport_distance:.1f} miles"
        else:
            airport_distance_str = "-" if airport_distance in ["N/A", "unavailable"] else str(airport_distance)
        
        airport_name = access_data.nearestAirport.get("name", "N/A")
        airport_address = access_data.nearestAirport.get("address", "")
        
        # Handle unavailable airport data (EXACT same logic as reports.py)
        airport_name_unavailable = airport_name in ["N/A", "unavailable", "-"]
        airport_address_unavailable = airport_address in ["N/A", "unavailable", "-", ""]
        
        if airport_name_unavailable and airport_address_unavailable:
            airport_full_name = "-"
        elif airport_name_unavailable:
            airport_full_name = airport_address
        elif airport_address_unavailable:
            airport_full_name = airport_name
        else:
            airport_full_name = f"{airport_name}<br/>{airport_address}"
        
        airport_travel_time = access_data.nearestAirport.get("travelTime", "N/A")
        airport_travel_time_display = "-" if airport_travel_time in ["N/A", "unavailable"] else airport_travel_time
        
        table_data.append([
            Paragraph("Airport", data_style),
            Paragraph(airport_full_name, data_style),
            Paragraph(airport_distance_str, data_style),
            Paragraph(airport_travel_time_display, data_style)
        ])
        
        # Add port data. Keep the previous port display even when travel time is
        # unavailable and the payload uses vicinity / distance_miles keys.
        port_entry = access_data.nearestPort or {}
        port_distance = port_entry.get("distance (miles)")
        if port_distance is None:
            port_distance = port_entry.get("distance_miles", "N/A")
        if isinstance(port_distance, (int, float)):
            if port_distance == 0:
                port_distance_str = "-"
            else:
                port_distance_str = f"{port_distance:.1f} miles"
        else:
            port_distance_str = "-" if port_distance in ["N/A", "NA", "unavailable"] else str(port_distance)
        
        port_name = port_entry.get("name") or port_entry.get("port") or "N/A"
        port_address = port_entry.get("address") or port_entry.get("vicinity") or ""
        
        port_name_unavailable = port_name in ["N/A", "NA", "unavailable", "-"]
        port_address_unavailable = port_address in ["N/A", "NA", "unavailable", "-", ""]
        
        if port_name_unavailable and port_address_unavailable:
            port_full_name = "-"
        elif port_name_unavailable:
            port_full_name = port_address
        elif port_address_unavailable:
            port_full_name = port_name
        else:
            port_full_name = f"{port_name}<br/>{port_address}"
        
        port_travel_time = port_entry.get("travelTime") or port_entry.get("travel_time") or "N/A"
        port_travel_time_display = "-" if port_travel_time in ["N/A", "NA", "unavailable"] else port_travel_time
        
        table_data.append([
            Paragraph("Port", data_style),
            Paragraph(port_full_name, data_style),
            Paragraph(port_distance_str, data_style),
            Paragraph(port_travel_time_display, data_style)
        ])
        
        # Create table with column widths (EXACT same as reports.py)
        col_widths = [1*inch, 3*inch, 1.5*inch, 1.5*inch]
        table = Table(table_data, colWidths=col_widths, repeatRows=1)
        
        # Style table (EXACT same as reports.py)
        table.setStyle(TableStyle([
            # Header styling with blue background
            ('BACKGROUND', (0, 0), (-1, 0), HexColor('#0F9ED5')),
            ('TEXTCOLOR', (0, 0), (-1, 0), colors.white),
            ('ALIGN', (0, 0), (-1, 0), 'CENTER'),
            ('FONTNAME', (0, 0), (-1, 0), 'AvenirNext-Bold'),
            ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
            ('TOPPADDING', (0, 0), (-1, -1), 6),
            ('BOTTOMPADDING', (0, 0), (-1, -1), 6),
            # Grid styling with light gray
            ('GRID', (0, 0), (-1, -1), 0.5, HexColor('#BFBFBF')),
            ('LINEBELOW', (0, 0), (-1, 0), 1, HexColor('#BFBFBF')),
        ]))
        
        # Add table with numbered caption for TOC (following the modular pattern)
        table_number = self.state_manager.add_table(
            "site_access", 
            "Site Access Infrastructure", 
            self.get_section_name()
        )
        
        # Create table caption with bookmark information
        table_caption = Paragraph(f"{table_number}: Site Access Infrastructure", self.styles['TableCaption'])
        table_caption._bookmark_key = "table_site_access"
        table_caption._bookmark_type = "table"
        
        # Add caption before table (following modular pattern for LOT integration)
        site_access_content.append(table_caption)
        site_access_content.append(Spacer(1, 0.1*inch))
        site_access_content.append(table)
        site_access_content.append(Spacer(1, 0.2*inch))
        
        logger.info(f"=== SITE ACCESS COMPLETED - {len(site_access_content)} content items ===")
        
        # Return content wrapped in KeepTogether (EXACT same as reports.py)
        return [KeepTogether(site_access_content)]