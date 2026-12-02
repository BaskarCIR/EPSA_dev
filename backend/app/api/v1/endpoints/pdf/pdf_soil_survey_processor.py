"""
Soil Survey Section Processor for PDF Reports

This processor handles the Soil Survey section:
13. Soil Survey

And its subsections:
13.1 - Corrosivity
13.2 - pH Analysis  
13.3 - Hydric Analysis
13.4 - K-Factor Analysis
13.5 - Flooding Frequency

Replicates exact logic from reports.py with modular integration.
"""

import logging
import base64
import math
from typing import List, Optional, Any
from io import BytesIO
from reportlab.lib.units import inch
from reportlab.lib.pagesizes import letter
from reportlab.platypus import Flowable, KeepTogether, Paragraph, Spacer, Table, TableStyle, Image, PageBreakIfNotEmpty
from reportlab.lib import colors
from reportlab.lib.colors import HexColor
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.enums import TA_LEFT, TA_CENTER, TA_RIGHT, TA_JUSTIFY

# Handle both relative and absolute imports
try:
    from .pdf_base_processor import BasePDFProcessor
    from .pdf_models import Section
    from .pdf_numbering_manager import DocumentStateManager, NumberedItem
    from .pdf_constants import TARGET_WIDTH, TARGET_HEIGHT
except ImportError:
    from pdf_base_processor import BasePDFProcessor
    from pdf_models import Section
    from pdf_numbering_manager import DocumentStateManager, NumberedItem
    from pdf_constants import TARGET_WIDTH, TARGET_HEIGHT

logger = logging.getLogger(__name__)


def _soil_row_get(row: Any, key: str) -> Any:
    if isinstance(row, dict):
        return row.get(key)
    return getattr(row, key, None)


def _resolve_corrosivity_rating(row: Any) -> Any:
    """Prefer `rating`; fall back to USDA-style keys often stored without aliasing to `rating`."""
    for key in ("rating", "corsteel_rating", "corrosivity"):
        v = _soil_row_get(row, key)
        if v is None:
            continue
        if isinstance(v, float) and math.isnan(v):
            continue
        if isinstance(v, str):
            s = v.strip()
            if not s or s.upper() in ("NA", "N/A"):
                continue
            return v
        return v
    return None


def _soil_cell_str(row: Any, *keys: str, default: str = "NA") -> str:
    """First non-empty display value for symbol/name columns (supports snake_case aliases)."""
    for key in keys:
        v = _soil_row_get(row, key)
        if v is None:
            continue
        if isinstance(v, float) and math.isnan(v):
            continue
        s = str(v).strip() if not isinstance(v, str) else v.strip()
        if s:
            return s
    return default


def format_soil_value(value: Any, is_percentage: bool = False) -> str:
    """Format a value for soil survey display with max 2 decimal places and proper null handling."""
    # Handle null/undefined/non-numeric values
    if value is None:
        return 'N/A'
    if isinstance(value, str):
        if value.upper() in ['N/A', 'NULL', 'NONE', '', 'UNDEFINED']:
            return 'N/A'
        # Try to convert string to number
        try:
            value = float(value)
        except (ValueError, TypeError):
            return 'N/A'
    
    if isinstance(value, (int, float)):
        # Handle special no-data values
        if value == -999999 or value == -9999:
            return 'N/A'
        
        # Handle zero values differently for acres vs percentages
        if value == 0.0:
            if is_percentage:
                return "0%"  # Don't use "No areas" for percentages
            else:
                return "No areas"  # Use "No areas" for acreage
        
        # Format with max 2 decimal places, removing unnecessary trailing zeros
        if value == int(value):
            # If it's a whole number, show without decimals
            formatted = f"{int(value)}"
        else:
            # Format to 2 decimal places and remove trailing zeros
            formatted = f"{value:.2f}".rstrip('0').rstrip('.')
        
        return formatted
    
    # Fallback for any other type
    return str(value)

