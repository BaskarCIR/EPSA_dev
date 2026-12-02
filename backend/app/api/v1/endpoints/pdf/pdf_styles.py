"""
PDF Styles

Standalone style definitions for PDF generation.
Extracted from reports.py to eliminate dependencies in modular processors.
"""

from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.enums import TA_LEFT, TA_CENTER, TA_RIGHT, TA_JUSTIFY
from reportlab.lib.colors import HexColor
from reportlab.lib.units import inch
import os
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont

# Handle both relative and absolute imports
try:
    from .pdf_constants import COLORS, FONT_SIZES
except ImportError:
    # Fallback for direct execution
    from pdf_constants import COLORS, FONT_SIZES

def register_fonts():
    """Register the Avenir Next LT Pro fonts for use in PDF generation."""
    try:
        # Get the font directory relative to this file
        current_dir = os.path.dirname(__file__)
        font_dir = os.path.join(current_dir, '..', '..', '..', '..', 'static', 'fonts')
        
        # Register fonts
        pdfmetrics.registerFont(
            TTFont('AvenirNext-Roman',
                  os.path.join(font_dir, 'AvenirNextLTPro-Regular.ttf'))
        )
        pdfmetrics.registerFont(
            TTFont('AvenirNext-Bold',
                  os.path.join(font_dir, 'AvenirNextLTPro-Bold.ttf'))
        )
        pdfmetrics.registerFont(
            TTFont('AvenirNext-Italic',
                  os.path.join(font_dir, 'Avenir-Next-LT-Pro-Italic.ttf'))
        )
    except Exception as e:
        print(f"Warning: Could not register fonts: {e}")
        # Fallback to default fonts if custom fonts are not available

