"""
PDF Document State Manager

Manages section, figure, and table numbering throughout the PDF generation process.
Tracks page numbers, cross-references, and maintains state for TOC/LOF/LOT generation.
"""

from typing import Dict, List, Optional, Tuple, Any
from dataclasses import dataclass
from enum import Enum
import logging

logger = logging.getLogger(__name__)

class ItemType(Enum):
    """Types of numbered items in the document"""
    SECTION = "section"
    FIGURE = "figure"
    TABLE = "table"
    EQUATION = "equation"

@dataclass
class NumberedItem:
    """Represents a numbered item (section, figure, or table) with page tracking."""
    number: str
    title: str
    page_number: Optional[int] = None
    section_context: Optional[str] = None
    bookmark_id: Optional[str] = None  # Add bookmark ID for internal linking

@dataclass
class SectionInfo:
    """Information about a document section"""
    number: str  # e.g., "1", "2.1", "3.2.1"
    title: str
    page_number: Optional[int] = None
    subsection_count: int = 0
    figure_count: int = 0
    table_count: int = 0

class DocumentStateManager:
    """
    Manages document state including section, figure, and table numbering.
    Tracks all numbered items for generating Table of Contents, List of Figures, 
    and List of Tables with internal linking support.
    """
    
    def __init__(self):
        # Core numbering state
        self.current_section = 0
        self.current_subsection = 0
        self.current_figure = 0
        self.current_table = 0
        
        # Section hierarchy tracking
        self.section_stack: List[int] = []  # For nested sections like 1.2.3
        self.sections: Dict[str, SectionInfo] = {}
        
        # Item tracking for TOC/LOF/LOT
        self.all_items: List[NumberedItem] = []
        self.figures: List[NumberedItem] = []
        self.tables: List[NumberedItem] = []
        
        # Cross-reference tracking
        self.references: Dict[str, NumberedItem] = {}
        
        # Page tracking (will be populated during/after PDF build)
        self.page_mappings: Dict[str, int] = {}
        
        # Current section context for figure/table numbering
        self.current_section_key: Optional[str] = None
        
        # Bookmark tracking for internal linking
        self.bookmarks = {}  # bookmark_id -> NumberedItem
        self.registered_bookmarks = {}  # Canvas-level bookmarks for TOC/LOF/LOT
        
    def start_section(self, section_name: str, title: str, level: int = 1) -> str:
        """
        Start a new section and return the section number.
        Creates a bookmark for internal linking.
        
        Args:
            section_name: Internal name for the section (e.g., "executive-summary")
            title: Display title for the section (e.g., "Executive Summary")
            level: Section level (1 for main sections, 2 for subsections, etc.)
            
        Returns:
            Section number string (e.g., "1", "1.1", "2")
        """
        if level == 1:
            self.current_section += 1
            section_number = str(self.current_section)
            # Reset subsection counters
            self.section_stack = [self.current_section]
        else:
            # Handle subsections
            while len(self.section_stack) < level:
                self.section_stack.append(0)
            if len(self.section_stack) >= level:
                self.section_stack = self.section_stack[:level]
            
            self.section_stack[level-1] += 1
            section_number = ".".join(str(n) for n in self.section_stack)
        
        # Create bookmark ID for internal linking
        bookmark_id = f"section_{section_name}"
        
        # Store section info
        section_info = SectionInfo(
            number=section_number,
            title=title,
            figure_count=0,
            table_count=0
        )
        self.sections[section_name] = section_info
        
        # Track for TOC with bookmark
        item = NumberedItem(
            number=section_number,
            title=title,
            section_context=section_name,
            bookmark_id=bookmark_id
        )
        self.all_items.append(item)
        self.bookmarks[bookmark_id] = item
        
        logger.info(f"Started section {section_number}: {title} (bookmark: {bookmark_id})")
        return section_number
    
    def add_figure(self, figure_id: str, title: str, section_name: Optional[str] = None) -> str:
        """
        Add a figure and return the figure number.
        Creates a bookmark for internal linking.
        
        Args:
            figure_id: Unique identifier for the figure
            title: Figure title/caption
            section_name: Which section this figure belongs to
            
        Returns:
            Figure number string (e.g., "Figure 1.1")
        """
        self.current_figure += 1
        
        # Get current section context
        current_section = section_name or (list(self.sections.keys())[-1] if self.sections else None)
        
        if current_section and current_section in self.sections:
            # Section-based numbering: Figure 1.1, 1.2, etc.
            section_info = self.sections[current_section]
            section_info.figure_count += 1
            figure_number = f"Figure {section_info.number}.{section_info.figure_count}"
        else:
            # Global numbering: Figure 1, 2, etc.
            figure_number = f"Figure {self.current_figure}"
        
        # Create bookmark ID for internal linking
        bookmark_id = f"figure_{figure_id}"
        
        # Track figure
        item = NumberedItem(
            number=figure_number,
            title=title,
            section_context=current_section,
            bookmark_id=bookmark_id
        )
        self.figures.append(item)
        self.all_items.append(item)
        self.bookmarks[bookmark_id] = item
        
        logger.info(f"Added {figure_number}: {title} (bookmark: {bookmark_id})")
        return figure_number
    
    def add_table(self, table_id: str, title: str, section_name: Optional[str] = None) -> str:
        """
        Add a table and return the table number.
        Creates a bookmark for internal linking.
        
        Args:
            table_id: Unique identifier for the table
            title: Table title/caption
            section_name: Which section this table belongs to
            
        Returns:
            Table number string (e.g., "Table 1.1")
        """
        self.current_table += 1
        
        # Get current section context
        current_section = section_name or (list(self.sections.keys())[-1] if self.sections else None)
        
        if current_section and current_section in self.sections:
            # Section-based numbering: Table 1.1, 1.2, etc.
            section_info = self.sections[current_section]
            section_info.table_count += 1
            table_number = f"Table {section_info.number}.{section_info.table_count}"
        else:
            # Global numbering: Table 1, 2, etc.
            table_number = f"Table {self.current_table}"
        
        # Create bookmark ID for internal linking
        bookmark_id = f"table_{table_id}"
        
        # Track table
        item = NumberedItem(
            number=table_number,
            title=title,
            section_context=current_section,
            bookmark_id=bookmark_id
        )
        self.tables.append(item)
        self.all_items.append(item)
        self.bookmarks[bookmark_id] = item
        
        logger.info(f"Added {table_number}: {title} (bookmark: {bookmark_id})")
        return table_number

    def get_bookmark_id(self, item_type: str, item_id: str) -> Optional[str]:
        """Get bookmark ID for an item."""
        bookmark_id = f"{item_type}_{item_id}"
        return bookmark_id if bookmark_id in self.bookmarks else None
    
    def register_bookmark(self, item_type: str, key: str, title: str, page_num: int):
        """
        Register a canvas-level bookmark for later TOC generation.
        
        This method is called by the document template's afterFlowable()
        method to track actual page numbers and bookmark locations.
        
        Args:
            item_type: Type of bookmark ('section', 'figure', 'table')
            key: Unique bookmark key (e.g., 'section_executive_summary')
            title: Display title for the bookmark
            page_num: Actual page number where bookmark was placed
        """
        bookmark_info = {
            'type': item_type,
            'key': key,
            'title': title,
            'page': page_num
        }
        
        # Store in registered bookmarks registry (separate from NumberedItem bookmarks)
        self.registered_bookmarks[key] = bookmark_info
        
        # Update corresponding numbered items with actual page numbers
        if item_type == 'section':
            # Update section page number
            for section_name, section_info in self.sections.items():
                if key == f"section_{section_name}":
                    section_info.page_number = page_num
                    break
        
        elif item_type == 'figure':
            # Update figure page number
            for figure in self.figures:
                if figure.bookmark_id == key:
                    figure.page_number = page_num
                    break
        
        elif item_type == 'table':
            # Update table page number
            for table in self.tables:
                if table.bookmark_id == key:
                    table.page_number = page_num
                    break
        
        logger.info(f"Registered bookmark: {key} -> {title} (type: {item_type}, page: {page_num})")
    
    def get_registered_bookmarks(self) -> Dict[str, Dict[str, Any]]:
        """Get all registered canvas-level bookmarks."""
        return self.registered_bookmarks.copy()
    
    def get_reference(self, ref_id: str) -> Optional[NumberedItem]:
        """Get a numbered item by its reference ID"""
        return self.references.get(ref_id)
    
    def update_page_number(self, ref_id: str, page_number: int):
        """Update the page number for a referenced item"""
        if ref_id in self.references:
            self.references[ref_id].page_number = page_number
            self.page_mappings[ref_id] = page_number
    
    def get_toc_data(self) -> List[Tuple[str, str, Optional[int], Optional[str]]]:
        """
        Get Table of Contents data with bookmark IDs for internal linking.
        
        Returns:
            List of (section_number, title, page_number, bookmark_id) tuples
        """
        toc_items = []
        for section_name, section_info in self.sections.items():
            bookmark_id = f"section_{section_name}"
            toc_items.append((
                section_info.number,
                section_info.title,
                section_info.page_number,
                bookmark_id
            ))
        return toc_items
    
    def get_lof_data(self) -> List[Tuple[str, str, Optional[int], Optional[str]]]:
        """
        Get List of Figures data with bookmark IDs for internal linking.
        
        Returns:
            List of (figure_number, title, page_number, bookmark_id) tuples
        """
        return [(fig.number, fig.title, fig.page_number, fig.bookmark_id) for fig in self.figures]
    
    def get_lot_data(self) -> List[Tuple[str, str, Optional[int], Optional[str]]]:
        """
        Get List of Tables data with bookmark IDs for internal linking.
        
        Returns:
            List of (table_number, title, page_number, bookmark_id) tuples
        """
        return [(table.number, table.title, table.page_number, table.bookmark_id) for table in self.tables]
    
    def reset(self):
        """Reset all numbering state"""
        self.__init__()
        
    def get_summary(self) -> Dict[str, Any]:
        """Get a summary of the document structure"""
        return {
            "total_sections": len(self.sections),
            "total_figures": len(self.figures),
            "total_tables": len(self.tables),
            "sections": {name: {
                "number": info.number,
                "title": info.title,
                "figures": info.figure_count,
                "tables": info.table_count,
                "page": info.page_number
            } for name, info in self.sections.items()}
        } 