def format_soil_rating(value: Any, subsection_name: str = None) -> str:
    """Format a rating value for soil survey display, handling both numeric and categorical values."""
    # Handle null/undefined values
    if value is None:
        return 'N/A'
    
    # Handle string values
    if isinstance(value, str):
        value_stripped = value.strip()
        # Check for null indicators
        if value_stripped.upper() in ['N/A', 'NULL', 'NONE', '', 'UNDEFINED', 'NAN']:
            return 'N/A'
        # Return the string as-is for categorical values (e.g., "High", "Low", "Moderate", "Yes", "No")
        # This preserves categorical ratings like corrosivity ratings, hydric values, etc.
        return value_stripped
    
    # Handle numeric values (for K-factor, pH, water table depth, bedrock depth)
    if isinstance(value, (int, float)):
        # Handle special no-data values
        if value == -999999 or value == -9999:
            return 'N/A'
        
        # Format numeric values appropriately
        if value == int(value):
            return str(int(value))
        else:
            # Format to 2 decimal places and remove trailing zeros
            return f"{value:.2f}".rstrip('0').rstrip('.')
    
    # Fallback: convert to string
    return str(value)

def scalar_blank_to_na(value: Any) -> str:
    """Single report header field: None, empty, or whitespace-only -> 'NA'."""
    if value is None:
        return "NA"
    if isinstance(value, str):
        return "NA" if not value.strip() else value
    return str(value)

