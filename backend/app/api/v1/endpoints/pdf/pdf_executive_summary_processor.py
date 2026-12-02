"""
Executive Summary PDF Processor

Uses the EXACT executive summary processing logic from reports.py
with automatic numbering integration.
"""

import io
import logging
from typing import Any, Dict, List, Optional
from reportlab.platypus import Flowable, Paragraph, Spacer, Image, Table, TableStyle, KeepTogether
from reportlab.lib.units import inch
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.enums import TA_CENTER, TA_JUSTIFY
from reportlab.lib import colors
from reportlab.lib.colors import HexColor

# Handle both relative and absolute imports
try:
    from .pdf_base_processor import BasePDFProcessor
    from .pdf_numbering_manager import DocumentStateManager
    from .pdf_models import Section
    from .pdf_constants import TARGET_WIDTH, TARGET_HEIGHT
    from .pdf_utils import decode_and_save_image, generate_power_generation_treemap_plotly
except ImportError:
    from pdf_base_processor import BasePDFProcessor
    from pdf_numbering_manager import DocumentStateManager
    from pdf_models import Section
    from pdf_constants import TARGET_WIDTH, TARGET_HEIGHT
    from pdf_utils import decode_and_save_image, generate_power_generation_treemap_plotly

logger = logging.getLogger(__name__)


class _ShrinkToFitImage(Image):
    """An image that shrinks, down to `min_scale`, to fit the rest of the page with `reserve`
    left for its caption, so it fills the page instead of leaving a gap and moving on."""

    def __init__(self, stream, width: float, height: float, min_scale: float = 0.6, reserve: float = 0.35 * inch):
        super().__init__(stream, width=width, height=height)
        self._full_size = (width, height)
        self._min_scale = min_scale
        self._reserve = reserve

    def wrap(self, availWidth, availHeight):
        width, height = self._full_size
        scale = min(1.0, (availHeight - self._reserve) / height)
        if scale < self._min_scale:
            scale = 1.0  # too small to be legible here: move to the next page at full size
        self.drawWidth, self.drawHeight = width * scale, height * scale
        return super().wrap(availWidth, availHeight)


