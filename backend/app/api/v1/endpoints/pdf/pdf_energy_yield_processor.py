"""
Energy Yield Analysis PDF Processor

Processes energy yield analysis sections with EXACT same logic as reports.py.
Includes numbered subsections for Annual Energy Production Summary, Monthly Energy Production, and Monthly Production Details.
"""

import io
import logging
import os
from typing import List, Optional, Dict, Any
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
    from .pdf_models import Section, EnergyYieldData
    from .pdf_utils import generate_energy_production_chart
except ImportError:
    # Fallback for direct execution
    from pdf_base_processor import BasePDFProcessor
    from pdf_numbering_manager import DocumentStateManager
    from pdf_models import Section, EnergyYieldData
    from pdf_utils import generate_energy_production_chart

logger = logging.getLogger(__name__)

class EnergyYieldProcessor(BasePDFProcessor):
    """
    Processor for Energy Yield Analysis sections.
    
    Uses EXACT same logic as reports.py with numbered subsections.
    """
    
    def __init__(self, state_manager: DocumentStateManager, styles: dict):
        super().__init__(state_manager, styles)
        self.subsection_counter = 0
        
        # Create subsection style (same font as RecommendationsTitle but not bold, same blue color as main headers)
        self.subsection_style = ParagraphStyle(
            'SubsectionTitle',
            parent=self.styles.get('RecommendationsTitle', self.styles['Normal']),
            fontName='AvenirNext-Roman',  # Not bold (explicitly non-bold)
            fontSize=12,
            leading=14,
            textColor=HexColor('#0099CC'),  # Same blue color as main headers
            spaceAfter=6,
            spaceBefore=12
        )
    
    def get_section_name(self) -> str:
        return "energy-yield-analysis"
    
    def get_section_title(self) -> str:
        return "Energy Yield Analysis"
    
    def add_numbered_subsection(self, title: str) -> str:
        """Add a numbered subsection (e.g., 9.1, 9.2, etc.) and register it in TOC"""
        self.subsection_counter += 1
        section_number = self.state_manager.sections[self.get_section_name()].number
        subsection_number = f"{section_number}.{self.subsection_counter}"
        numbered_title = f"{subsection_number} {title}"
        
        # Register subsection in TOC/LOF/LOT system
        from .pdf_numbering_manager import NumberedItem
        bookmark_id = f"subsection_{self.get_section_name()}_{self.subsection_counter}"
        
        subsection_item = NumberedItem(
            number=subsection_number,
            title=title,
            section_context=self.get_section_name(),
            bookmark_id=bookmark_id
        )
        
        # Add to the state manager's tracking
        self.state_manager.all_items.append(subsection_item)
        self.state_manager.bookmarks[bookmark_id] = subsection_item
        
        return numbered_title
    
    def process_section(self, section: Section) -> List[Flowable]:
        """
        Process Energy Yield Analysis section using EXACT same logic as reports.py.
        
        Returns:
            List containing a single KeepTogether flowable (like legacy)
        """
        logger.info("=== ENERGY YIELD PROCESSOR - EXACT LEGACY LOGIC ===")
        
        # Check if energy yield data exists (EXACT same as reports.py)
        if not section.energyYieldData:
            logger.warning("No energy yield data provided")
            return []
        
        # Create energy yield content (EXACT same as reports.py)
        energy_content = []
        energy_data = section.energyYieldData
        
        # Add numbered section title with bookmark attachment (EXACT same as other processors)
        section_number = self.start_section()
        
        # Create section title paragraph and attach bookmark information
        section_title = Paragraph(f"{section_number}. Energy Yield Analysis", self.styles['SectionTitle'])
        section_title._bookmark_key = "section_energy_yield_analysis"
        section_title._bookmark_type = "section"
        energy_content.append(section_title)
        
        # Add comprehensive energy yield description (EXACT same as reports.py)
        annual_gwh = energy_data.annual_energy_yield_mwh / 1000
        summary_text = f"""This comprehensive energy yield analysis presents the simulated annual energy production for the proposed photovoltaic system. Using NREL's PVWatts V8 calculator with site-specific solar resource data and system configuration parameters, the analysis projects an annual energy yield of {annual_gwh:.2f} GWh ({energy_data.annual_energy_yield_mwh:,.0f} MWh). The system achieves a capacity factor of {energy_data.capacity_factor:.1f}%, indicating the ratio of actual energy output to the theoretical maximum output if operating at full capacity continuously. With a specific yield of {energy_data.specific_yield_kwh_kwp:,.0f} kWh/kWp and a performance ratio of {energy_data.performance_ratio:.1f}%, the system demonstrates efficient energy conversion considering all system losses and environmental factors."""
        energy_content.append(Paragraph(summary_text, self.styles['DefinitionParagraph']))
        energy_content.append(Spacer(1, 0.0*inch))
        
        # 9.1 Annual Energy Production Summary (EXACT same as reports.py)
        annual_subsection_title = self.add_numbered_subsection("Annual Energy Production Summary")
        annual_paragraph = Paragraph(annual_subsection_title, self.subsection_style)
        annual_paragraph._bookmark_key = f"subsection_{self.get_section_name()}_1"
        annual_paragraph._bookmark_type = "subsection"
        energy_content.append(annual_paragraph)
        
        # Create header and value styles (EXACT same as reports.py)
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
            alignment=TA_LEFT
        )
        
        value_style = ParagraphStyle(
            'ValueStyle',
            parent=self.styles['Normal'],
            fontName='AvenirNext-Bold',
            fontSize=9,
            leading=11,
            alignment=TA_RIGHT,
            textColor=HexColor('#0F9ED5')
        )
        
        # Key performance metrics table (EXACT same as reports.py)
        performance_data = [
            [Paragraph("Metric", header_style), Paragraph("Value", header_style)],
            [Paragraph("Annual Energy Yield", data_style), Paragraph(f"{annual_gwh:.2f} GWh/year", value_style)],
            [Paragraph("Capacity Factor", data_style), Paragraph(f"{energy_data.capacity_factor:.1f}%", value_style)],
            [Paragraph("Specific Yield", data_style), Paragraph(f"{energy_data.specific_yield_kwh_kwp:,.0f} kWh/kWp", value_style)],
            [Paragraph("Performance Ratio", data_style), Paragraph(f"{energy_data.performance_ratio:.1f}%", value_style)],
        ]
        
        # Add DC and AC capacity if available (EXACT same as reports.py)
        if energy_data.energy_summary and 'system_configuration' in energy_data.energy_summary:
            system_config = energy_data.energy_summary['system_configuration']
            if 'dc_capacity_mw' in system_config:
                performance_data.append([
                    Paragraph("System Capacity DC (MWp)", data_style), 
                    Paragraph(f"{system_config['dc_capacity_mw']:.2f} MWp", value_style)
                ])
            if 'ac_capacity_mw' in system_config:
                performance_data.append([
                    Paragraph("AC Capacity (MW)", data_style), 
                    Paragraph(f"{system_config['ac_capacity_mw']:.2f} MW", value_style)
                ])
        
        # Add environmental impact metrics if available (EXACT same as reports.py)
        if energy_data.energy_summary:
            if 'co2_avoided_tons' in energy_data.energy_summary:
                performance_data.append([
                    Paragraph("CO₂ Emissions Avoided", data_style), 
                    Paragraph(f"{energy_data.energy_summary['co2_avoided_tons']:,.0f} tons/year", value_style)
                ])
            if 'homes_powered' in energy_data.energy_summary:
                performance_data.append([
                    Paragraph("Equivalent Homes Powered", data_style), 
                    Paragraph(f"{energy_data.energy_summary['homes_powered']:,.0f} homes", value_style)
                ])
        
        performance_table = Table(performance_data, colWidths=[3*inch, 2*inch])
        performance_table.setStyle(TableStyle([
            ('BACKGROUND', (0, 0), (-1, 0), HexColor('#0F9ED5')),
            ('TEXTCOLOR', (0, 0), (-1, 0), colors.white),
            ('FONTNAME', (0, 0), (-1, 0), 'AvenirNext-Bold'),
            ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
            ('TOPPADDING', (0, 0), (-1, -1), 6),
            ('BOTTOMPADDING', (0, 0), (-1, -1), 6),
            ('GRID', (0, 0), (-1, -1), 0.5, HexColor('#BFBFBF')),
            ('LINEBELOW', (0, 0), (-1, 0), 1, HexColor('#BFBFBF')),
        ]))
        
        # Add table with numbered caption for TOC/LOT
        table_number = self.state_manager.add_table("energy_performance_summary", "Annual Energy Production Summary", self.get_section_name())
        table_caption = Paragraph(f"{table_number}: Annual Energy Production Summary", self.styles['TableCaption'])
        table_caption._bookmark_key = "table_energy_performance_summary"
        table_caption._bookmark_type = "table"
        energy_content.append(table_caption)
        energy_content.append(Spacer(1, 0.0*inch))
        energy_content.append(performance_table)
        energy_content.append(Spacer(1, 0.0*inch))
        
        # 9.2 Monthly Energy Production (EXACT same as reports.py)
        if energy_data.monthly_production:
            monthly_chart_subsection_title = self.add_numbered_subsection("Monthly Energy Production")
            monthly_chart_paragraph = Paragraph(monthly_chart_subsection_title, self.subsection_style)
            monthly_chart_paragraph._bookmark_key = f"subsection_{self.get_section_name()}_2"
            monthly_chart_paragraph._bookmark_type = "subsection"
            energy_content.append(monthly_chart_paragraph)
            
            # Generate monthly production chart with AvenirNext fonts (EXACT same as reports.py)
            chart_buffer = self._generate_energy_production_chart_with_avenir(
                energy_data.monthly_production, 
                "Monthly Energy Production (MWh)"
            )
            if chart_buffer:
                page_width = letter[0] - 1.5*inch
                chart_width = page_width * 1.00
                chart_height = chart_width * 0.48  # Optimal aspect ratio for bar chart
                
                chart_img = Image(chart_buffer, width=chart_width, height=chart_height)
                energy_content.append(chart_img)
                
                # Add figure caption and register in LOF
                figure_number = self.state_manager.add_figure("monthly_energy_production", "Monthly AC Energy Production with POA Irradiance", self.get_section_name())
                figure_caption = Paragraph(f"{figure_number}: Monthly AC Energy Production with POA Irradiance", self.styles['FigureCaption'])
                figure_caption._bookmark_key = "figure_monthly_energy_production"
                figure_caption._bookmark_type = "figure"
                energy_content.append(Spacer(1, 0.0*inch))
                energy_content.append(figure_caption)
                energy_content.append(Spacer(1, 0.0*inch))
        
        # 9.3 Monthly Production Details (EXACT same as reports.py)
        if energy_data.monthly_production:
            monthly_details_subsection_title = self.add_numbered_subsection("Monthly Production Details")
            monthly_details_paragraph = Paragraph(monthly_details_subsection_title, self.subsection_style)
            monthly_details_paragraph._bookmark_key = f"subsection_{self.get_section_name()}_3"
            monthly_details_paragraph._bookmark_type = "subsection"
            energy_content.append(monthly_details_paragraph)
            
            # Monthly production details table (EXACT same as reports.py)
            monthly_headers = [Paragraph(h, header_style) for h in 
                             ["Month", "AC Energy (MWh)", "POA Irradiance (kWh/m²)", "Daily Avg (MWh/day)"]]
            monthly_data = [monthly_headers]
            
            months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 
                     'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
            
            for i, month_data in enumerate(energy_data.monthly_production):
                ac_mwh = month_data['ac_energy_kwh'] / 1000
                poa = month_data['poa_irradiance_kwh_m2']
                # Calculate days in month (accounting for leap years)
                days_in_month = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][i]
                daily_avg = ac_mwh / days_in_month
                
                monthly_data.append([
                    Paragraph(months[i], data_style),
                    Paragraph(f"{ac_mwh:,.1f}", data_style),
                    Paragraph(f"{poa:.1f}", data_style),
                    Paragraph(f"{daily_avg:.1f}", data_style)
                ])
            
            monthly_table = Table(monthly_data, colWidths=[1*inch, 1.5*inch, 1.75*inch, 1.5*inch], repeatRows=1)
            monthly_table.setStyle(TableStyle([
                ('BACKGROUND', (0, 0), (-1, 0), HexColor('#0F9ED5')),
                ('TEXTCOLOR', (0, 0), (-1, 0), colors.white),
                ('ALIGN', (0, 0), (-1, 0), 'CENTER'),
                ('ALIGN', (1, 1), (-1, -1), 'RIGHT'),
                ('FONTNAME', (0, 0), (-1, 0), 'AvenirNext-Bold'),
                ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
                ('TOPPADDING', (0, 0), (-1, -1), 6),
                ('BOTTOMPADDING', (0, 0), (-1, -1), 6),
                ('GRID', (0, 0), (-1, -1), 0.5, HexColor('#BFBFBF')),
                ('LINEBELOW', (0, 0), (-1, 0), 1, HexColor('#BFBFBF')),
            ]))
            
            # Add table with numbered caption for TOC/LOT
            monthly_table_number = self.state_manager.add_table("monthly_production_details", "Monthly Production Details", self.get_section_name())
            monthly_table_caption = Paragraph(f"{monthly_table_number}: Monthly Production Details", self.styles['TableCaption'])
            monthly_table_caption._bookmark_key = "table_monthly_production_details"
            monthly_table_caption._bookmark_type = "table"
            energy_content.append(monthly_table_caption)
            energy_content.append(Spacer(1, 0.1*inch))
            energy_content.append(monthly_table)
            energy_content.append(Spacer(1, 0.08*inch))
        
        # Analysis Notes (EXACT same as reports.py)
        notes_text = """Analysis Notes: Energy yield calculations are based on NREL PVWatts V8 with typical meteorological year (TMY) data. The performance ratio represents the overall system efficiency after accounting for all losses including temperature, soiling, shading, wiring, and inverter efficiency. Actual production may vary based on weather conditions and operational factors."""
        energy_content.append(Paragraph(notes_text, self.styles['DefinitionParagraph']))
        
        logger.info(f"=== ENERGY YIELD COMPLETED - {len(energy_content)} content items ===")
        
        # Return content wrapped in KeepTogether (EXACT same as reports.py)
        return [KeepTogether(energy_content)]
    
    def _generate_energy_production_chart_with_avenir(self, monthly_production: List[Dict[str, Any]], title: str) -> io.BytesIO:
        """Generate energy production chart with AvenirNext fonts and no grid lines (EXACT same as reports.py but without grid)."""
        try:
            import matplotlib.pyplot as plt
            import numpy as np
            
            # Set AvenirNext font
            try:
                plt.rcParams['font.family'] = 'Avenir Next'
            except:
                try:
                    plt.rcParams['font.family'] = 'AvenirNext'
                except:
                    logger.warning("AvenirNext font not found, using default font")
            
            # EXACT same implementation as pdf_utils but with grid lines removed
            plt.style.use('seaborn-v0_8-whitegrid')
            
            # Extract data
            months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
            energy_mwh = [month['ac_energy_kwh'] / 1000 for month in monthly_production]  # Convert to MWh
            
            # Create figure
            fig, ax = plt.subplots(figsize=(12, 8), facecolor='white')
            ax.set_facecolor('white')
            
            # Create bar chart with custom color
            bars = ax.bar(months, energy_mwh, color='#0F9ED5', alpha=0.9, width=0.7)
            
            # Add value labels on bars
            for bar, value in zip(bars, energy_mwh):
                height = bar.get_height()
                ax.text(bar.get_x() + bar.get_width()/2., height + max(energy_mwh) * 0.01,
                        f'{value:.0f}', ha='center', va='bottom',
                        fontweight='bold', fontsize=11, color='black')
            
            # Customize chart
            ax.set_title(title, fontsize=16, fontweight='bold', color='black', pad=20)
            ax.set_ylabel('Energy Production (MWh)', fontsize=12, fontweight='bold', color='black')
            ax.set_xlabel('Month', fontsize=12, fontweight='bold', color='black')
            
            # Remove grid lines as requested
            ax.grid(False)
            
            # Customize spines (keep same as original)
            ax.spines['top'].set_visible(False)
            ax.spines['right'].set_visible(False)
            ax.spines['left'].set_linewidth(0.8)
            ax.spines['bottom'].set_linewidth(0.8)
            
            # Set y-axis to start from 0
            ax.set_ylim(0, max(energy_mwh) * 1.1)
            
            # Tight layout
            plt.tight_layout(pad=2.0)
            
            # Save
            buffer = io.BytesIO()
            plt.savefig(buffer, format='png', dpi=300, bbox_inches='tight',
                        facecolor='white', edgecolor='none', pad_inches=0.2)
            buffer.seek(0)
            plt.close(fig)
            
            return buffer
            
        except Exception as e:
            logger.error(f"Error generating energy production chart: {str(e)}")
            return None 