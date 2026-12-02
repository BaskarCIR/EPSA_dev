"""
PDF Cover Page Processor

Handles the creation of cover pages for PDF reports.
This processor extracts the exact cover page functionality from reports.py
to maintain the same visual appearance and behavior.
"""

import io
import logging
from typing import Any, Dict, Optional
from reportlab.lib.pagesizes import letter
from reportlab.lib.units import inch
from reportlab.lib import colors
from reportlab.lib.colors import HexColor
from reportlab.pdfgen import canvas
from reportlab.platypus import Image
from reportlab.lib.utils import ImageReader
try:
    from .pdf_models import ReportRequest
    from .pdf_constants import COLORS
    from .pdf_utils import decode_and_save_image
except ImportError:
    # Fallback for direct execution
    from pdf_models import ReportRequest
    from pdf_constants import COLORS
    from pdf_utils import decode_and_save_image
logger = logging.getLogger(__name__)

class CoverPageProcessor:
    """
    Processor for creating PDF cover pages.
    
    This class encapsulates the exact cover page functionality from the original
    reports.py implementation to ensure consistent visual appearance.
    """
    
    def __init__(self):
        """Initialize the cover page processor."""
        self.background_image_path = "app/static/images/cover_background.jpg"
        self.logo_image_path = "app/static/images/company_logo.png"
    
    def create_cover_page(self, canvas_obj: canvas.Canvas, doc: Any, request: ReportRequest) -> None:
        """
        Create a cover page with background image and blue overlay.
        
        This method exactly replicates the original create_cover_page function
        from reports.py to maintain visual consistency.
        
        Args:
            canvas_obj: ReportLab canvas object for drawing
            doc: Document object (can be None)
            request: ReportRequest containing project details
        """
        # Save state
        canvas_obj.saveState()
        
        try:
            # Draw background image - exact same path as original
            canvas_obj.drawImage(self.background_image_path,
                                0, 0,
                                width=letter[0],
                                height=letter[1],
                                preserveAspectRatio=False)
        except Exception as e:
            logger.warning(f"Could not load cover background image: {e}")
            # Draw a light background as fallback
            canvas_obj.setFillColor(colors.lightgrey)
            canvas_obj.rect(0, 0, letter[0], letter[1], fill=True, stroke=False)
        
        # Create semi-transparent blue overlay - exact same as original
        canvas_obj.setFillColor(HexColor('#0099CC'))
        canvas_obj.setFillAlpha(0.8)  # 80% opacity for better visibility
        
        # Set overlay box dimensions to full width - EXACT SAME AS ORIGINAL
        box_width = letter[0] * 0.8  # 80% of page width
        box_height = 1.2*inch
        x_position = 0  # Start from left edge
        y_position = 5*inch
        
        # Draw the filled rectangle without border
        canvas_obj.rect(x_position, y_position, box_width, box_height, fill=True, stroke=False)
        
        # Reset opacity for text
        canvas_obj.setFillAlpha(1)
        
        # Add project details with white text - EXACT SAME AS ORIGINAL
        canvas_obj.setFillColor(colors.white)
        
        # Project name in large text - centered in the box - EXACT SAME AS ORIGINAL
        canvas_obj.setFont("AvenirNext-Bold", 22)
        x_text = x_position + 20
        canvas_obj.drawString(x_text, y_position + 0.7*inch, request.projectName.upper())
        
        # Project capacity and location in smaller text - centered
        canvas_obj.setFont("AvenirNext-Roman", 16)
        details_text = ""
        if request.projectCapacity:
            details_text = f"{request.projectCapacity}, "
        
        # Check if there are multiple counties - if so, show only state code
        state_code_for_location = None
        has_multiple_counties = False
        
        if request.sections:
            for section in request.sections:
                if (section.sectionName == "county-sentiment-analysis" or 
                    any(keyword in section.sectionName.lower() for keyword in ['county', 'sentiment'])):
                    if section.multiCountySentimentData and section.multiCountySentimentData.counties:
                        counties = section.multiCountySentimentData.counties
                        # A hybrid lists the same county once per technology; only distinct counties count.
                        distinct = {(c.county.strip().lower(), c.state.strip().lower()) for c in counties}
                        if len(distinct) > 1:
                            has_multiple_counties = True
                            # Get state code from first county (all should have same state)
                            if counties and len(counties) > 0:
                                state_code_for_location = counties[0].state
                            break
                    elif section.countySentimentData:
                        # Single county - check if we should still extract state
                        # For now, keep full location for single county
                        pass
        
        if has_multiple_counties and state_code_for_location:
            # Multiple counties - show only state code
            details_text += state_code_for_location
        else:
            # Single county or no county data - show full location
            details_text += request.location
        
        canvas_obj.drawString(x_text, y_position + 0.2*inch, details_text)

        if request.companyLogo:
            try:
                # Add "Prepared for" text first
                canvas_obj.setFont("AvenirNext-Bold", 16)
                canvas_obj.setFillColor(colors.white)
                canvas_obj.drawString(x_text, 1.5*inch, "Prepared for")  # Position just above the logo
                # Get the image stream
                companyLogo_img_stream = decode_and_save_image(request.companyLogo)
                # Create an ImageReader from the stream
                img_reader = ImageReader(companyLogo_img_stream)
                  # Get original image size
                img_width, img_height = img_reader.getSize()
                aspect_ratio = img_width / float(img_height)
                
                # Set target dimensions while maintaining aspect ratio
                target_height = 0.75*inch  # Default height (reduced from 1 inch)
                max_height = 1*inch  # Maximum allowed height
                
                # Ensure height doesn't exceed maximum
                target_height = min(target_height, max_height)
                target_width = target_height * aspect_ratio
                
                # If it's a square or nearly square logo (aspect ratio between 0.9 and 1.1)
                if 0.9 <= aspect_ratio <= 1.1:
                    target_width = target_height  # Make it square while respecting height constraints
                
                
                
                # Draw the image using ImageReader
                canvas_obj.drawImage(img_reader,
                                x_text,  # Left margin
                                0.5*inch,  # Bottom margin
                                width=target_width,
                                height=target_height,
                                mask='auto',  # This helps with transparency
                                preserveAspectRatio=True)  # Maintain aspect ratio
            except Exception as e:
                logger.error(f"Error drawing company logo: {str(e)}")
                logger.error(f"Base64 data prefix: {request.companyLogo[:50]}...")  # Log prefix for debugging
            
        
        # Restore state
        canvas_obj.restoreState()
    
    def set_background_image_path(self, path: str) -> None:
        """Set custom background image path."""
        self.background_image_path = path
    
    def set_logo_image_path(self, path: str) -> None:
        """Set custom logo image path."""
        self.logo_image_path = path

# Standalone function for backward compatibility
def create_cover_page(canvas_obj: canvas.Canvas, doc: Any, request: ReportRequest) -> None:
    """
    Standalone function that exactly replicates the original reports.py create_cover_page.
    
    This function provides a drop-in replacement for the original function
    while using the modular CoverPageProcessor internally.
    
    Args:
        canvas_obj: ReportLab canvas object for drawing
        doc: Document object (can be None)
        request: ReportRequest containing project details
    """
    processor = CoverPageProcessor()
    processor.create_cover_page(canvas_obj, doc, request)