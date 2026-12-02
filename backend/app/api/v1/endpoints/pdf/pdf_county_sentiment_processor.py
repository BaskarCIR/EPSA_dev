"""
County Sentiment Analysis PDF Processor

Processes county sentiment analysis sections with EXACT same logic as reports.py.
Includes sentiment analysis parsing, references processing, and KeepTogether wrapper.
Supports both single and multiple counties.
"""

import io
import logging
import re
from typing import List, Optional
from reportlab.platypus import Flowable, Paragraph, Spacer, Image, Table, TableStyle, KeepTogether, PageBreak
from reportlab.lib.units import inch
from reportlab.lib.enums import TA_CENTER, TA_JUSTIFY
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib import colors

def _ensure_sentence_ending(text: str) -> str:
    """Ensure paragraph ends with sentence punctuation; preserve DB trailing periods."""
    t = (text or "").strip()
    if not t:
        return t
    if re.search(r'[.!?…]\s*$', t):
        return t
    last = t[-1]
    if last.isalnum():
        return f"{t}."
    if last == '"' and len(t) >= 2 and t[-2].isalnum():
        return f'{t[:-1]}."'
    return t


def clean_summary_text(text: str) -> str:
    """
    Clean summary text by removing prefixes, leading punctuation, and references section.
    Same logic as frontend cleanSummaryText function.
    """
    if not text or not isinstance(text, str):
        return ''
    
    cleaned = text
    
    # Remove "Summary:" prefix if present (case insensitive)
    cleaned = re.sub(r'^Summary:\s*', '', cleaned, flags=re.IGNORECASE)
    
    # Remove leading short fragments (1-4 characters: letters, numbers, or mixed) 
    # followed by comma, space, or punctuation
    # This handles cases like "di,", "20,", "a,", "2025,", etc.
    cleaned = re.sub(r'^[a-zA-Z0-9]{1,4}[\s,.)(\-–—]+\s*', '', cleaned, flags=re.IGNORECASE)
    
    # Remove leading punctuation and whitespace (commas, parentheses, periods, etc.)
    cleaned = re.sub(r'^[\s,.)(\-–—]+\s*', '', cleaned)
    
    # Additional pass: Remove any remaining short word fragments at the start
    # that are followed by comma or punctuation (handles edge cases)
    cleaned = re.sub(r'^[a-zA-Z]{1,3}[\s,.)(\-–—]+\s*', '', cleaned, flags=re.IGNORECASE)
    
    # Remove everything from "References:" onwards (case insensitive)
    references_match = re.search(r'\n?\s*References:\s*', cleaned, re.IGNORECASE)
    if references_match:
        cleaned = cleaned[:references_match.start()]
    
    cleaned = cleaned.strip()
    # Do not strip trailing periods (they reflect DB copy); trim stray trailing comma only
    if re.search(r',\s*$', cleaned) and not re.search(r'\d,\s*$', cleaned):
        cleaned = re.sub(r',\s*$', '', cleaned).strip()

    # Capitalize first letter if the text starts with lowercase
    if cleaned and re.match(r'^[a-z]', cleaned):
        cleaned = cleaned[0].upper() + cleaned[1:]

    return _ensure_sentence_ending(cleaned)

# Handle both relative and absolute imports
try:
    from .pdf_base_processor import BasePDFProcessor
    from .pdf_numbering_manager import DocumentStateManager
    from .pdf_models import Section, CountySentimentData, MultiCountySentimentData
    from .pdf_utils import generate_sentiment_badge
except ImportError:
    # Fallback for direct execution
    from pdf_base_processor import BasePDFProcessor
    from pdf_numbering_manager import DocumentStateManager
    from pdf_models import Section, CountySentimentData, MultiCountySentimentData
    from pdf_utils import generate_sentiment_badge

logger = logging.getLogger(__name__)


def _module_projects_phrase_for_pdf(module_used: Optional[str]) -> str:
    """Match web CountySentimentAnalysis module copy for the no-articles fallback line."""
    m = (module_used or "solar").lower().strip()
    if m == "bess":
        return "BESS projects"
    if m == "datacenter":
        return "data center projects"
    return "solar energy projects"


def _is_placeholder_or_empty_summary(summary: Optional[str]) -> bool:
    """Align with web: treat backend filler / empty as no usable summary."""
    if not summary or not str(summary).strip():
        return True
    text = str(summary).strip().lower()
    if "usable scraped text was available for" in text:
        return True
    if "no usable scraped text was available for" in text:
        return True
    return False


