"""
National Risk Index Section Processor for PDF Reports

This processor handles the National Risk Index subsection within Meteorology Assessment:
- Summary text
- Four metric cards (National Risk Index, Expected Annual Loss, Social Vulnerability, Community Resilience)
- Hazard types table
"""

import logging
from typing import List, Optional, Any, Tuple
from reportlab.lib.units import inch
from reportlab.lib.pagesizes import letter
from reportlab.platypus import Flowable, Paragraph, Spacer, Table, TableStyle
from reportlab.lib import colors
from reportlab.lib.colors import HexColor
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.enums import TA_LEFT, TA_CENTER, TA_RIGHT

# Handle both relative and absolute imports
try:
    from .pdf_base_processor import BasePDFProcessor
    from .pdf_models import Section
    from .pdf_numbering_manager import DocumentStateManager
except ImportError:
    from pdf_base_processor import BasePDFProcessor
    from pdf_models import Section
    from pdf_numbering_manager import DocumentStateManager

logger = logging.getLogger(__name__)

class NationalRiskIndexProcessor(BasePDFProcessor):
    """Processes National Risk Index subsection"""
    
    def __init__(self, state_manager: DocumentStateManager, styles: dict):
        super().__init__(state_manager, styles)
        self.section_context = None  # Will be set to parent section name (e.g., "meteorology-assessment")
        self.subsection_counter = 0  # Will be set by parent processor
        
        # Base styles - text color will be set dynamically based on background
        self._base_metric_title_style = {
            'fontName': 'AvenirNext-Bold',
            'fontSize': 9,
            'leading': 11,
            'alignment': TA_CENTER,
        }
        
        self._base_metric_value_style = {
            'fontName': 'AvenirNext-Bold',
            'fontSize': 14,
            'leading': 16,
            'alignment': TA_CENTER,
        }
        
        self._base_metric_label_style = {
            'fontName': 'AvenirNext-Roman',
            'fontSize': 8,
            'leading': 10,
            'alignment': TA_CENTER,
        }
        
        self.data_style = ParagraphStyle(
            'NRIDataStyle',
            parent=self.styles['Normal'],
            fontName='AvenirNext-Roman',
            fontSize=9,
            leading=11,
            alignment=TA_LEFT,
        )
        
        self.value_style = ParagraphStyle(
            'NRIValueStyle',
            parent=self.styles['Normal'],
            fontName='AvenirNext-Roman',
            fontSize=9,
            leading=11,
            alignment=TA_RIGHT,
        )
        
    def get_section_name(self) -> str:
        return self.section_context or "national-risk-index"
    
    def get_section_title(self) -> str:
        return "National Risk Index"
    
    def add_numbered_subsection(self, parent_section_name: str, subsection_number: str) -> str:
        """Add a numbered subsection (e.g., 6.5)"""
        numbered_title = f"{subsection_number} {self.get_section_title()}"
        return numbered_title
    
    def format_rating(self, rating: str | None) -> str:
        """Format rating text: replace underscores with spaces and capitalize"""
        if not rating:
            return "N/A"
        return rating.replace('_', ' ').title()
    
    def format_score(self, score: float | None) -> str:
        """Format score with 2 decimal places"""
        if score is None:
            return "N/A"
        return f"{score:,.2f}"
    
    def get_rating_color(self, rating: str | None) -> Tuple[str, str]:
        """Get background color and text color based on rating. Returns (bg_color, text_color)"""
        if not rating:
            return "#808080", colors.white  # Gray for N/A
        
        rating_lower = rating.lower()
        if 'very_low' in rating_lower or 'very low' in rating_lower:
            return "#2E7D32", colors.white  # Dark green
        elif 'low' in rating_lower:
            return "#4CAF50", colors.white  # Medium green
        elif 'relatively_low' in rating_lower or 'relatively low' in rating_lower:
            return "#8BC34A", colors.black  # Light green (needs dark text)
        elif 'moderate' in rating_lower or 'relatively_moderate' in rating_lower or 'relatively moderate' in rating_lower:
            return "#FFC107", colors.black  # Amber/Yellow (needs dark text)
        elif 'relatively_high' in rating_lower or 'relatively high' in rating_lower:
            return "#FF9800", colors.white  # Deep orange
        elif 'high' in rating_lower:
            return "#F44336", colors.white  # Red
        elif 'very_high' in rating_lower or 'very high' in rating_lower:
            return "#D32F2F", colors.white  # Dark red
        else:
            return "#808080", colors.white  # Gray default
    
    def create_metric_card(self, title: str, metric: dict) -> Table:
        """Create a metric card table"""
        score = metric.get('score')
        rating = metric.get('rating')
        state_percentile = metric.get('state_percentile')
        
        formatted_score = self.format_score(score)
        formatted_rating = self.format_rating(rating)
        bg_color, text_color = self.get_rating_color(rating)
        
        # Create dynamic styles with appropriate text color
        metric_title_style = ParagraphStyle(
            'NRIMetricTitle',
            parent=self.styles['Normal'],
            textColor=text_color,
            **self._base_metric_title_style
        )
        
        metric_value_style = ParagraphStyle(
            'NRIMetricValue',
            parent=self.styles['Normal'],
            textColor=text_color,
            **self._base_metric_value_style
        )
        
        metric_label_style = ParagraphStyle(
            'NRIMetricLabel',
            parent=self.styles['Normal'],
            textColor=text_color,
            **self._base_metric_label_style
        )
        
        # Create card content
        card_data = [
            [Paragraph(title, metric_title_style)],
            [Paragraph(formatted_score, metric_value_style)],
            [Paragraph(formatted_rating, metric_label_style)],
        ]
        
        if state_percentile is not None:
            card_data.append([Paragraph(f"State Percentile: {state_percentile:.1f}%", metric_label_style)])
        
        card_table = Table(
            card_data,
            colWidths=[2.0 * inch],
            rowHeights=[0.3 * inch, 0.4 * inch, 0.3 * inch] + ([0.25 * inch] if state_percentile is not None else []),
        )
        
        card_table.setStyle(
            TableStyle([
                ('BACKGROUND', (0, 0), (-1, -1), HexColor(bg_color)),
                ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
                ('ALIGN', (0, 0), (-1, -1), 'CENTER'),
                ('TOPPADDING', (0, 0), (-1, -1), 10),
                ('BOTTOMPADDING', (0, 0), (-1, -1), 10),
                ('LEFTPADDING', (0, 0), (-1, -1), 8),
                ('RIGHTPADDING', (0, 0), (-1, -1), 8),
                ('BOX', (0, 0), (-1, -1), 1, HexColor('#333333')),  # Subtle dark border
                ('LINEBELOW', (0, 0), (-1, 0), 1.5, HexColor('#FFFFFF')),  # White separator after title
            ])
        )
        
        return card_table
    
    def generate_summary(self, nri_data: dict, location_name: str) -> str:
        """Generate summary text based on NRI data"""
        nri_metric = nri_data.get('national_risk_index', {})
        rating = nri_metric.get('rating')
        score = nri_metric.get('score')
        
        if not rating or not score:
            return f"The National Risk Index provides a comprehensive assessment of natural hazard risk for {location_name}. This analysis evaluates multiple hazard types and their potential impacts on the project area."
        
        formatted_rating = self.format_rating(rating)
        formatted_score = self.format_score(score)
        
        return (
            f"The National Risk Index analysis for {location_name} indicates a {formatted_rating.lower()} risk level "
            f"with a composite score of {formatted_score}. This assessment considers multiple natural hazard types "
            f"including earthquakes, floods, hurricanes, tornadoes, wildfires, and other extreme weather events. "
            f"The risk evaluation helps inform project planning, site selection, and mitigation strategies."
        )
    
    def process_section(self, section: Section) -> List[Flowable]:
        """Process National Risk Index subsection"""
        content: List[Flowable] = []
        
        # Get NRI data from meteorologyData or direct attribute
        nri_data = getattr(section, 'femaNriData', None)
        if not nri_data:
            # Try to get from meteorologyData
            meteorology_data = getattr(section, 'meteorologyData', None)
            if meteorology_data and isinstance(meteorology_data, dict):
                nri_data = meteorology_data.get('fema_nri_analysis')
        
        if not nri_data:
            logger.warning("No National Risk Index data provided")
            return []
        
        # Get location name for summary
        location_name = getattr(section, 'location', 'this location')
        
        # Note: Subsection title is added by parent processor, so we skip it here
        
        # Add summary paragraph
        summary_text = self.generate_summary(nri_data, location_name)
        content.append(Paragraph(summary_text, self.styles['DefinitionParagraph']))
        content.append(Spacer(1, 0.1*inch))
        
        # Add data source note
        source_note = Paragraph(
            "<i>Data source: FEMA National Risk Index</i>",
            ParagraphStyle(
                'NRISourceNote',
                parent=self.styles['Normal'],
                fontName='AvenirNext-Roman',
                fontSize=8,
                leading=10,
                textColor=colors.grey,
            )
        )
        content.append(source_note)
        content.append(Spacer(1, 0.2*inch))
        
        # Create four metric cards in a 2x2 grid
        metrics = [
            ('National Risk Index', nri_data.get('national_risk_index', {})),
            ('Expected Annual Loss', nri_data.get('expected_annual_loss', {})),
            ('Social Vulnerability', nri_data.get('social_vulnerability', {})),
            ('Community Resilience', nri_data.get('community_resilience', {})),
        ]
        
        # Create cards
        cards = [self.create_metric_card(title, metric) for title, metric in metrics]
        
        # Arrange in 2x2 grid using nested tables
        metric_grid_data = [
            [cards[0], cards[1]],
            [cards[2], cards[3]],
        ]
        
        metric_grid = Table(
            metric_grid_data,
            colWidths=[2.1 * inch, 2.1 * inch],
            rowHeights=[1.3 * inch, 1.3 * inch],
        )
        
        metric_grid.setStyle(
            TableStyle([
                ('VALIGN', (0, 0), (-1, -1), 'TOP'),
                ('ALIGN', (0, 0), (-1, -1), 'CENTER'),
                ('TOPPADDING', (0, 0), (-1, -1), 6),
                ('BOTTOMPADDING', (0, 0), (-1, -1), 6),
                ('LEFTPADDING', (0, 0), (-1, -1), 6),
                ('RIGHTPADDING', (0, 0), (-1, -1), 6),
            ])
        )
        
        content.append(metric_grid)
        content.append(Spacer(1, 0.3*inch))
        
        # Add hazard types table
        hazard_types = nri_data.get('hazard_types', {})
        if hazard_types:
            # Prepare table data
            table_rows = []
            
            # Process each hazard type
            hazard_names = {
                'avalanche': 'Avalanche',
                'coastal_flooding': 'Coastal Flooding',
                'tsunami': 'Tsunami',
                'volcanic_activity': 'Volcanic Activity',
                'cold_wave': 'Cold Wave',
                'drought': 'Drought',
                'earthquake': 'Earthquake',
                'hail': 'Hail',
                'heat_wave': 'Heat Wave',
                'hurricane': 'Hurricane',
                'ice_storm': 'Ice Storm',
                'landslide': 'Landslide',
                'lightning': 'Lightning',
                'riverine_flooding': 'Riverine Flooding',
                'strong_wind': 'Strong Wind',
                'tornado': 'Tornado',
                'wildfire': 'Wildfire',
                'winter_weather': 'Winter Weather',
            }
            
            for hazard_key, hazard_name in hazard_names.items():
                hazard_data = hazard_types.get(hazard_key, {})
                if hazard_data:
                    score = hazard_data.get('score')
                    rating = hazard_data.get('rating')
                    
                    if score is not None or rating:
                        table_rows.append([
                            Paragraph(hazard_name, self.data_style),
                            Paragraph(self.format_score(score), self.value_style),
                            Paragraph(self.format_rating(rating), self.data_style),
                        ])
            
            if table_rows:
                # Sort by rating priority (Very High -> Very Low)
                def rating_priority(rating: str | None) -> int:
                    if not rating:
                        return 0
                    rating_lower = rating.lower()
                    priority_map = {
                        'very_high': 7, 'very high': 7,
                        'high': 6,
                        'relatively_high': 5, 'relatively high': 5,
                        'moderate': 4,
                        'relatively_low': 3, 'relatively low': 3,
                        'low': 2,
                        'very_low': 1, 'very low': 1,
                    }
                    for key, val in priority_map.items():
                        if key in rating_lower:
                            return val
                    return 0
                
                table_rows.sort(key=lambda x: rating_priority(x[2].text if hasattr(x[2], 'text') else str(x[2])), reverse=True)
                
                # Add header row
                headers = [
                    Paragraph("Hazard Type", self.data_style),
                    Paragraph("Score", self.value_style),
                    Paragraph("Rating", self.data_style),
                ]
                table_rows.insert(0, headers)
                
                hazard_table = Table(
                    table_rows,
                    colWidths=[2.5 * inch, 1.5 * inch, 2.0 * inch],
                    repeatRows=1,
                )
                
                hazard_table.setStyle(
                    TableStyle([
                        ('BACKGROUND', (0, 0), (-1, 0), HexColor('#0F9ED5')),
                        ('TEXTCOLOR', (0, 0), (-1, 0), colors.white),
                        ('FONTNAME', (0, 0), (-1, 0), 'AvenirNext-Bold'),
                        ('ALIGN', (0, 0), (-1, 0), 'CENTER'),
                        ('ALIGN', (1, 1), (1, -1), 'RIGHT'),
                        ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
                        ('TOPPADDING', (0, 0), (-1, -1), 4),
                        ('BOTTOMPADDING', (0, 0), (-1, -1), 4),
                        ('GRID', (0, 0), (-1, -1), 0.5, HexColor('#BFBFBF')),
                        ('LINEBELOW', (0, 0), (-1, 0), 1, HexColor('#BFBFBF')),
                        ('WORDWRAP', (0, 0), (-1, -1), 'CJK'),
                    ])
                )
                
                # Add table caption
                table_number = self.state_manager.add_table(
                    "national_risk_index_hazards",
                    "Hazard Types Risk Assessment",
                    self.get_section_name()
                )
                caption = f"{table_number}: Hazard Types Risk Assessment"
                table_caption = Paragraph(caption, self.styles['TableCaption'])
                table_caption._bookmark_key = "table_national_risk_index_hazards"
                table_caption._bookmark_type = "table"
                content.append(table_caption)
                content.append(Spacer(1, 0.1*inch))
                content.append(hazard_table)
        
        return content

