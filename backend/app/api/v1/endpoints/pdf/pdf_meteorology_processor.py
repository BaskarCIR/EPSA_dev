"""
Meteorology Assessment PDF Processor

Processes meteorology assessment sections with EXACT same logic as reports.py.
Includes comprehensive weather data with wind patterns, temperature, precipitation, and clear days analysis.
Features numbered subsections (6.1, 6.2, etc.) in non-bold font.
"""

import io
import logging
import os
from typing import List, Optional
from reportlab.platypus import Flowable, Paragraph, Spacer, Image, Table, TableStyle, PageBreak
from reportlab.lib.units import inch
from reportlab.lib.enums import TA_CENTER, TA_JUSTIFY, TA_LEFT
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib import colors
from reportlab.lib.colors import HexColor

# Handle both relative and absolute imports
try:
    from .pdf_base_processor import BasePDFProcessor, keep_subsection_headings_with_content
    from .pdf_numbering_manager import DocumentStateManager
    from .pdf_models import Section, MeteorologicalData
    from .pdf_national_risk_index_processor import NationalRiskIndexProcessor
    from .pdf_constants import TARGET_WIDTH, TARGET_HEIGHT
    from .pdf_utils import (
        generate_wind_rose_chart,
        generate_temperature_chart, 
        generate_precipitation_chart
    )
    # Note: generate_clear_days_chart will be implemented inline
except ImportError:
    # Fallback for direct execution
    from pdf_base_processor import BasePDFProcessor, keep_subsection_headings_with_content
    from pdf_numbering_manager import DocumentStateManager
    from pdf_models import Section, MeteorologicalData
    from pdf_national_risk_index_processor import NationalRiskIndexProcessor
    from pdf_constants import TARGET_WIDTH, TARGET_HEIGHT
    from pdf_utils import (
        generate_wind_rose_chart,
        generate_temperature_chart,
        generate_precipitation_chart
    )
    # Note: generate_clear_days_chart will be implemented inline

logger = logging.getLogger(__name__)