class CountySentimentProcessor(BasePDFProcessor):
    """
    Processor for County Sentiment Analysis sections.
    
    Supports both single and multiple counties.
    Uses EXACT same logic as reports.py with zero changes.
    """
    
    def get_section_name(self) -> str:
        return "county-sentiment-analysis"
    
    def get_section_title(self) -> str:
        return "County Sentiment Analysis"
    
    def _process_single_county(self, sentiment_data: CountySentimentData, county_number: Optional[int] = None) -> List[Flowable]:
        """
        Process a single county's sentiment data with ALL the same logic as before.
        Returns content for one county.
        
        Args:
            sentiment_data: CountySentimentData object
            county_number: Optional number for multi-county format (1, 2, 3, etc.)
        """
        county_content = []
        
        module_title = None
        if getattr(sentiment_data, "module_used", None):
            m = str(sentiment_data.module_used).lower().strip()
            if m == "bess":
                module_title = "BESS"
            elif m == "datacenter":
                module_title = "Data Center"
            else:
                module_title = "Solar"

        # Add county number and name if multi-county
        if county_number is not None:
            if module_title:
                county_info = f"{county_number}. {module_title} - {sentiment_data.county}, {sentiment_data.state}"
            else:
                county_info = f"{county_number}. {sentiment_data.county}, {sentiment_data.state}"
        else:
            if module_title:
                county_info = f"{module_title} - {sentiment_data.county}, {sentiment_data.state}"
            else:
                county_info = f"{sentiment_data.county}, {sentiment_data.state}"
        
        county_content.append(Paragraph(county_info, self.styles['RecommendationsTitle']))
        county_content.append(Spacer(1, 0.05*inch))
        
        # Extract overall sentiment from the analysis text (EXACT same as reports.py)
        def extract_sentiment(text: str) -> str:
            # Match Positive, Negative, Neutral, or anything starting with "Limit" (Limited, Limited Data, etc.)
            match = re.search(r'Overall Sentiment\s*[:\-]?\s*(Positive|Negative|Neutral|Limited(?:\s+Data)?)', text, re.IGNORECASE)
            if match:
                sentiment = match.group(1)
                # Normalize Limited Data variations
                if sentiment.lower().startswith("limit"):
                    return "Limited Data"
                return sentiment.capitalize()
            return "Unknown"
        
        # Get overall sentiment (EXACT same as reports.py)
        if sentiment_data and sentiment_data.sentiment_analysis:
            overall_sentiment = extract_sentiment(sentiment_data.sentiment_analysis)
        else:
            overall_sentiment = "Unknown"
        
        # Check if sentiment is Limited Data
        is_limited_data = overall_sentiment.lower().startswith("limit")
        
        # Helper function to convert state code to full state name
        def get_full_state_name(state_code: str) -> str:
            """Convert state code to full state name"""
            state_code_to_name = {
                "AL": "Alabama", "AK": "Alaska", "AZ": "Arizona", "AR": "Arkansas",
                "CA": "California", "CO": "Colorado", "CT": "Connecticut", "DE": "Delaware",
                "FL": "Florida", "GA": "Georgia", "HI": "Hawaii", "ID": "Idaho",
                "IL": "Illinois", "IN": "Indiana", "IA": "Iowa", "KS": "Kansas",
                "KY": "Kentucky", "LA": "Louisiana", "ME": "Maine", "MD": "Maryland",
                "MA": "Massachusetts", "MI": "Michigan", "MN": "Minnesota", "MS": "Mississippi",
                "MO": "Missouri", "MT": "Montana", "NE": "Nebraska", "NV": "Nevada",
                "NH": "New Hampshire", "NJ": "New Jersey", "NM": "New Mexico", "NY": "New York",
                "NC": "North Carolina", "ND": "North Dakota", "OH": "Ohio", "OK": "Oklahoma",
                "OR": "Oregon", "PA": "Pennsylvania", "RI": "Rhode Island", "SC": "South Carolina",
                "SD": "South Dakota", "TN": "Tennessee", "TX": "Texas", "UT": "Utah",
                "VT": "Vermont", "VA": "Virginia", "WA": "Washington", "WV": "West Virginia",
                "WI": "Wisconsin", "WY": "Wyoming", "DC": "District of Columbia"
            }
            normalized_code = state_code.upper().strip()
            return state_code_to_name.get(normalized_code, state_code)
        
        # Create sentiment infographic (circular badge) - EXACT same logic as reports.py
        try:
            sentiment_buffer = generate_sentiment_badge(overall_sentiment)
            
            # Add sentiment badge to PDF (EXACT same as reports.py)
            page_width = letter[0] - 1.5*inch
            badge_size = 2*inch  # Fixed size for circular badge
            
            sentiment_img = Image(sentiment_buffer, width=badge_size, height=badge_size)
            
            # Center the image (EXACT same as reports.py)
            center_table = Table([[sentiment_img]], colWidths=[page_width])
            center_table.setStyle(TableStyle([('ALIGN', (0, 0), (-1, -1), 'CENTER')]))
            county_content.append(center_table)
            county_content.append(Spacer(1, 0.05*inch))
            
            # Add centered "Overall Sentiment" label (EXACT same as reports.py)
            county_content.append(Paragraph("Overall Sentiment", 
                                        ParagraphStyle('CenteredTitle', 
                                                     parent=self.styles['RecommendationsTitle'],
                                                     alignment=TA_CENTER)))
            county_content.append(Spacer(1, 0.075*inch))
            
        except Exception as e:
            logger.warning(f"Failed to generate sentiment badge: {e}")
            # Fallback if chart generation fails (EXACT same as reports.py)
            county_content.append(Paragraph(f"Overall Sentiment: {overall_sentiment}", 
                                        self.styles['RecommendationsTitle']))
            county_content.append(Spacer(1, 0.075*inch))
        
        # Parse and structure sentiment analysis with improved formatting (EXACT same as reports.py)
        if sentiment_data and sentiment_data.sentiment_analysis:
            # If sentiment is Limited Data, show limited data message instead of time periods
            if is_limited_data:
                # Get full state name
                state_code = sentiment_data.state if sentiment_data else "Unknown"
                full_state_name = get_full_state_name(state_code)
                county_name = sentiment_data.county if sentiment_data else "Unknown"
                
                # Add limited data message
                limited_data_message = (
                    f"Our data for {county_name}, {full_state_name} is currently in an early stage. "
                    "We're in the process of collecting more sources, which will allow for stronger, "
                    "more reliable analysis moving forward."
                )
                county_content.append(Paragraph(limited_data_message, self.styles['DefinitionParagraph']))
                county_content.append(Spacer(1, 0.075*inch))
            else:
                # Original logic for non-limited data
                analysis_lines = sentiment_data.sentiment_analysis.split('\n')
                
                # Parse content into structured sections (EXACT same logic as reports.py)
                sections_data = {}
                current_section = None
                current_summary = ""
                current_references = []
                in_summary = False
                in_references = False
                
                # First pass: Parse and organize content (EXACT same as reports.py)
                for line in analysis_lines:
                    line = line.strip()
                    if not line:
                        continue
                    
                    # Check for time period headers (direct format like "3 months", "6 months", "3 years")
                    if line in ["3 months", "6 months", "3 years", "1 year"]:
                        # Save previous section if exists
                        if current_section and (current_summary or current_references):
                            sections_data[current_section] = {
                                'summary': current_summary,
                                'references': current_references
                            }
                        
                        # Set new section
                        current_section = "3 years" if line == "1 year" else line
                        current_summary = ""
                        current_references = []
                        in_summary = False
                        in_references = False
                        
                    elif line.startswith("Summary"):
                        in_summary = True
                        in_references = False
                        # Extract summary content if on same line (usually it's not)
                        summary_content = line.replace("Summary:", "").strip()
                        if summary_content:
                            current_summary = summary_content
                        else:
                            current_summary = ""  # Reset for multi-line summary
                            
                    elif line == "References:" or line.startswith("References"):
                        in_summary = False
                        in_references = True
                        
                    elif line.startswith("Overall Sentiment"):
                        # End of section data, save current section
                        if current_section and (current_summary or current_references):
                            sections_data[current_section] = {
                                'summary': current_summary,
                                'references': current_references
                            }
                        break
                        
                    elif current_section:
                        if in_summary:
                            # Add to summary content
                            if current_summary:
                                current_summary += " " + line
                            else:
                                current_summary = line
                        elif in_references and ("URL:" in line):
                            # Parse URL from reference (handle various formats)
                            if "URL:" in line:
                                url = line.split("URL:")[-1].strip()
                                if url:
                                    current_references.append({'url': url, 'date': None})
                        elif in_references and ("Date:" in line):
                            # Parse date for the last reference
                            if "Date:" in line:
                                date = line.split("Date:")[-1].strip()
                                if current_references and date and date != "No Date":
                                    current_references[-1]['date'] = date
                        elif not in_references and not line.startswith("-") and not line.startswith("Article Name:"):
                            # Additional content (likely part of summary)
                            if current_summary:
                                current_summary += " " + line
                            else:
                                current_summary = line
                
                # Save final section if it exists (EXACT same as reports.py)
                if current_section and (current_summary or current_references):
                    sections_data[current_section] = {
                        'summary': current_summary,
                        'references': current_references
                    }
                
                # Second pass: Render sections with content only (EXACT same as reports.py)
                mod_phrase = _module_projects_phrase_for_pdf(getattr(sentiment_data, "module_used", None))
                no_articles_template = (
                    "No news articles specifically related to {projects}, permitting, or policy changes "
                    "were found for this time period."
                )

                for section_key in ["3 months", "6 months", "3 years"]:
                    if section_key in sections_data:
                        section_info = sections_data[section_key]
                        
                        # Check if section has references
                        has_references = section_info.get('references') and len(section_info['references']) > 0
                        
                        if section_key == "3 months":
                            title = "3 Month Analysis:"
                        elif section_key == "6 months":
                            title = "6 Month Analysis:"
                        else:
                            title = "3 Year Analysis:"

                        # If no references, show "No news articles..." message (matching website behavior)
                        if not has_references:
                            county_content.append(Paragraph(title, self.styles['RecommendationsTitle']))
                            county_content.append(Spacer(1, 0.025*inch))
                            county_content.append(
                                Paragraph(
                                    no_articles_template.format(projects=mod_phrase),
                                    self.styles['DefinitionParagraph'],
                                )
                            )
                            county_content.append(Spacer(1, 0.075*inch))
                        else:
                            # Has references - show summary and references (only if summary is valid)
                            summary_text = section_info['summary'].lower() if section_info['summary'] else ""
                            has_no_articles = any(phrase in summary_text for phrase in [
                                "no news articles", 
                                "no articles", 
                                "have been no news articles",
                                "there have been no",
                                "were found for the period",
                                "no relevant articles"
                            ])
                            
                            # Check if summary is NaN or empty
                            is_nan_or_empty = (
                                not section_info['summary'] or 
                                not section_info['summary'].strip() or 
                                section_info['summary'].strip().lower() == "nan"
                            )
                            placeholder_summary = _is_placeholder_or_empty_summary(section_info.get('summary'))

                            if placeholder_summary or has_no_articles or is_nan_or_empty:
                                # Match web: hide references when summary is not meaningful
                                county_content.append(Paragraph(title, self.styles['RecommendationsTitle']))
                                county_content.append(Spacer(1, 0.025*inch))
                                county_content.append(
                                    Paragraph(
                                        no_articles_template.format(projects=mod_phrase),
                                        self.styles['DefinitionParagraph'],
                                    )
                                )
                                county_content.append(Spacer(1, 0.075*inch))
                            elif (
                                section_info['summary'] and 
                                section_info['summary'].strip() and 
                                not has_no_articles and
                                not is_nan_or_empty
                            ):
                                
                                county_content.append(Paragraph(title, self.styles['RecommendationsTitle']))
                                county_content.append(Spacer(1, 0.025*inch))
                                
                                # Add summary - clean it first (same as frontend)
                                cleaned_summary = clean_summary_text(section_info['summary'])
                                county_content.append(Paragraph(cleaned_summary, self.styles['DefinitionParagraph']))
                                county_content.append(Spacer(1, 0.05*inch))
                                
                                # Add references as footer-style (EXACT same as reports.py)
                                if section_info['references']:
                                    # Add References header
                                    county_content.append(Paragraph("References", self.styles['RecommendationsTitle']))
                                    county_content.append(Spacer(1, 0.025*inch))
                                    
                                    for ref in section_info['references']:
                                        if ref.get('url'):
                                            ref_text = f'<link href="{ref["url"]}" color="blue">{ref["url"]}</link>'
                                            if ref.get('date') and ref['date'] != "No Date":
                                                ref_text += f", {ref['date']}"
                                            county_content.append(Paragraph(ref_text, self.styles['ReferenceStyle']))
                                    
                                    county_content.append(Spacer(1, 0.075*inch))
                
                # Fallback: if no sections were added, show the raw analysis (EXACT same as reports.py)
                def has_meaningful_content(section_key):
                    if section_key not in sections_data:
                        return False
                    section_info = sections_data[section_key]
                    if not section_info['summary'] or not section_info['summary'].strip():
                        return False
                    summary_text = section_info['summary'].lower()
                    has_no_articles = any(phrase in summary_text for phrase in [
                        "no news articles", "no articles", "have been no news articles",
                        "there have been no", "were found for the period", "no relevant articles"
                    ])
                    is_nan = section_info['summary'].strip().lower() == "nan"
                    return not has_no_articles and not is_nan
                
                if not any(has_meaningful_content(section_key) for section_key in ["3 months", "6 months", "3 years"]):
                    logger.info("No valid sections found, showing fallback content")
                    county_content.append(Paragraph("Analysis Summary:", self.styles['RecommendationsTitle']))
                    county_content.append(Spacer(1, 0.025*inch))
                    # Show the raw sentiment analysis as fallback
                    county_content.append(Paragraph(sentiment_data.sentiment_analysis, self.styles['DefinitionParagraph']))
                    county_content.append(Spacer(1, 0.075*inch))
        else:
            # Add placeholder content if no sentiment data is available (EXACT same as reports.py)
            county_content.append(Paragraph("Sentiment analysis data is currently being processed. Please check back later for detailed analysis including month-by-month sentiment trends and references.", self.styles['DefinitionParagraph']))
            county_content.append(Spacer(1, 0.075*inch))
        
        return county_content
    
    def process_section(self, section: Section) -> List[Flowable]:
        """
        Process County Sentiment Analysis section.
        Handles both single county (legacy) and multiple counties.
        
        Returns:
            List containing KeepTogether flowables
        """
        logger.info("=== COUNTY SENTIMENT PROCESSOR ===")
        
        # Create county sentiment analysis content
        county_sentiment_content = []
        
        # Add numbered section title with bookmark attachment
        section_number = self.start_section()
        
        # Create section title paragraph and attach bookmark information
        section_title = Paragraph(f"{section_number}. County Sentiment Analysis", self.styles['SectionTitle'])
        section_title._bookmark_key = "section_county_sentiment_analysis"
        section_title._bookmark_type = "section"
        county_sentiment_content.append(section_title)
        
        # Add static explanation right after header
        explanation_text = ("EPSA analyzes local news articles and national archives relevant to energy projects. "
                          "Based on this information, along with regional policies, an AI model generates a sentiment "
                          "analysis assessing development risk.")
        county_sentiment_content.append(Paragraph(explanation_text, self.styles['DefinitionParagraph']))
        county_sentiment_content.append(Spacer(1, 0.075*inch))
        
        # Check for multiple counties first (new format)
        if section.multiCountySentimentData and section.multiCountySentimentData.counties:
            counties = section.multiCountySentimentData.counties
            logger.info(f"Processing {len(counties)} counties for sentiment analysis")
            
            # Process each county with numbering
            for idx, county_data in enumerate(counties, start=1):
                county_content = self._process_single_county(county_data, county_number=idx)
                county_sentiment_content.extend(county_content)
                
                # Add spacing between counties (except after last one)
                if idx < len(counties):
                    county_sentiment_content.append(Spacer(1, 0.2*inch))
        
        # Fallback to single county (legacy format)
        elif section.countySentimentData:
            logger.info("Processing single county (legacy format)")
            county_content = self._process_single_county(section.countySentimentData, county_number=None)
            county_sentiment_content.extend(county_content)
        else:
            # No data available
            logger.warning("No county sentiment data available")
            county_sentiment_content.append(Paragraph("[County Data Not Available]", self.styles['RecommendationsTitle']))
            county_sentiment_content.append(Spacer(1, 0.075*inch))
        
        # Add disclaimer at the end of the County Sentiment Analysis section
        county_sentiment_content.append(Spacer(1, 0.3*inch))
        disclaimer = (
            "Note: This county sentiment analysis has been conducted based on available data sources including "
            "county townhall meeting minutes, relevant ordinances, and local news articles. The overall sentiment "
            "reflects the general attitude toward the selected energy module and associated policies within the "
            "specified timeframes. It is recommended to consult with local authorities for the most current information "
            "regarding local policies and community sentiment."
        )
        
        # Use italic style for the disclaimer note
        italic_style = ParagraphStyle(
            'DisclaimerStyle',
            parent=self.styles['DefinitionParagraph'],
            fontName='AvenirNext-Italic',
            fontSize=10,
            leading=12,
            alignment=TA_JUSTIFY,
            leftIndent=0.25*inch,
            rightIndent=0.25*inch,
            spaceBefore=6,
            spaceAfter=6
        )
        county_sentiment_content.append(Paragraph(disclaimer, italic_style))
        
        logger.info(f"=== COUNTY SENTIMENT COMPLETED - {len(county_sentiment_content)} content items ===")
        
        # Return content wrapped in KeepTogether
        return [KeepTogether(county_sentiment_content)]
