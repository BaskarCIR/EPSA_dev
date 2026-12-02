"""
Solar Resource Assessment PDF Processor

Processes solar resource assessment sections with EXACT same logic as reports.py.
Includes photovoltaic potential evaluation with GHI analysis, location data, and monthly irradiance charts.
"""

import io
import logging
import os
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
    from .pdf_models import Section, SolarResourceData
    from .pdf_utils import generate_solar_ghi_chart
except ImportError:
    # Fallback for direct execution
    from pdf_base_processor import BasePDFProcessor
    from pdf_numbering_manager import DocumentStateManager
    from pdf_models import Section, SolarResourceData
    from pdf_utils import generate_solar_ghi_chart

logger = logging.getLogger(__name__)

class SolarResourceProcessor(BasePDFProcessor):
    """
    Processor for Solar Resource Assessment sections.
    
    Uses EXACT same logic as reports.py with zero changes.
    """
    
    def get_section_name(self) -> str:
        return "solar-resource"
    
    def get_section_title(self) -> str:
        return "Solar Resource Assessment"
    
    def process_section(self, section: Section) -> List[Flowable]:
        """
        Process Solar Resource Assessment section using EXACT same logic as reports.py.
        
        Returns:
            List containing a single KeepTogether flowable (like legacy)
        """
        logger.info("=== SOLAR RESOURCE PROCESSOR - EXACT LEGACY LOGIC ===")
        
        # Check if solar resource data exists (EXACT same as reports.py)
        if not section.solarResourceData:
            logger.warning("No solar resource data provided")
            return []
        
        # Create solar resource content (EXACT same as reports.py)
        solar_content = []
        
        # Add numbered section title with bookmark attachment (EXACT same as other processors)
        section_number = self.start_section()
        
        # Create section title paragraph and attach bookmark information (EXACT same as other processors)
        section_title = Paragraph(f"{section_number}. Solar Resource Assessment", self.styles['SectionTitle'])
        section_title._bookmark_key = "section_solar_resource_assessment"
        section_title._bookmark_type = "section"
        solar_content.append(section_title)
        
        # Add summary paragraph (EXACT same as reports.py)
        summary_text = f"""This solar resource assessment evaluates the photovoltaic potential at the project location using data from the {section.solarResourceData.data_source}. The analysis provides Global Horizontal Irradiance (GHI) values which represent the total solar radiation received on a horizontal surface and serve as a key indicator for solar development opportunities."""
        solar_content.append(Paragraph(summary_text, self.styles['DefinitionParagraph']))
        solar_content.append(Spacer(1, 0.2*inch))
        
        # Add SRA static map image (EXACT same as reports.py)
        sra_image_path = os.path.join(os.path.dirname(__file__), '..', '..', '..', '..', 'static', 'images', 'SRA.png')
        
        # Debug: Log the path being used
        resolved_path = os.path.abspath(sra_image_path)
        logger.info(f"Looking for SRA image at: {resolved_path}")
        logger.info(f"File exists: {os.path.exists(sra_image_path)}")
        
        if os.path.exists(sra_image_path):
            page_width = letter[0] - 1.5*inch  # Account for margins
            sra_img = Image(sra_image_path, width=page_width, height=page_width * 0.6)  # Maintain aspect ratio
            solar_content.append(sra_img)
            
            # Add figure caption (EXACT same as reports.py - no automatic numbering)
            sra_caption = "Figure: United States Solar Resource Map - Annual Global Horizontal Irradiance"
            solar_content.append(Paragraph(sra_caption, self.styles['FigureCaption']))
            solar_content.append(Spacer(1, 0.2*inch))
        else:
            logger.warning(f"SRA image not found at path: {resolved_path}")
            # Add placeholder text when image is not found
            placeholder_text = "United States Solar Resource Map - Image not available"
            solar_content.append(Paragraph(placeholder_text, self.styles['DefinitionParagraph']))
            solar_content.append(Spacer(1, 0.2*inch))
        
        # Get data references (EXACT same as reports.py)
        location_info = section.solarResourceData.location_info
        solar_data = section.solarResourceData.solar_data
        
        # Create styles for tables (EXACT same as reports.py with AvenirNext fonts)
        header_style = ParagraphStyle(
            'HeaderStyle',
            parent=self.styles['Normal'],
            fontSize=10.5,
            leading=12,
            fontName='AvenirNext-Bold',  # Explicit AvenirNext font
            alignment=TA_CENTER,
            textColor=colors.white
        )
        
        data_style = ParagraphStyle(
            'DataStyle',
            parent=self.styles['Normal'],
            fontName='AvenirNext-Roman',  # Explicit AvenirNext font
            fontSize=9,
            leading=11,
            alignment=TA_LEFT
        )
        
        # Location information (EXACT same as reports.py)
        solar_content.append(Paragraph("Location Information", self.styles['RecommendationsTitle']))
        location_data = [
            [Paragraph("Property", header_style), Paragraph("Value", header_style)],
            [Paragraph("Latitude", data_style), Paragraph(f"{location_info.get('latitude', 'N/A'):.4f}°", data_style)],
            [Paragraph("Longitude", data_style), Paragraph(f"{location_info.get('longitude', 'N/A'):.4f}°", data_style)],
            [Paragraph("Elevation", data_style), Paragraph(f"{location_info.get('elevation', 'N/A')} m", data_style)],
            [Paragraph("Timezone", data_style), Paragraph(str(location_info.get('timezone', 'N/A')), data_style)],
            [Paragraph("Data Source", data_style), Paragraph(str(location_info.get('weather_data_source', 'N/A')), data_style)]
        ]
        
        location_table = Table(location_data, colWidths=[2*inch, 3*inch])
        location_table.setStyle(TableStyle([
            ('BACKGROUND', (0, 0), (-1, 0), HexColor('#0F9ED5')),
            ('TEXTCOLOR', (0, 0), (-1, 0), colors.white),
            ('FONTNAME', (0, 0), (-1, 0), 'AvenirNext-Bold'),
            ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
            ('TOPPADDING', (0, 0), (-1, -1), 6),
            ('BOTTOMPADDING', (0, 0), (-1, -1), 6),
            ('GRID', (0, 0), (-1, -1), 0.5, HexColor('#BFBFBF')),
            ('LINEBELOW', (0, 0), (-1, 0), 1, HexColor('#BFBFBF')),
        ]))
        
        # Add table directly (EXACT same as reports.py - no table captions)
        solar_content.append(location_table)
        # No Spacer before PageBreakIfNotEmpty (location table may end the page)
        solar_content.append(PageBreakIfNotEmpty())
        
        # Solar resource summary (EXACT same as reports.py)
        solar_content.append(Paragraph("Solar Resource Summary", self.styles['RecommendationsTitle']))
        summary_data = [
            [Paragraph("Metric", header_style), Paragraph("Value", header_style)],
            [Paragraph("Annual GHI", data_style), Paragraph(f"{section.solarResourceData.annual_ghi:.1f} kWh/m²", data_style)],
            [Paragraph("Average Daily GHI", data_style), Paragraph(f"{section.solarResourceData.annual_ghi/365:.2f} kWh/m²/day", data_style)],
            [Paragraph("Data Station Distance", data_style), Paragraph(f"{solar_data.get('station_distance_km', 'N/A')} km", data_style)]
        ]
        
        summary_table = Table(summary_data, colWidths=[2*inch, 3*inch])
        summary_table.setStyle(TableStyle([
            ('BACKGROUND', (0, 0), (-1, 0), HexColor('#0F9ED5')),
            ('TEXTCOLOR', (0, 0), (-1, 0), colors.white),
            ('FONTNAME', (0, 0), (-1, 0), 'AvenirNext-Bold'),
            ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
            ('TOPPADDING', (0, 0), (-1, -1), 6),
            ('BOTTOMPADDING', (0, 0), (-1, -1), 6),
            ('GRID', (0, 0), (-1, -1), 0.5, HexColor('#BFBFBF')),
            ('LINEBELOW', (0, 0), (-1, 0), 1, HexColor('#BFBFBF')),
        ]))
        
        # Add table directly (EXACT same as reports.py - no table captions)
        solar_content.append(summary_table)
        solar_content.append(Spacer(1, 0.3*inch))
        
        # Generate monthly GHI chart (EXACT same as reports.py)
        solar_content.append(Paragraph("Monthly Global Horizontal Irradiance", self.styles['RecommendationsTitle']))
        
        monthly_ghi = section.solarResourceData.monthly_ghi
        
        # Generate the specialized solar GHI chart with AvenirNext fonts and no grid lines
        chart_buffer = self._generate_solar_ghi_chart_with_avenir(monthly_ghi, "Global Horizontal Irradiance kWh/m²")
        
        # Add chart to PDF (EXACT same as reports.py)
        page_width = letter[0] - 1.5*inch  # Account for margins
        chart_img = Image(chart_buffer, width=page_width, height=4*inch)
        solar_content.append(chart_img)
        
        # Add figure caption (EXACT same as reports.py - no automatic numbering)
        chart_caption = "Figure 2: Solar Radiation Map and GHI of Location"
        solar_content.append(Paragraph(chart_caption, self.styles['FigureCaption']))
        solar_content.append(Spacer(1, 0.1*inch))
        
        logger.info(f"=== SOLAR RESOURCE COMPLETED - {len(solar_content)} content items ===")
        
        # Return content wrapped in KeepTogether (EXACT same as reports.py)
        return [KeepTogether(solar_content)]
    
    def _generate_solar_ghi_chart_with_avenir(self, monthly_ghi: List[float], title: str) -> io.BytesIO:
        """
        Generate a solar GHI chart EXACTLY like reports.py but with AvenirNext fonts and no grid lines.
        
        Args:
            monthly_ghi: List of 12 monthly GHI values
            title: Chart title
            
        Returns:
            BytesIO buffer containing the chart image
        """
        try:
            import matplotlib.pyplot as plt
            import matplotlib.font_manager as fm
            
            # Try to use AvenirNext font, fallback to system default if not available
            try:
                plt.rcParams['font.family'] = 'Avenir Next'
            except:
                try:
                    plt.rcParams['font.family'] = 'AvenirNext'
                except:
                    logger.warning("AvenirNext font not found, using default font")
            
            # Set up the figure with white background (EXACT same as reports.py)
            plt.style.use('seaborn-v0_8-whitegrid')
            
            # Create figure with proper size for PDF embedding (EXACT same as reports.py)
            fig, ax = plt.subplots(figsize=(12, 8), facecolor='white')
            ax.set_facecolor('white')
            
            # Month labels and data (EXACT same as reports.py)
            months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
            
            # Create vertical bar chart with cyan color (EXACT same as reports.py)
            bars = ax.bar(months, monthly_ghi, color='#00BFFF', alpha=0.9, width=0.7)
            
            # Add value labels on top of each bar (EXACT same as reports.py)
            for bar, value in zip(bars, monthly_ghi):
                height = bar.get_height()
                ax.text(bar.get_x() + bar.get_width()/2., height + max(monthly_ghi) * 0.01,
                        f'{value:.1f}', ha='center', va='bottom', 
                        fontweight='bold', fontsize=11, color='black')
            
            # Customize the chart (EXACT same as reports.py)
            ax.set_title(title, fontsize=16, fontweight='bold', color='black', pad=20)
            ax.set_ylabel('kWh/m²', fontsize=12, fontweight='bold', color='black')
            
            # Remove grid lines as requested (different from reports.py)
            ax.grid(False)
            
            # Customize spines for professional look (EXACT same as reports.py)
            ax.spines['top'].set_visible(False)
            ax.spines['right'].set_visible(False)
            ax.spines['left'].set_linewidth(0.8)
            ax.spines['bottom'].set_linewidth(0.8)
            ax.spines['left'].set_color('#333333')
            ax.spines['bottom'].set_color('#333333')
            
            # Customize tick parameters (EXACT same as reports.py)
            ax.tick_params(axis='x', colors='black', labelsize=10)
            ax.tick_params(axis='y', colors='black', labelsize=10)
            
            # Set y-axis to start from 0 and add some padding at the top (EXACT same as reports.py)
            ax.set_ylim(0, max(monthly_ghi) * 1.15)
            
            # Add y-axis labels for better readability (EXACT same as reports.py)
            ax.yaxis.set_major_locator(plt.MaxNLocator(6))
            
            # Adjust layout (EXACT same as reports.py)
            plt.tight_layout(pad=2.0)
            
            # Save with high quality for PDF (EXACT same as reports.py)
            buffer = io.BytesIO()
            plt.savefig(buffer, format='png', dpi=300, bbox_inches='tight', 
                        facecolor='white', edgecolor='none', pad_inches=0.2)
            buffer.seek(0)
            plt.close(fig)
            
            return buffer
            
        except Exception as e:
            logger.error(f"Error generating solar GHI chart: {str(e)}")
            plt.close()
            return None 