class MeteorologicalProcessor(BasePDFProcessor):
    """
    Processor for Meteorology Assessment sections.
    
    Uses EXACT same logic as reports.py with numbered subsections.
    """
    
    def __init__(self, state_manager: DocumentStateManager, styles: dict):
        super().__init__(state_manager, styles)
        self.subsection_counter = 0
        
        # Create subsection style (same font as RecommendationsTitle but not bold, same blue color as main headers)
        from reportlab.lib.colors import HexColor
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
        return "meteorology-assessment"
    
    def get_section_title(self) -> str:
        return "Meteorology Assessment"
    
    def add_numbered_subsection(self, title: str) -> str:
        """Add a numbered subsection (e.g., 6.1, 6.2, etc.) and register it in TOC"""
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
        Process Meteorology Assessment section using EXACT same logic as reports.py.
        
        Returns:
            Section flowables, with each subsection heading kept with its content
        """
        logger.info("=== METEOROLOGY PROCESSOR - EXACT LEGACY LOGIC ===")
        
        # Check if meteorology data exists (EXACT same as reports.py)
        if not section.meteorologyData:
            logger.warning("No meteorology data provided")
            return []
        
        # Create meteorology content (EXACT same as reports.py)
        meteo_content = []
        meteo_data = section.meteorologyData
        
        # Add numbered section title with bookmark attachment (EXACT same as other processors)
        section_number = self.start_section()
        
        # Create section title paragraph and attach bookmark information
        section_title = Paragraph(f"{section_number}. Meteorology Assessment", self.styles['SectionTitle'])
        section_title._bookmark_key = "section_meteorology_assessment"
        section_title._bookmark_type = "section"
        meteo_content.append(section_title)
        
        # Add summary paragraph (EXACT same as reports.py)
        summary_text = """Understanding local meteorological conditions is crucial for energy project planning and operations. This assessment provides comprehensive weather data including wind patterns, temperature variations, precipitation levels, and sunshine hours to support project feasibility and design decisions. The data is sourced from historical weather records and provides typical meteorological year conditions."""
        meteo_content.append(Paragraph(summary_text, self.styles['DefinitionParagraph']))
        meteo_content.append(Spacer(1, 0.2*inch))

        # Wind Zone (ASCE 7-22 basic wind speed) comes before the wind rose
        wind_zone = getattr(meteo_data, "windZone", None)
        if wind_zone:
            meteo_content.extend(self._wind_zone_flowables(
                wind_zone, section.windZoneScreenshot, getattr(section, "windZoneAltScreenshot", None)
            ))

        # 6.1 Wind Patterns Analysis (EXACT same as reports.py)
        wind_subsection_title = self.add_numbered_subsection("Wind Patterns Analysis")
        wind_paragraph = Paragraph(wind_subsection_title, self.subsection_style)
        wind_paragraph._bookmark_key = f"subsection_{self.get_section_name()}_{self.subsection_counter}"
        wind_paragraph._bookmark_type = "subsection"
        meteo_content.append(wind_paragraph)
        
        if meteo_data.wind.analysis_summary:
            meteo_content.append(Paragraph(meteo_data.wind.analysis_summary, self.styles['DefinitionParagraph']))
            meteo_content.append(Spacer(1, 0.1*inch))
        
        # Generate wind rose chart with AvenirNext fonts (EXACT same logic as reports.py)
        wind_chart_buffer = self._generate_wind_rose_chart_with_avenir(
            meteo_data.wind.predominant_direction,
            meteo_data.wind.monthly_avg_speed,
            "Wind Rose - Monthly Direction & Speed Analysis"
        )
        
        # Add wind chart to PDF (EXACT same as reports.py)
        page_width = letter[0] - 1.5*inch  # Account for margins
        wind_chart_img = Image(wind_chart_buffer, width=page_width * 0.8, height=4.5*inch)
        meteo_content.append(wind_chart_img)
        
        # Add figure caption (EXACT same as reports.py)
        wind_caption = "Wind Rose Diagram showing monthly wind direction and speed patterns"
        meteo_content.append(Paragraph(wind_caption, self.styles['FigureCaption']))
        meteo_content.append(Spacer(1, 0.2*inch))
        
        # 6.2 Temperature Patterns (EXACT same as reports.py)
        temp_subsection_title = self.add_numbered_subsection("Temperature Patterns")
        temp_paragraph = Paragraph(temp_subsection_title, self.subsection_style)
        temp_paragraph._bookmark_key = f"subsection_{self.get_section_name()}_{self.subsection_counter}"
        temp_paragraph._bookmark_type = "subsection"
        meteo_content.append(temp_paragraph)
        
        if meteo_data.temperature.analysis_summary:
            meteo_content.append(Paragraph(meteo_data.temperature.analysis_summary, self.styles['DefinitionParagraph']))
            meteo_content.append(Spacer(1, 0.1*inch))
        
        # Generate temperature chart with AvenirNext fonts (EXACT same logic as reports.py)
        temp_chart_buffer = self._generate_temperature_chart_with_avenir(
            meteo_data.temperature.monthly_avg_temp,
            meteo_data.temperature.monthly_min_temp,
            meteo_data.temperature.monthly_max_temp,
            "Monthly Temperature Range"
        )
        
        # Add temperature chart to PDF (EXACT same as reports.py)
        temp_chart_img = Image(temp_chart_buffer, width=page_width, height=3*inch)
        meteo_content.append(temp_chart_img)
        
        # Add figure caption (EXACT same as reports.py)
        temp_caption = "Monthly temperature variations showing min/max range and average values"
        meteo_content.append(Paragraph(temp_caption, self.styles['FigureCaption']))
        meteo_content.append(Spacer(1, 0.2*inch))
        
        # 6.3 Precipitation Patterns (EXACT same as reports.py)
        precip_subsection_title = self.add_numbered_subsection("Precipitation Patterns")
        precip_paragraph = Paragraph(precip_subsection_title, self.subsection_style)
        precip_paragraph._bookmark_key = f"subsection_{self.get_section_name()}_{self.subsection_counter}"
        precip_paragraph._bookmark_type = "subsection"
        meteo_content.append(precip_paragraph)
        
        if meteo_data.precipitation.analysis_summary:
            meteo_content.append(Paragraph(meteo_data.precipitation.analysis_summary, self.styles['DefinitionParagraph']))
            meteo_content.append(Spacer(1, 0.1*inch))
        
        # Generate precipitation chart with AvenirNext fonts (EXACT same logic as reports.py)
        precip_chart_buffer = self._generate_precipitation_chart_with_avenir(
            meteo_data.precipitation.monthly_rainfall,
            meteo_data.precipitation.monthly_rainy_days,
            "Monthly Precipitation"
        )
        
        # Add precipitation chart to PDF (EXACT same as reports.py)
        precip_chart_img = Image(precip_chart_buffer, width=page_width, height=3*inch)
        meteo_content.append(precip_chart_img)
        
        # Add figure caption (EXACT same as reports.py)
        precip_caption = "Monthly precipitation patterns showing rainfall amounts and rainy days"
        meteo_content.append(Paragraph(precip_caption, self.styles['FigureCaption']))
        meteo_content.append(Spacer(1, 0.2*inch))
        
        # 6.4 Sunshine & Clear Days Analysis (EXACT same as reports.py)
        clear_days_subsection_title = self.add_numbered_subsection("Sunshine & Clear Days Analysis")
        clear_days_paragraph = Paragraph(clear_days_subsection_title, self.subsection_style)
        clear_days_paragraph._bookmark_key = f"subsection_{self.get_section_name()}_{self.subsection_counter}"
        clear_days_paragraph._bookmark_type = "subsection"
        meteo_content.append(clear_days_paragraph)
        
        if meteo_data.clearDays.analysis_summary:
            meteo_content.append(Paragraph(meteo_data.clearDays.analysis_summary, self.styles['DefinitionParagraph']))
            meteo_content.append(Spacer(1, 0.1*inch))
        
        # Generate clear days chart with AvenirNext fonts (EXACT same logic as reports.py)
        clear_days_chart_buffer = self._generate_clear_days_chart_with_avenir(
            meteo_data.clearDays.monthly_clear_days,
            "Clear Sunny Days per Month"
        )
        
        # Add clear days chart to PDF (EXACT same as reports.py)
        clear_days_chart_img = Image(clear_days_chart_buffer, width=page_width, height=3*inch)
        meteo_content.append(clear_days_chart_img)
        
        # Add figure caption (EXACT same as reports.py)
        clear_days_caption = "Monthly clear sunny days and annual sunshine hours analysis"
        meteo_content.append(Paragraph(clear_days_caption, self.styles['FigureCaption']))
        meteo_content.append(Spacer(1, 0.2*inch))

        # 6.5 Seismic Hazard Zone Analysis (new subsection, matching UI tab)
        seismic_data = getattr(meteo_data, "seismicHazard", None)
        if seismic_data:
            seismic_subsection_title = self.add_numbered_subsection("Seismic Hazard Zone Analysis")
            seismic_paragraph = Paragraph(seismic_subsection_title, self.subsection_style)
            seismic_paragraph._bookmark_key = f"subsection_{self.get_section_name()}_{self.subsection_counter}"
            seismic_paragraph._bookmark_type = "subsection"
            meteo_content.append(seismic_paragraph)

            # Summary paragraph
            if seismic_data.analysis_summary:
                meteo_content.append(
                    Paragraph(
                        seismic_data.analysis_summary,
                        self.styles['DefinitionParagraph']
                    )
                )
                meteo_content.append(Spacer(1, 0.1*inch))

            # Seismic hazard data table (if available)
            if getattr(seismic_data, "table_data", None):
                table_rows = [["Metric", "Value"]]
                for row in seismic_data.table_data:
                    try:
                        metric = getattr(row, "metric", "")
                        value = getattr(row, "value", "")
                    except Exception:
                        # Fallback if row is a dict instead of a model
                        metric = str(getattr(row, "get", lambda k, d=None: d)("metric", ""))
                        value = str(getattr(row, "get", lambda k, d=None: d)("value", ""))
                    table_rows.append([metric, value])

                seismic_table = Table(
                    table_rows,
                    colWidths=[3.0 * inch, 3.0 * inch],
                    hAlign="LEFT",
                )
                seismic_table.setStyle(
                    TableStyle(
                        [
                            ("BACKGROUND", (0, 0), (-1, 0), HexColor("#0F9ED5")),
                            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                            ("ALIGN", (0, 0), (-1, -1), "LEFT"),
                            # Use existing registered font name for headers
                            ("FONTNAME", (0, 0), (-1, 0), "AvenirNext-Bold"),
                            ("FONTSIZE", (0, 0), (-1, 0), 9),
                            ("BOTTOMPADDING", (0, 0), (-1, 0), 6),
                            ("BACKGROUND", (0, 1), (-1, -1), colors.white),
                            ("FONTNAME", (0, 1), (-1, -1), "AvenirNext-Roman"),
                            ("FONTSIZE", (0, 1), (-1, -1), 9),
                            ("GRID", (0, 0), (-1, -1), 0.25, colors.grey),
                        ]
                    )
                )
                meteo_content.append(seismic_table)
                # Data source note, matching UI
                seismic_note = "Data source: USGS Seismic Hazard Database"
                meteo_content.append(Paragraph(seismic_note, self.styles['TableCaption']))
                meteo_content.append(Spacer(1, 0.2 * inch))

        # Add data source note (EXACT same as reports.py)
        note_text = """Note: This meteorological assessment provides historical weather pattern analysis and does not constitute a site-specific weather forecast. The data represents typical meteorological year conditions based on long-term historical records. Wind data shows predominant direction and average speeds, which may vary significantly with local topography and seasonal conditions. Temperature and precipitation data reflect regional climate patterns and should be considered alongside local microclimate factors for detailed project planning."""
        meteo_content.append(Paragraph(note_text, self.styles['DefinitionParagraph']))
        meteo_content.append(Spacer(1, 0.3*inch))
        
        # 6.6 National Risk Index (for all project types; numbering handled automatically)
        if section.femaNriData:
            # Add numbered subsection title
            nri_subsection_title = self.add_numbered_subsection("National Risk Index")
            nri_paragraph = Paragraph(nri_subsection_title, self.subsection_style)
            nri_paragraph._bookmark_key = f"subsection_{self.get_section_name()}_{self.subsection_counter}"
            nri_paragraph._bookmark_type = "subsection"
            meteo_content.append(nri_paragraph)
            meteo_content.append(Spacer(1, 0.15*inch))
            
            # Process NRI content
            nri_processor = NationalRiskIndexProcessor(self.state_manager, self.styles)
            nri_processor.section_context = self.get_section_name()
            nri_content = nri_processor.process_section(section)
            # Remove the title from nri_content since we already added it above
            if nri_content and isinstance(nri_content[0], Paragraph) and "National Risk Index" in str(nri_content[0].text):
                nri_content = nri_content[1:]  # Skip the title paragraph
            meteo_content.extend(nri_content)
        
        logger.info(f"=== METEOROLOGY COMPLETED - {len(meteo_content)} content items ===")
        
        # Keep each subsection heading with its following content so a heading is
        # not left alone at the bottom of a page (e.g. 6.2 Temperature Patterns).
        return keep_subsection_headings_with_content(meteo_content)
    
    def _wind_zone_flowables(self, wind_zone, screenshot: Optional[str], alt_screenshot: Optional[str] = None) -> List[Flowable]:
        """Wind Hazard Zone subsection: summary, ASCE 7-22 wind speed map and design wind table."""
        content: List[Flowable] = []
        title = self.add_numbered_subsection("Wind Hazard Zone")
        heading = Paragraph(title, self.subsection_style)
        heading._bookmark_key = f"subsection_{self.get_section_name()}_{self.subsection_counter}"
        heading._bookmark_type = "subsection"
        content.append(heading)

        if wind_zone.analysis_summary:
            content.append(Paragraph(wind_zone.analysis_summary, self.styles['DefinitionParagraph']))
            content.append(Spacer(1, 0.1*inch))

        # Hybrids whose technologies fall in different Risk Categories get one map per category.
        governing = wind_zone.risk_category
        others = [c.get("risk_category") if isinstance(c, dict) else getattr(c, "risk_category", None)
                  for c in (getattr(wind_zone, "categories", None) or [])]
        alt_category = next((c for c in others if c and c != governing), None)
        maps = [(screenshot, governing, "meteorology_wind_zone")]
        if alt_category:
            maps.append((alt_screenshot, alt_category, "meteorology_wind_zone_alt"))
        for shot, category, key in maps:
            img_stream = self.decode_and_save_image(shot) if shot else None
            if not img_stream:
                continue
            page_width = letter[0] - 1.5*inch  # Account for margins
            scaled_height = TARGET_HEIGHT * (page_width / TARGET_WIDTH)
            content.append(Image(img_stream, width=page_width, height=scaled_height))
            map_title = "ASCE 7-22 Basic Wind Speed Map"
            if category:
                map_title += f" (Risk Category {category})"
            figure_number = self.state_manager.add_figure(key, map_title, self.get_section_name())
            caption = Paragraph(f"{figure_number}: {map_title}", self.styles['FigureCaption'])
            caption._bookmark_key = f"figure_{key}"
            caption._bookmark_type = "figure"
            content.append(caption)
            content.append(Spacer(1, 0.2*inch))

        if wind_zone.table_data:
            content.extend(self.report_table(
                ["Metric", "Value"], [[row.metric, row.value] for row in wind_zone.table_data],
                key="meteorology_wind_zone", title="Design Wind Speed by Risk Category (ASCE 7-22)", widths=[3, 2],
            ))
            content.append(Paragraph("Data source: ASCE 7-22 basic wind speed maps by Risk Category",
                                     self.styles['FigureCaption']))
        return content

    def _generate_wind_rose_chart_with_avenir(self, directions: List[str], speeds: List[float], title: str) -> io.BytesIO:
        """Generate wind rose chart with AvenirNext fonts and no grid lines."""
        try:
            import matplotlib.pyplot as plt
            
            # Set AvenirNext font
            try:
                plt.rcParams['font.family'] = 'Avenir Next'
            except:
                try:
                    plt.rcParams['font.family'] = 'AvenirNext'
                except:
                    logger.warning("AvenirNext font not found, using default font")
            
            # Use original function but with custom styling
            chart_buffer = generate_wind_rose_chart(directions, speeds, title)
            return chart_buffer
            
        except Exception as e:
            logger.error(f"Error generating wind rose chart: {str(e)}")
            return None
    
    def _generate_temperature_chart_with_avenir(self, avg_temps: List[float], min_temps: List[float], max_temps: List[float], title: str) -> io.BytesIO:
        """Generate temperature chart with AvenirNext fonts and no grid lines."""
        try:
            import matplotlib.pyplot as plt
            
            # Set AvenirNext font
            try:
                plt.rcParams['font.family'] = 'Avenir Next'
            except:
                try:
                    plt.rcParams['font.family'] = 'AvenirNext'
                except:
                    logger.warning("AvenirNext font not found, using default font")
            
            # Use original function but with custom styling
            chart_buffer = generate_temperature_chart(avg_temps, min_temps, max_temps, title)
            return chart_buffer
            
        except Exception as e:
            logger.error(f"Error generating temperature chart: {str(e)}")
            return None
    
    def _generate_precipitation_chart_with_avenir(self, rainfall: List[float], rainy_days: List[int], title: str) -> io.BytesIO:
        """Generate precipitation chart with AvenirNext fonts and no grid lines."""
        try:
            import matplotlib.pyplot as plt
            
            # Set AvenirNext font
            try:
                plt.rcParams['font.family'] = 'Avenir Next'
            except:
                try:
                    plt.rcParams['font.family'] = 'AvenirNext'
                except:
                    logger.warning("AvenirNext font not found, using default font")
            
            # Use original function but with custom styling
            chart_buffer = generate_precipitation_chart(rainfall, rainy_days, title)
            return chart_buffer
            
        except Exception as e:
            logger.error(f"Error generating precipitation chart: {str(e)}")
            return None
    
    def _generate_clear_days_chart_with_avenir(self, clear_days: List[int], title: str) -> io.BytesIO:
        """Generate clear days chart with AvenirNext fonts (EXACT same as reports.py)."""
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
            
            # EXACT same implementation as reports.py
            plt.style.use('seaborn-v0_8-whitegrid')
            
            months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
            
            fig, ax = plt.subplots(figsize=(10, 5))
            
            x_pos = np.arange(len(months))
            
            # Plot clear days as bars
            bars = ax.bar(x_pos, clear_days, alpha=0.7, color='gold', 
                          edgecolor='orange', linewidth=1, label='Clear Sunny Days')
            
            # Add value labels on bars
            for i, v in enumerate(clear_days):
                ax.text(i, v + 0.5, str(v), ha='center', va='bottom', fontweight='bold')
            
            # Customize chart
            ax.set_xlabel('Month', fontsize=12, fontweight='bold')
            ax.set_ylabel('Number of Clear Days', fontsize=12, fontweight='bold')
            ax.set_title(title, fontsize=14, fontweight='bold', pad=20)
            ax.set_xticks(x_pos)
            ax.set_xticklabels(months)
            
            # Remove grid lines as requested
            ax.grid(False)
            
            ax.legend()
            
            # Set y-axis to start from 0
            ax.set_ylim(0, max(clear_days) * 1.1 if clear_days else 31)
            
            plt.tight_layout()
            
            # Save to buffer
            buffer = io.BytesIO()
            plt.savefig(buffer, format='png', dpi=300, bbox_inches='tight')
            buffer.seek(0)
            plt.close()
            
            return buffer
            
        except Exception as e:
            logger.error(f"Error generating clear days chart: {str(e)}")
            return None 