def create_pdf_styles():
    """
    Create and return a complete set of PDF styles.
    
    Returns:
        Dictionary containing all PDF styles needed for report generation
    """
    # Register custom fonts
    register_fonts()
    
    # Start with ReportLab's default styles
    styles = getSampleStyleSheet()
    
    # Add custom section title style
    styles.add(ParagraphStyle(
        name='SectionTitle',
        parent=styles['Normal'],
        fontName='AvenirNext-Bold',
        fontSize=FONT_SIZES['SECTION_TITLE'],
        leading=14,
        textColor=HexColor(COLORS['PRIMARY_BLUE']),
        spaceAfter=6
    ))
    
    # Add subsection title style
    styles.add(ParagraphStyle(
        name='SubsectionTitle',
        parent=styles['Normal'],
        fontName='AvenirNext-Bold',
        fontSize=FONT_SIZES['SUBSECTION_TITLE'],
        leading=13,
        textColor=HexColor(COLORS['PRIMARY_BLUE']),
        spaceBefore=3,
        spaceAfter=3,
    ))
    
    # Add definition paragraph style
    styles.add(ParagraphStyle(
        name='DefinitionParagraph',
        parent=styles['Normal'],
        fontName='AvenirNext-Roman',
        fontSize=FONT_SIZES['NORMAL'],
        leading=12,
        spaceBefore=3,
        spaceAfter=6,
        alignment=TA_JUSTIFY
    ))

    # Add recommendations title style
    styles.add(ParagraphStyle(
        name='RecommendationsTitle',
        parent=styles['Normal'],
        fontName='AvenirNext-Bold',
        fontSize=FONT_SIZES['SUBSECTION_TITLE'],
        leading=13,
        textColor=HexColor(COLORS['PRIMARY_BLUE']),
        spaceBefore=3,
        spaceAfter=3,
    ))

    # Add recommendation item style
    styles.add(ParagraphStyle(
        name='RecommendationItem',
        parent=styles['Normal'],
        fontName='AvenirNext-Roman',
        fontSize=FONT_SIZES['NORMAL'],
        leading=12,
        leftIndent=20,
        spaceBefore=1.5,
        spaceAfter=1.5,
        bulletIndent=10,
        bulletFontName='Symbol',
        alignment=TA_JUSTIFY
    ))

    # Add figure caption style
    styles.add(ParagraphStyle(
        name='FigureCaption',
        parent=styles['Normal'],
        fontName='AvenirNext-Italic', 
        fontSize=FONT_SIZES['CAPTION'],
        leading=12,
        alignment=TA_CENTER,
        spaceAfter=6
    ))
    
    # Add table caption style
    styles.add(ParagraphStyle(
        name='TableCaption',
        parent=styles['Normal'],
        fontName='AvenirNext-Bold', 
        fontSize=FONT_SIZES['CAPTION'],
        leading=12,
        alignment=TA_CENTER,
        spaceAfter=3
    ))

    # Add reference style for footer-like references
    styles.add(ParagraphStyle(
        name='ReferenceStyle',
        parent=styles['Normal'],
        fontName='AvenirNext-Roman',
        fontSize=FONT_SIZES['TINY'],
        leading=10,
        alignment=TA_LEFT,
        spaceBefore=1,
        spaceAfter=1,
        leftIndent=0.25*inch
    ))
    
    # Add table header style
    styles.add(ParagraphStyle(
        name='TableHeader',
        parent=styles['Normal'],
        fontName='AvenirNext-Bold',
        fontSize=FONT_SIZES['TABLE_HEADER'],
        leading=12,
        alignment=TA_CENTER,
        textColor=HexColor(COLORS['WHITE'])
    ))
    
    # Add table data style
    styles.add(ParagraphStyle(
        name='TableData',
        parent=styles['Normal'],
        fontName='AvenirNext-Roman',
        fontSize=FONT_SIZES['SMALL'],
        leading=11,
        alignment=TA_CENTER
    ))
    
    # Add header style for energy indicators
    styles.add(ParagraphStyle(
        name='HeaderStyle',
        parent=styles['Normal'],
        fontSize=10.5,
        leading=12,
        fontName='AvenirNext-Bold',
        alignment=TA_CENTER,
        textColor=HexColor(COLORS['WHITE'])
    ))
    
    # Add data style for energy indicators
    styles.add(ParagraphStyle(
        name='DataStyle',
        parent=styles['Normal'],
        fontName='AvenirNext-Roman',
        fontSize=FONT_SIZES['SMALL'],
        leading=11,
        alignment=TA_JUSTIFY
    ))
    
    # Add section header style for tables
    styles.add(ParagraphStyle(
        name='SectionHeaderStyle',
        parent=styles['Normal'],
        fontSize=10.5,
        leading=12,
        fontName='AvenirNext-Bold',
        alignment=TA_CENTER,
        textColor=HexColor(COLORS['WHITE'])
    ))
    
    # Add TOC/LOF/LOT specific styles
    styles.add(ParagraphStyle(
        name='TOCHeading1',
        parent=styles['Normal'],
        fontName='AvenirNext-Bold',
        fontSize=12,
        leading=16,
        leftIndent=0,
        rightIndent=0.5*inch,  # Add space for dots
        spaceAfter=6,
        textColor=HexColor('#0F9ED5')
    ))
    
    # Add subsection TOC style (indented, not bold)
    styles.add(ParagraphStyle(
        name='TOCHeading2',
        parent=styles['Normal'],
        fontName='AvenirNext-Roman',  # Not bold for subsections
        fontSize=11,
        leading=15,
        leftIndent=0.3*inch,  # Indent subsections
        rightIndent=0.5*inch,  # Add space for dots
        spaceAfter=4,
        textColor=HexColor('#0F9ED5')
    ))
    
    styles.add(ParagraphStyle(
        name='LOFEntry',
        parent=styles['Normal'],
        fontName='AvenirNext-Roman',
        fontSize=10,
        leading=14,
        leftIndent=0,
        rightIndent=0.5*inch,  # Add space for dots
        spaceAfter=3,
        textColor=HexColor('#333333')
    ))
    
    styles.add(ParagraphStyle(
        name='LOTEntry',
        parent=styles['Normal'],
        fontName='AvenirNext-Roman',
        fontSize=10,
        leading=14,
        leftIndent=0,
        rightIndent=0.5*inch,  # Add space for dots
        spaceAfter=3,
        textColor=HexColor('#333333')
    ))

    return styles

def get_default_table_style():
    """
    Get the default table style for consistent table formatting.
    
    Returns:
        List of table style commands
    """
    return [
        ('BACKGROUND', (0, 0), (-1, 0), HexColor(COLORS['HEADER_BLUE'])),
        ('TEXTCOLOR', (0, 0), (-1, 0), HexColor(COLORS['WHITE'])),
        ('ALIGN', (0, 0), (-1, -1), 'CENTER'),
        ('FONTNAME', (0, 0), (-1, 0), 'AvenirNext-Bold'),
        ('FONTSIZE', (0, 0), (-1, 0), FONT_SIZES['TABLE_HEADER']),
        ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
        ('TOPPADDING', (0, 0), (-1, -1), 6),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 6),
        ('GRID', (0, 0), (-1, -1), 0.5, HexColor(COLORS['BORDER_GRAY'])),
    ]

def get_energy_indicators_table_style():
    """
    Get table style specific for energy indicators tables.
    
    Returns:
        List of base table style commands
    """
    return [
        ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
        ('TOPPADDING', (0, 0), (-1, -1), 6),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 6),
        ('GRID', (0, 0), (-1, -1), 0.5, HexColor(COLORS['BORDER_GRAY'])),
    ] 