class ExecutiveSummaryProcessor(BasePDFProcessor):
    """
    Processor for Executive Summary sections using EXACT logic from reports.py.
    
    This processor replicates the precise content generation logic from the original
    reports.py file while integrating with the automatic numbering system.
    """
    
    def __init__(self, state_manager: DocumentStateManager, styles: Dict[str, Any]):
        super().__init__(state_manager, styles)
    
    def get_section_name(self) -> str:
        """Return the standardized section name."""
        return "Executive Summary"
    
    def get_section_title(self) -> str:
        """Return the display title for this section."""
        return "Executive Summary"
    
    def _project_overview_flowables(self, insights: Optional[dict]) -> List[Flowable]:
        """Claude-written Project Overview, as the manual DDRs open."""
        if not isinstance(insights, dict) or not insights.get("project_overview"):
            return []
        from app.services.ai_report_writer import to_pdf_bold

        out: List[Flowable] = [Paragraph("Project Overview", self.styles['RecommendationsTitle'])]
        # Converted at generation (project_overview_pdf); older reports convert here.
        paragraphs = insights.get("project_overview_pdf") or [to_pdf_bold(p) for p in insights["project_overview"]]
        for paragraph in paragraphs:
            out.append(Paragraph(paragraph, self.styles['DefinitionParagraph']))
        out.append(Spacer(1, 0.1*inch))
        return out

    def process_section(self, section: Section, ai_insights: Optional[dict] = None) -> List[Flowable]:
        """
        Process executive summary section using EXACT reports.py logic with automatic numbering.
        
        This method replicates the exact content generation sequence from reports.py.
        """
        if not section.executiveSummaryData:
            logger.warning("No executive summary data provided")
            return []
        
        self.clear_content()
        exec_data = section.executiveSummaryData
        
        # Add numbered section title: "1. Executive Summary" with bookmark attachment
        section_number = self.start_section()
        
        # Create section title paragraph and attach bookmark information
        section_title = Paragraph(f"{section_number}. Executive Summary", self.styles['SectionTitle'])
        section_title._bookmark_key = "section_executive_summary"
        section_title._bookmark_type = "section"
        self.content.append(section_title)
        
        # Project overview first (when generated); the state overview and the rest follow unchanged.
        self.content.extend(self._project_overview_flowables(ai_insights))

        # Add state overview (EXACT same logic as reports.py)
        self.content.append(Paragraph(f"State Overview - {exec_data.state_code}", self.styles['RecommendationsTitle']))
        self.content.append(Paragraph(exec_data.overview, self.styles['DefinitionParagraph']))
        self.content.append(Spacer(1, 0.1*inch))
        
        # Add site location map screenshot if available (EXACT same logic as reports.py)
        if section.screenshot:
            img_stream = decode_and_save_image(section.screenshot)
            page_width = letter[0] - 1.5*inch  # Account for margins
            scale_factor = page_width / TARGET_WIDTH
            scaled_height = TARGET_HEIGHT * scale_factor
            
            img = _ShrinkToFitImage(img_stream, width=page_width, height=scaled_height)
            self.content.append(img)
            
            # Add figure caption (EXACT same as reports.py - with numbering)
            figure_number = self.state_manager.add_figure(
                "site_location_map", 
                f"Site Location Map - {exec_data.state_code}", 
                self.get_section_name()
            )
            caption = f"{figure_number}: Site Location Map - {exec_data.state_code}"
            
            # Create figure caption and attach bookmark information for TOC
            figure_caption = Paragraph(caption, self.styles['FigureCaption'])
            figure_caption._bookmark_key = "figure_site_location_map"
            figure_caption._bookmark_type = "figure"
            
            self.content.append(figure_caption)
            self.content.append(Spacer(1, 0.1*inch))
        
        # Add quick facts (EXACT same logic as reports.py)
        self.content.append(Paragraph("Quick Facts", self.styles['RecommendationsTitle']))
        for fact in exec_data.quick_facts:
            self.content.append(Paragraph(f"• {fact}", self.styles['RecommendationItem']))
        self.content.append(Spacer(1, 0.1*inch))
        
        # Add energy indicators table (EXACT same logic as reports.py)
        if exec_data.energy_indicators:
            self.content.append(Paragraph("Energy Indicators", self.styles['RecommendationsTitle']))
            
            # Add summary description (EXACT same as reports.py)
            summary_text = ("This comprehensive analysis presents key demographic, economic, and climate indicators for the project location. "
                          "These indicators provide essential baseline data for understanding the local context, including population demographics, "
                          "economic activity levels, and climate conditions that may impact project development. The metrics include state rankings "
                          "and comparative data to contextualize the project's operating environment. The detailed indicators and their respective "
                          "values are illustrated in the table below.")
            self.content.append(Paragraph(summary_text, self.styles['DefinitionParagraph']))
            self.content.append(Spacer(1, 0.075*inch))
            
            # EXACT table styling from reports.py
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
            
            # Build table data with section-based styling (EXACT same logic from reports.py)
            table_data = []
            table_styles = []
            
            if exec_data.energy_indicators:
                # Check if first row is a section header (contains "Demography", "Economy", "Climate")
                first_row = exec_data.energy_indicators[0] if exec_data.energy_indicators else []
                is_first_row_section_header = (first_row and len(first_row) > 0 and 
                                             first_row[0] in ['Demography', 'Economy', 'Climate'])
                
                # If first row is section header, don't add regular headers
                data_rows = exec_data.energy_indicators if is_first_row_section_header else exec_data.energy_indicators[1:]
                
                # Process all rows (EXACT same logic from reports.py)
                for row_index, row in enumerate(data_rows):
                    # Check if this row is a section header
                    is_section_header = (row and len(row) > 0 and 
                                       row[0] in ['Demography', 'Economy', 'Climate'])
                    
                    if is_section_header:
                        # Style for section headers (blue background)
                        section_style = ParagraphStyle(
                            'SectionHeaderStyle',
                            parent=self.styles['Normal'],
                            fontSize=10.5,
                            leading=12,
                            fontName='AvenirNext-Bold',
                            alignment=TA_CENTER,
                            textColor=colors.white
                        )
                        table_data.append([Paragraph(str(cell), section_style) for cell in row])
                        
                        # Add styling for this row
                        table_styles.extend([
                            ('BACKGROUND', (0, row_index), (-1, row_index), HexColor('#0F9ED5')),
                            ('TEXTCOLOR', (0, row_index), (-1, row_index), colors.white),
                            ('FONTNAME', (0, row_index), (-1, row_index), 'AvenirNext-Bold'),
                            ('ALIGN', (0, row_index), (-1, row_index), 'CENTER'),
                        ])
                    else:
                        # Regular data row
                        table_data.append([Paragraph(str(cell), data_style) for cell in row])
                
                # Create table (EXACT same logic from reports.py)
                col_widths = [2*inch, 2*inch, 2*inch, 1.5*inch] if len(data_rows[0]) >= 4 else [1.5*inch] * len(data_rows[0])
                table = Table(table_data, colWidths=col_widths)
                
                # Apply base table styling (EXACT same from reports.py)
                base_styles = [
                    ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
                    ('TOPPADDING', (0, 0), (-1, -1), 6),
                    ('BOTTOMPADDING', (0, 0), (-1, -1), 6),
                    ('GRID', (0, 0), (-1, -1), 0.5, HexColor('#BFBFBF')),
                ]
                
                # Combine base styles with section-specific styles
                all_styles = base_styles + table_styles
                table.setStyle(TableStyle(all_styles))
                
                # Add numbered table for TOC but don't show numbering in caption
                table_number = self.state_manager.add_table(
                    "energy_indicators", 
                    "Energy Indicators", 
                    self.get_section_name()
                )
                
                # Create hidden table caption for TOC only - add to content for afterFlowable processing
                table_caption = Paragraph(f"{table_number}: Energy Indicators", self.styles['TableCaption'])
                table_caption._bookmark_key = "table_energy_indicators"
                table_caption._bookmark_type = "table"
                # Add as invisible spacer with bookmark for TOC registration
                self.content.append(Spacer(1, 0))  # Zero height spacer 
                self.content.append(table_caption)  # Caption for TOC (will be processed by afterFlowable)
                self.content.append(Spacer(1, 0))  # Zero height spacer
                
                self.content.append(table)
                self.content.append(Spacer(1, 0.2*inch))
        
        # Add power mix chart (EXACT same logic as reports.py)
        if exec_data.power_mix:
            # Create chart section that stays together
            chart_section = []
            chart_section.append(Spacer(1, 0.075*inch))
            chart_section.append(Paragraph("Power Generation Mix", self.styles['RecommendationsTitle']))
            
            # Generate treemap chart (EXACT same logic from reports.py)
            power_chart_buffer = generate_power_generation_treemap_plotly(exec_data.power_mix, "")
            if power_chart_buffer:
                page_width = letter[0] - 1.5*inch  # Available width
                # Optimal chart size for treemap chart
                chart_width = page_width * 0.98
                chart_height = chart_width * 0.65  # Better aspect ratio for treemap
                
                chart_img = Image(power_chart_buffer, width=chart_width, height=chart_height)
                chart_section.append(chart_img)
                chart_section.append(Spacer(1, 0.05*inch))
                
                # Add figure caption (EXACT same as reports.py - with numbering)
                # Add numbered figure for TOC
                figure_number = self.state_manager.add_figure(
                    "power_generation_mix", 
                    "Power Generation Sources - Top Contributors by Capacity", 
                    self.get_section_name()
                )
                figure_caption_text = f"{figure_number}: Power Generation Sources - Top Contributors by Capacity"
                figure_caption = Paragraph(figure_caption_text, self.styles['FigureCaption'])
                figure_caption._bookmark_key = "figure_power_generation_mix"
                figure_caption._bookmark_type = "figure"
                
                chart_section.append(figure_caption)
            else:
                # Fallback to text if chart generation fails (EXACT same from reports.py)
                total_capacity = sum(exec_data.power_mix.values())
                for power_type, capacity in exec_data.power_mix.items():
                    percentage = (capacity / total_capacity * 100) if total_capacity > 0 else 0
                    chart_section.append(Paragraph(f"• {power_type}: {capacity:.1f} MW ({percentage:.1f}%)", self.styles['RecommendationItem']))
            
            chart_section.append(Spacer(1, 0.125*inch))
            
            # Keep chart section together
            self.content.append(KeepTogether(chart_section))

        # Add operational capacity (EXACT same logic as reports.py)
        self.content.append(Spacer(1, 0.1*inch))
        self.content.append(Paragraph("<b>Operational Capacity</b>", self.styles['RecommendationsTitle']))
        self.content.append(Spacer(1, 0.05*inch))

        # Add operational capacity chart (EXACT same logic from reports.py)
        if exec_data.operational_capacity:
            op_cap = exec_data.operational_capacity
            # Extract values (EXACT same keys as reports.py)
            conventional_capacity = op_cap.get("Installed Conventional and Non-Conventional Power Capacity(in MW)", 0)
            solar_wind_capacity = op_cap.get("Installed Power Capacity(Solar & Wind) (in MW)", 0)

            # Use ParagraphStyle to match energy indicators table exactly
            header_style = ParagraphStyle('HeaderStyle',
                parent=self.styles['Normal'],
                fontSize=10.5,
                leading=12,
                fontName='AvenirNext-Bold',
                alignment=TA_CENTER,
                textColor=colors.white
            )
            data_style = ParagraphStyle('DataStyle',
                parent=self.styles['Normal'],
                fontName='AvenirNext-Roman',
                fontSize=9,
                leading=11,
                alignment=TA_JUSTIFY
            )

            table_data = [
                [
                    Paragraph("Capacity Type", header_style),
                    Paragraph("Installed Capacity (MW)", header_style)
                ],
                [
                    Paragraph("Installed Conventional and Non-Conventional Power Capacity", data_style),
                    Paragraph(f"{conventional_capacity:,.1f}", data_style)
                ],
                [
                    Paragraph("Installed Power Capacity (Solar & Wind)", data_style),
                    Paragraph(f"{solar_wind_capacity:,.1f}", data_style)
                ]
            ]

            table = Table(table_data, colWidths=[4*inch, 2*inch])
            # Apply base table styling to match energy indicators table exactly
            base_styles = [
                ('BACKGROUND', (0, 0), (-1, 0), colors.HexColor("#29ABE2")),
                ('TEXTCOLOR', (0, 0), (-1, 0), colors.white),
                ('ALIGN', (0, 0), (-1, -1), 'CENTER'),
                ('FONTNAME', (0, 0), (-1, 0), 'AvenirNext-Bold'),
                ('FONTSIZE', (0, 0), (-1, 0), 10.5),
                ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
                ('TOPPADDING', (0, 0), (-1, -1), 6),
                ('BOTTOMPADDING', (0, 0), (-1, -1), 6),
                ('GRID', (0, 0), (-1, -1), 0.5, colors.HexColor("#BFBFBF")),
            ]
            table.setStyle(TableStyle(base_styles))

            # Add numbered table for TOC
            table_number = self.state_manager.add_table(
                "operational_capacity", 
                "Operational Capacity", 
                self.get_section_name()
            )
            
            # Create hidden table caption for TOC only - add to content for afterFlowable processing
            table_caption = Paragraph(f"{table_number}: Operational Capacity", self.styles['TableCaption'])
            table_caption._bookmark_key = "table_operational_capacity"
            table_caption._bookmark_type = "table"
            # Add as invisible spacer with bookmark for TOC registration
            self.content.append(Spacer(1, 0))  # Zero height spacer 
            self.content.append(table_caption)  # Caption for TOC (will be processed by afterFlowable)
            self.content.append(Spacer(1, 0))  # Zero height spacer

            self.content.append(table)
            self.content.append(Spacer(1, 0.1*inch))

        logger.info(f"Executive summary processed with {len(self.content)} flowables using EXACT reports.py logic")
        return self.content 