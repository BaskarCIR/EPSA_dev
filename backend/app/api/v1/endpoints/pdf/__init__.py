"""
PDF Generation Package

Clean, modular PDF generation system for EPSA reports.
Provides independent, reusable components for generating PDF sections
with automatic numbering and working TOC/LOF/LOT functionality.

Main Components:
- DocumentStateManager: Manages section, figure, and table numbering
- BasePDFProcessor: Abstract base class for section processors  
- ExecutiveSummaryProcessor: Processes executive summary sections
- CompleteTOCDocTemplate: Enhanced template with separate TOC/LOF/LOT support
- PDF Models, Constants, Utils, and Styles: Supporting modules

Usage:
    from pdf import DocumentStateManager, ExecutiveSummaryProcessor, create_pdf_styles
    from pdf.pdf_report_integration import create_modular_pdf_report
    
    # Replace your existing reports.py function with:
    return create_modular_pdf_report(request, county_sentiment_references_by_page)
"""

from .pdf_numbering_manager import DocumentStateManager, NumberedItem, SectionInfo, ItemType
from .pdf_base_processor import BasePDFProcessor
from .pdf_executive_summary_processor import ExecutiveSummaryProcessor
from .pdf_county_sentiment_processor import CountySentimentProcessor
from .pdf_electrical_infrastructure_processor import ElectricalInfrastructureProcessor
from .pdf_cover_page_processor import CoverPageProcessor, create_cover_page
from .pdf_simple_toc_integration import create_complete_toc_report
from .pdf_models import (
    Section, ExecutiveSummaryData, ReportRequest, 
    TableRow, EnvironmentalData, ParcelData,
    SolarResourceData, MeteorologicalData
)
from .pdf_constants import (
    TARGET_WIDTH, TARGET_HEIGHT, CATEGORY_COLOR_MAP, 
    SECTION_ORDER, COLORS, FONT_SIZES, SPACING, PAGE_LAYOUT
)
from .pdf_utils import (
    decode_and_save_image, format_value, 
    generate_power_generation_treemap_plotly,
    generate_power_generation_treemap,  # Browser-free implementation
    generate_solar_ghi_chart, generate_bar_chart,
    generate_sentiment_badge,
    sort_sections_by_frontend_order
)
from .pdf_treemap_generator import generate_power_generation_treemap as generate_treemap_browser_free
from .pdf_styles import create_pdf_styles, get_default_table_style

__version__ = "1.0.0"
__author__ = "EPSA Development Team"

# Main exports for easy importing
__all__ = [
    # Core classes
    'DocumentStateManager',
    'BasePDFProcessor',
    'ExecutiveSummaryProcessor',
    'ElectricalInfrastructureProcessor',
    'CoverPageProcessor',
    'create_cover_page',
    'create_complete_toc_report',
    
    # Models
    'Section',
    'ExecutiveSummaryData', 
    'ReportRequest',
    'TableRow',
    'EnvironmentalData',
    'ParcelData',
    'SolarResourceData',
    'MeteorologicalData',
    
    # Constants
    'TARGET_WIDTH',
    'TARGET_HEIGHT',
    'CATEGORY_COLOR_MAP',
    'SECTION_ORDER',
    'COLORS',
    'FONT_SIZES',
    'SPACING',
    'PAGE_LAYOUT',
    
    # Utilities
    'decode_and_save_image',
    'format_value',
    'generate_power_generation_treemap_plotly',  # Deprecated - kept for backward compatibility
    'generate_power_generation_treemap',  # Browser-free implementation (recommended)
    'generate_treemap_browser_free',  # Alias for browser-free implementation
    'generate_solar_ghi_chart',
    'generate_bar_chart',
    'sort_sections_by_frontend_order',
    
    # Styles
    'create_pdf_styles',
    'get_default_table_style',
    
    # Data types
    'NumberedItem',
    'SectionInfo',
    'ItemType'
] 