"""
Constraint Map Analysis PDF Processor

Processes constraint map analysis sections with EXACT same logic as reports.py.
Includes area breakdown tables, setbacks tables, and screenshot handling.
"""

import io
import logging
import os
import re
from typing import List, Optional, Dict
from datetime import datetime
from reportlab.platypus import Flowable, Paragraph, Spacer, Image, Table, TableStyle, KeepTogether, PageBreak
from reportlab.lib.units import inch
from reportlab.lib.enums import TA_CENTER, TA_JUSTIFY, TA_LEFT, TA_RIGHT
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib import colors
from reportlab.lib.colors import HexColor

# Handle both relative and absolute imports
try:
    from .pdf_base_processor import BasePDFProcessor
    from .pdf_numbering_manager import DocumentStateManager
    from .pdf_models import Section, ConstraintMapData, ConstraintAnalysisTableRow
    from .pdf_utils import decode_and_save_image
    from .pdf_constants import TARGET_WIDTH, TARGET_HEIGHT
except ImportError:
    # Fallback for direct execution
    from pdf_base_processor import BasePDFProcessor
    from pdf_numbering_manager import DocumentStateManager
    from pdf_models import Section, ConstraintMapData, ConstraintAnalysisTableRow
    from pdf_utils import decode_and_save_image
    from pdf_constants import TARGET_WIDTH, TARGET_HEIGHT

logger = logging.getLogger(__name__)