class SoilSurveyProcessor(BasePDFProcessor):
    """Processes Soil Survey section with numbered subsections"""
    
    def __init__(self, state_manager: DocumentStateManager, styles: dict):
        super().__init__(state_manager, styles)
        self.subsection_counter = 0
        
        # Create subsection style (blue, non-bold) - same as environmental processor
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
        
        # Create styles for soil tables (EXACT from reports.py)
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
        return "soil-survey"

    def get_section_title(self) -> str:
        return "Soil Survey"
    
    def add_numbered_subsection(self, title: str) -> str:
        """Add a numbered subsection (e.g., 13.1, 13.2, etc.)"""
        self.subsection_counter += 1
        section_number = self.state_manager.sections[self.get_section_name()].number
        subsection_number = f"{section_number}.{self.subsection_counter}"
        numbered_title = f"{subsection_number} {title}"
        
        # Register subsection in TOC/LOF/LOT system (same pattern as environmental processor)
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
        """Process Soil Survey section with EXACT reports.py logic"""
        logger.info("=== SOIL SURVEY PROCESSOR - EXACT LEGACY LOGIC ===")
        
        soil_content = []
        
        # Add numbered section title (using state manager)
        section_title = self.add_section_title()
        section_title._bookmark_key = f"section_{self.get_section_name()}"
        section_title._bookmark_type = "section"
        soil_content.append(section_title)
        
        # Add comprehensive soil survey description (ONLY description in main section)
        soil_description = ("This detailed soil subsurface condition study utilizes USDA Natural Resources Conservation Service data to "
                          "examine soil characteristics within the project area. The analysis includes soil composition, drainage patterns, "
                          "engineering properties, and agricultural capabilities that may impact project development and foundation design. "
                          "Each soil map unit is analyzed for area coverage and percentage distribution within the Area of Interest (AOI). "
                          "The data provides essential baseline information for geotechnical planning and environmental compliance considerations.")
        soil_content.append(Paragraph(soil_description, self.styles['DefinitionParagraph']))
        soil_content.append(Spacer(1, 0.5*inch))

        # NO figures, tables, or data in main section - all content is in subsections
        
        # Process soil analysis subsections (EXACT from reports.py logic)
        if section.subsections:
            for i, subsection in enumerate(section.subsections):

                # Map subsection names to user-friendly titles (all subsections)
                subsection_titles = {
                    "soil-analysis": "Soil Analysis",
                    "corrosivity": "Corrosivity",
                    "ph": "pH Analysis",
                    "ph-analysis": "pH Analysis",  # Support both naming conventions
                    "hydric": "Hydric Analysis",
                    "hydric-analysis": "Hydric Analysis",  # Support both naming conventions
                    "hydrologic_group": "Hydrologic Soil Group",
                    "kfactor": "K-Factor Analysis",
                    "k-factor-analysis": "K-Factor Analysis",  # Support both naming conventions
                    "flooding": "Flooding Frequency",
                    "flooding-frequency": "Flooding Frequency",  # Support both naming conventions
                    "water_table": "Depth to Water Table",
                    "bedrock_depth": "Depth to Bedrock",
                    "farmland_classification": "Farmland Classification"
                }
                
                # Get user-friendly title
                display_title = subsection_titles.get(subsection.name, subsection.title)
                
                # Add page break before each subsection (except the first one)
                if i > 0:
                    soil_content.append(PageBreakIfNotEmpty())
                
                # Add numbered subsection title
                subsection_title = self.add_numbered_subsection(display_title)
                subsection_paragraph = Paragraph(subsection_title, self.subsection_style)
                subsection_paragraph._bookmark_key = f"subsection_{self.get_section_name()}_{self.subsection_counter}"
                subsection_paragraph._bookmark_type = "subsection"
                soil_content.append(subsection_paragraph)
                
                # Keep only the intro summary, remove problematic data analysis with wrong percentages
                if subsection.aiSummary:
                    # Add intro summary only (static description)
                    soil_content.append(Paragraph(subsection.aiSummary.intro_summary, self.styles['DefinitionParagraph']))
                    soil_content.append(Spacer(1, 0.3*inch))
                    
                    # REMOVED: data_analysis - shows wrong 0.0% values, let table data speak for itself

                
                # Add map/screenshot with legend (EXACT from reports.py)
                if subsection.screenshot:
                    img_stream = self.decode_and_save_image(subsection.screenshot)
                    if img_stream:
                        page_width = letter[0] - 1.5*inch  # Account for margins
                        scale_factor = page_width / TARGET_WIDTH
                        scaled_height = TARGET_HEIGHT * scale_factor
                        
                        img = Image(img_stream, width=page_width, height=scaled_height)
                        soil_content.append(img)
                        
                        # Add figure caption and register in LOF
                        figure_id = f"{subsection.name}_map"
                        figure_number = self.state_manager.add_figure(figure_id, f"{display_title} Map", self.get_section_name())
                        caption = f"{figure_number}: {display_title} Map"
                        figure_caption = Paragraph(caption, self.styles['FigureCaption'])
                        figure_caption._bookmark_key = f"figure_{figure_id}"
                        figure_caption._bookmark_type = "figure"
                        soil_content.append(figure_caption)
                        # Avoid Spacer before next subsection's PageBreakIfNotEmpty (blank page if map filled sheet)
                        if i == len(section.subsections) - 1:
                            soil_content.append(Spacer(1, 0.3*inch))

                # Add Farmland Classification legend (only for that subsection, and only for present classes)
                try:
                    if subsection.name == "farmland_classification" and subsection.tableData:
                        # Colors mapping copied from ReportLayout.tsx (536-563)
                        farmland_colors = {
                            "All areas are prime farmland": "#98e598",
                            "Farmland of local importance": "#a2c0d9",
                            "Farmland of local importance, if irrigated": "#ffb280",
                            "Farmland of statewide importance": "#80ffff",
                            "Farmland of statewide importance, if drained": "#99b2ff",
                            "Farmland of statewide importance, if drained and either protected from flooding or not frequently flooded during the growing season": "#d5ff82",
                            "Farmland of statewide importance, if irrigated": "#ffcc80",
                            "Farmland of statewide importance, if irrigated and drained": "#80bf80",
                            "Farmland of statewide importance, if irrigated and either protected from flooding or not frequently flooded during the growing season": "#bf8080",
                            "Farmland of statewide importance, if irrigated and reclaimed of excess salts and sodium": "#b2b2cc",
                            "Farmland of statewide importance, if irrigated and the product of I (soil erodibility) x C (climate factor) does not exceed 60": "#ffcce5",
                            "Farmland of statewide importance, if protected from flooding or not frequently flooded during the growing season": "#ff80ff",
                            "Farmland of statewide importance, if warm enough": "#ccb280",
                            "Farmland of statewide importance, if warm enough, and either drained or either protected from flooding or not frequently flooded during the growing season": "#80c3bb",
                            "Farmland of unique importance": "#80dfff",
                            "Not prime farmland": "#ff8080",
                            "Prime farmland if drained": "#80fccc",
                            "Prime farmland if drained and either protected from flooding or not frequently flooded during the growing season": "#ffeb80",
                            "Prime farmland if irrigated": "#ffff80",
                            "Prime farmland if irrigated and drained": "#d29494",
                            "Prime farmland if irrigated and either protected from flooding or not frequently flooded during the growing season": "#dbd9b8",
                            "Prime farmland if irrigated and reclaimed of excess salts and sodium": "#80c5c5",
                            "Prime farmland if irrigated and the product of I (soil erodibility) x C (climate factor) does not exceed 60": "#8fd8d4",
                            "Prime farmland if protected from flooding or not frequently flooded during the growing season": "#bfff80",
                            "Prime farmland if subsoiled, completely removing the root inhibiting soil layer": "#ffecdc",
                            "NULL": "#ededed"
                        }
                        # Collect present classes from tableData (rating column contains the class)
                        present_classes = []
                        for row in subsection.tableData:
                            cls = row.rating if hasattr(row, "rating") else None
                            if not cls:
                                # try dict access
                                try:
                                    cls = row.get("rating")
                                except Exception:
                                    cls = None
                            if isinstance(cls, str) and cls.strip():
                                present_classes.append(cls.strip())
                        # Unique while preserving order
                        seen = set()
                        present_unique = []
                        for c in present_classes:
                            if c not in seen:
                                seen.add(c)
                                present_unique.append(c)
                        # Build legend rows only for present classes with known colors
                        legend_rows = []
                        for c in present_unique:
                            hex_color = farmland_colors.get(c)
                            if not hex_color:
                                continue
                            # Swatch cell and label cell
                            legend_rows.append([Paragraph(" ", self.styles['Normal']), Paragraph(c, self.styles['Normal'])])
                        if legend_rows:
                            # Create a compact legend table: just swatch + label (no header/title)
                            legend_data = legend_rows
                            legend_table = Table(legend_data, colWidths=[0.3*inch, 6.2*inch])
                            # Apply styles including background colors for swatches
                            ts = [
                                ('BOTTOMPADDING', (0, 0), (-1, -1), 3),
                                ('TOPPADDING', (0, 0), (-1, -1), 3),
                                ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
                                ('GRID', (0, 0), (-1, -1), 0.25, HexColor('#BFBFBF')),
                            ]
                            # Set swatch background colors for each row
                            for i, c in enumerate(present_unique):
                                hex_color = farmland_colors.get(c)
                                if not hex_color:
                                    continue
                                ts.append(('BACKGROUND', (0, i), (0, i), HexColor(hex_color)))
                            legend_table.setStyle(TableStyle(ts))
                            # Add table with minimal spacing (no heading)
                            soil_content.append(Spacer(1, 0.15*inch))
                            soil_content.append(legend_table)
                            soil_content.append(Spacer(1, 0.15*inch))
                except Exception as e:
                    logger.warning(f"Failed to render farmland classification legend: {e}")
                
                # Add data table if present (EXACT from reports.py)
                if subsection.tableData:
                    # Sort the rows alphabetically by mapUnitName before building the table
                    subsection.tableData = sorted(subsection.tableData, key=lambda row: row.mapUnitName)
                    
                    # Define headers based on subsection type with appropriate column names
                    if subsection.name == 'soil-analysis':
                        headers = [Paragraph(h, self.header_style) for h in 
                                 ["Symbol", "Map Unit Name", "Acres in AOI", "Percent of AOI"]]
                        col_widths = [0.75*inch, 4.5*inch, 1*inch, 1*inch]  # Adjusted widths without Rating column
                    else:
                        # Map subsection names to their specific rating column headers
                        rating_column_headers = {
                            "corrosivity": "Rating",
                            "ph": "pH Value",
                            "hydric": "Hydric Value",
                            "hydrologic_group": "Hydrologic Soil Group",
                            "kfactor": "K-Factor",
                            "flooding": "Flooding Class",
                            "water_table": "Water Table Depth (cm)",
                            "bedrock_depth": "Bedrock Depth (cm)",
                            "farmland_classification": "Farmland Class"
                        }
                        rating_header = rating_column_headers.get(subsection.name, "Rating")
                        headers = [Paragraph(h, self.header_style) for h in 
                                 ["Symbol", "Map Unit Name", rating_header, "Acres in AOI", "Percent of AOI"]]
                        col_widths = [0.75*inch, 3.5*inch, 1*inch, 1*inch, 1*inch]

                    table_data = [headers]
                    
                    # Add rows with wrapped text (EXACT from reports.py)
                    for row in subsection.tableData:
                        if subsection.name == 'soil-analysis':
                            table_row = [
                                Paragraph(scalar_blank_to_na(row.mapUnitSymbol) or "NA", self.data_style),
                                Paragraph(scalar_blank_to_na(row.mapUnitName) or "NA", self.data_style),
                                Paragraph(format_soil_value(row.acresInAOI, is_percentage=False) or "-", self.data_style),
                                Paragraph(format_soil_value(row.percentOfAOI, is_percentage=True) or "-", self.data_style)
                            ]
                        else:
                            # Corrosivity USDA data often uses corsteel_rating / corrosivity without copying to rating.
                            if subsection.name == "corrosivity":
                                rating_value = _resolve_corrosivity_rating(row)
                            else:
                                rating_value = getattr(row, "rating", None)
                                if rating_value is None and isinstance(row, dict):
                                    rating_value = row.get("rating")

                            display_rating = format_soil_rating(rating_value, subsection.name)

                            sym = _soil_cell_str(row, "mapUnitSymbol", "map_unit_symbol", "musym")
                            unm = _soil_cell_str(row, "mapUnitName", "map_unit_name", "muname")
                            acres_v = _soil_row_get(row, "acresInAOI")
                            pct_v = _soil_row_get(row, "percentOfAOI")

                            table_row = [
                                Paragraph(sym, self.data_style),
                                Paragraph(unm, self.data_style),
                                Paragraph(display_rating, self.data_style),
                                Paragraph(format_soil_value(acres_v, is_percentage=False), self.data_style),
                                Paragraph(format_soil_value(pct_v, is_percentage=True), self.data_style),
                            ]
                        table_data.append(table_row)
                    
                    # Create table with specific column widths (EXACT from reports.py)
                    table = Table(
                        table_data, 
                        colWidths=col_widths,
                        repeatRows=1
                    )
                    
                    # Style table (EXACT from reports.py)
                    table.setStyle(TableStyle([
                        # Header styling with new blue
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
                    
                    # Add table caption and register in LOT (ABOVE table)
                    table_id = f"{subsection.name}_table"
                    table_number = self.state_manager.add_table(table_id, f"{display_title} Analysis", self.get_section_name())
                    caption = f"{table_number}: {display_title} Analysis"
                    table_caption = Paragraph(caption, self.styles['TableCaption'])
                    table_caption._bookmark_key = f"table_{table_id}"
                    table_caption._bookmark_type = "table"
                    soil_content.append(table_caption)
                    soil_content.append(Spacer(1, 0*inch))
                    soil_content.append(table)

        
        logger.info(f"=== SOIL SURVEY COMPLETED - {len(soil_content)} content items ===")
        return soil_content 