class ConstraintMapProcessor(BasePDFProcessor):
    """
    Processor for Constraint Map Analysis sections.
    
    Uses EXACT same logic as reports.py with area breakdown and setbacks tables.
    """
    
    def get_section_name(self) -> str:
        return "constraint-map-analysis"
    
    def get_section_title(self) -> str:
        return "Constraint Map Analysis"
    
    def process_section(self, section: Section) -> List[Flowable]:
        """
        Process Constraint Map Analysis section using EXACT same logic as reports.py.
        
        Returns:
            List containing a single KeepTogether flowable (like legacy)
        """
        logger.info("=== CONSTRAINT MAP PROCESSOR - EXACT LEGACY LOGIC ===")
        
        # Check if constraint map data exists (EXACT same as reports.py)
        if not section.constraintMapData:
            logger.warning("No constraint map data provided")
            return []
        
        # Create constraint content (EXACT same as reports.py)
        constraint_content = []
        constraint_data = section.constraintMapData
        
        # Add numbered section title with bookmark attachment (EXACT same as other processors)
        section_number = self.start_section()
        
        # Create section title paragraph and attach bookmark information
        section_title = Paragraph(f"{section_number}. Constraint Map Analysis", self.styles['SectionTitle'])
        section_title._bookmark_key = "section_constraint_map_analysis"
        section_title._bookmark_type = "section"
        constraint_content.append(section_title)
        
        # Analysis summary (EXACT same as reports.py)
        if constraint_data.analysis_summary:
            constraint_content.append(Paragraph(constraint_data.analysis_summary, self.styles['DefinitionParagraph']))
        else:
            # Default summary if none provided (EXACT same as reports.py)
            default_summary = ("This analysis identifies and quantifies constraints within the project area that may impact development. "
                             "Constraints include environmental features, infrastructure setbacks, and regulatory boundaries. "
                             "The buildable area represents the remaining developable land after accounting for all selected constraints.")
            constraint_content.append(Paragraph(default_summary, self.styles['DefinitionParagraph']))
        
        constraint_content.append(Spacer(1, 0.2*inch))
        
        # Map screenshot (EXACT same as reports.py)
        if section.screenshot:
            img_stream = decode_and_save_image(section.screenshot)
            page_width = letter[0] - 1.5*inch  # Account for margins
            scale_factor = page_width / TARGET_WIDTH
            scaled_height = TARGET_HEIGHT * scale_factor
            
            img = Image(img_stream, width=page_width, height=scaled_height)
            constraint_content.append(img)
            
            # Add figure caption and register in LOF
            figure_number = self.state_manager.add_figure("constraint_map", "Constraint Map Analysis - Buildable Areas and Constraints", self.get_section_name())
            caption = f"{figure_number}: Constraint Map Analysis - Buildable Areas and Constraints"
            figure_caption = Paragraph(caption, self.styles['FigureCaption'])
            figure_caption._bookmark_key = "figure_constraint_map"
            figure_caption._bookmark_type = "figure"
            constraint_content.append(figure_caption)
            constraint_content.append(Spacer(1, 0.2*inch))
        
        # Area Breakdown Table (EXACT same as reports.py)
        constraint_content.append(Paragraph("Area Breakdown", self.styles['RecommendationsTitle']))
        
        # Create header with total area and buildable area summary (EXACT same as reports.py)
        total_area = constraint_data.total_area_acres or 0
        buildable_area = constraint_data.buildable_area_acres or 0
        buildable_percentage = constraint_data.buildable_percentage or 0
        
        summary_text = f"Total Area: {total_area:.2f} acres | Buildable Area: {buildable_area:.2f} acres ({buildable_percentage:.1f}%)"
        constraint_content.append(Paragraph(summary_text, self.styles['DefinitionParagraph']))
        constraint_content.append(Spacer(1, 0.1*inch))
        
        # Create area breakdown table with styles (EXACT same as reports.py)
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
            alignment=TA_RIGHT
        )
        
        left_align_style = ParagraphStyle(
            'LeftAlignStyle',
            parent=data_style,
            alignment=TA_LEFT
        )
        
        # Area breakdown data (EXACT same as reports.py)
        breakdown_headers = [Paragraph(h, header_style) for h in ["Area Type", "Area (acres)", "Percentage"]]
        breakdown_data = [breakdown_headers]
        
        # Add buildable area first (EXACT same as reports.py)
        breakdown_data.append([
            Paragraph("Buildable Area", left_align_style),
            Paragraph(f"{buildable_area:.2f}", data_style),
            Paragraph(f"{buildable_percentage:.1f}%", data_style)
        ])
        
        # Add individual constraint types with areas > 0 (EXACT same as reports.py)
        if constraint_data.constraint_breakdown:
            for constraint in constraint_data.constraint_breakdown:
                if constraint.area_acres > 0:
                    breakdown_data.append([
                        Paragraph(constraint.constraint_type, left_align_style),
                        Paragraph(f"{constraint.area_acres:.2f}", data_style),
                        Paragraph(f"{constraint.percentage_of_total:.1f}%", data_style)
                    ])
        
        breakdown_table = Table(breakdown_data, colWidths=[2.5*inch, 1.5*inch, 1.5*inch], repeatRows=1)
        breakdown_table.setStyle(TableStyle([
            ('BACKGROUND', (0, 0), (-1, 0), HexColor('#0F9ED5')),
            ('TEXTCOLOR', (0, 0), (-1, 0), colors.white),
            ('ALIGN', (0, 0), (-1, 0), 'CENTER'),
            ('ALIGN', (1, 1), (-1, -1), 'RIGHT'),
            ('ALIGN', (0, 1), (0, -1), 'LEFT'),  # Left align area type names
            ('GRID', (0, 0), (-1, -1), 0.5, HexColor('#BFBFBF')),
            ('FONTNAME', (0, 0), (-1, 0), 'AvenirNext-Bold'),
            ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
            ('TOPPADDING', (0, 0), (-1, -1), 6),
            ('BOTTOMPADDING', (0, 0), (-1, -1), 6),
        ]))
        
        # Add table with numbered caption for TOC/LOT
        table_number = self.state_manager.add_table("constraint_area_breakdown", "Area Breakdown", self.get_section_name())
        table_caption = Paragraph(f"{table_number}: Area Breakdown", self.styles['TableCaption'])
        table_caption._bookmark_key = "table_constraint_area_breakdown"
        table_caption._bookmark_type = "table"
        constraint_content.append(table_caption)
        constraint_content.append(Spacer(1, 0.1*inch))
        constraint_content.append(breakdown_table)
        constraint_content.append(Spacer(1, 0.2*inch))

        # Applied Setbacks table (EXACT same as reports.py)
        if constraint_data.setback_distances:
            constraint_content.append(Paragraph("Applied Setbacks", self.styles['RecommendationsTitle']))
            
            setback_headers = [Paragraph(h, header_style) for h in ["Constraint Type", "Setback Distance"]]
            setback_data = [setback_headers]
            
            # Add rows for setbacks that are greater than 0 (EXACT same logic as reports.py)
            for setback_type, distance in constraint_data.setback_distances.items():
                # Only include setbacks that are actually applied (distance > 0)
                if distance and distance > 0:
                    # Format constraint type name for display (matching frontend) - EXACT same as reports.py
                    if setback_type == 'federalWetlands':
                        constraint_name = 'Federal Wetlands'
                    elif setback_type == 'localWetlands':
                        constraint_name = 'Local Wetlands'
                    elif setback_type == 'floodlands':
                        constraint_name = 'Floodlands'
                    elif setback_type == 'waterBodies':
                        constraint_name = 'Water Bodies'
                    elif setback_type == 'buildings':
                        constraint_name = 'Buildings'
                    elif setback_type == 'roads':
                        constraint_name = 'Roads'
                    elif setback_type == 'transmission':
                        constraint_name = 'Transmission'
                    elif setback_type == 'boundary':
                        constraint_name = 'Boundary'
                    else:
                        # Convert camelCase to title case with spaces (EXACT same as reports.py)
                        constraint_name = re.sub(r'([A-Z])', r' \1', setback_type).strip().title()
                    
                    setback_data.append([
                        Paragraph(constraint_name, left_align_style),
                        Paragraph(f"{distance:.0f} ft", data_style)
                    ])
            
            if len(setback_data) > 1:  # Only create table if there are setbacks to show (EXACT same as reports.py)
                setback_table = Table(setback_data, colWidths=[3*inch, 2*inch], repeatRows=1)
                setback_table.setStyle(TableStyle([
                    ('BACKGROUND', (0, 0), (-1, 0), HexColor('#0F9ED5')),
                    ('TEXTCOLOR', (0, 0), (-1, 0), colors.white),
                    ('ALIGN', (0, 0), (-1, 0), 'CENTER'),
                    ('ALIGN', (1, 1), (1, -1), 'CENTER'),  # Center align setback distances
                    ('ALIGN', (0, 1), (0, -1), 'LEFT'),    # Left align constraint type names
                    ('GRID', (0, 0), (-1, -1), 0.5, HexColor('#BFBFBF')),
                    ('FONTNAME', (0, 0), (-1, 0), 'AvenirNext-Bold'),
                    ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
                    ('TOPPADDING', (0, 0), (-1, -1), 6),
                    ('BOTTOMPADDING', (0, 0), (-1, -1), 6),
                ]))
                
                # Add table with numbered caption for TOC/LOT
                setback_table_number = self.state_manager.add_table("constraint_setbacks", "Applied Setbacks", self.get_section_name())
                setback_table_caption = Paragraph(f"{setback_table_number}: Applied Setbacks", self.styles['TableCaption'])
                setback_table_caption._bookmark_key = "table_constraint_setbacks"
                setback_table_caption._bookmark_type = "table"
                constraint_content.append(setback_table_caption)
                constraint_content.append(Spacer(1, 0.1*inch))
                constraint_content.append(setback_table)
                constraint_content.append(Spacer(1, 0.2*inch))
        
        # Generation metadata (EXACT same as reports.py)
        if constraint_data.generated_at:
            try:
                gen_time = datetime.fromisoformat(constraint_data.generated_at.replace('Z', '+00:00'))
                time_text = f"Analysis generated: {gen_time.strftime('%B %d, %Y at %I:%M %p UTC')}"
                constraint_content.append(Paragraph(time_text, self.styles['DefinitionParagraph']))
            except:
                constraint_content.append(Paragraph(f"Analysis generated: {constraint_data.generated_at}", self.styles['DefinitionParagraph']))
        
        logger.info(f"=== CONSTRAINT MAP COMPLETED - {len(constraint_content)} content items ===")
        
        # Return content wrapped in KeepTogether (EXACT same as reports.py)
        return [KeepTogether(constraint_content)] 