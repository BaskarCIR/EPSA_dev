"""
Base PDF Processor

Abstract base class for all section processors. Provides common functionality
for PDF generation, styling, and integration with the document state manager.
"""

from abc import ABC, abstractmethod
from typing import List, Dict, Any, Optional
from reportlab.platypus import (
    Flowable,
    Paragraph,
    Spacer,
    Image,
    Table,
    TableStyle,
    KeepTogether,
    CondPageBreak,
)
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import inch
from reportlab.lib.enums import TA_LEFT, TA_CENTER, TA_RIGHT, TA_JUSTIFY
from reportlab.lib.colors import HexColor
from reportlab.lib import colors
import io
import base64
import logging

# Handle both relative and absolute imports
try:
    from .pdf_numbering_manager import DocumentStateManager, ItemType
    from .pdf_models import Section
    from .pdf_constants import TARGET_WIDTH, TARGET_HEIGHT
    from .pdf_utils import decode_and_save_image
except ImportError:
    # Fallback for direct execution
    from pdf_numbering_manager import DocumentStateManager, ItemType
    from pdf_models import Section
    from pdf_constants import TARGET_WIDTH, TARGET_HEIGHT
    from pdf_utils import decode_and_save_image

logger = logging.getLogger(__name__)

_KEEP_WITH_HEADING_MIN = 1.5 * inch
_UNWRAP_KEEPTOGETHER_NAMES = {"PageBreak", "PageBreakIfNotEmpty", "CondPageBreak"}


def _keep_together_contents(item: Flowable) -> Optional[List[Flowable]]:
    if not isinstance(item, KeepTogether):
        return None
    inner = getattr(item, "_content", None)
    if inner is None:
        inner = getattr(item, "contents", None)
    return list(inner) if inner else None


def _cannot_keep_with_heading(item: Flowable) -> bool:
    """Images/tables/page breaks must not go inside KeepTogether or they overflow the frame."""
    if isinstance(item, (Image, Table, KeepTogether)):
        return True
    return type(item).__name__ in _UNWRAP_KEEPTOGETHER_NAMES


def keep_subsection_headings_with_content(flowables: List[Flowable]) -> List[Flowable]:
    """Keep a subsection heading with the text that follows it, without overflowing a page.

    Charts and tables stay outside KeepTogether so ReportLab can split them. A
    conditional page break moves the heading when only a sliver of the page remains.
    """
    if not flowables:
        return flowables

    items: List[Flowable] = []
    for item in flowables:
        inner = _keep_together_contents(item)
        if inner:
            items.extend(inner)
        else:
            items.append(item)

    grouped: List[Flowable] = []
    current: List[Flowable] = []

    def flush() -> None:
        if not current:
            return
        if getattr(current[0], "_bookmark_type", None) != "subsection":
            grouped.extend(current)
            current.clear()
            return

        heading = current[0]
        lead: List[Flowable] = []
        rest: List[Flowable] = []
        splitting = False
        for item in current[1:]:
            if not splitting and not _cannot_keep_with_heading(item):
                lead.append(item)
            else:
                splitting = True
                rest.append(item)

        grouped.append(CondPageBreak(_KEEP_WITH_HEADING_MIN))
        if lead:
            grouped.append(KeepTogether([heading] + lead))
        else:
            grouped.append(heading)
        grouped.extend(rest)
        current.clear()

    for item in items:
        if getattr(item, "_bookmark_type", None) == "subsection":
            flush()
            current.append(item)
        else:
            current.append(item)
    flush()
    return keep_figures_with_captions(grouped)


def _is_figure_caption(item: Flowable) -> bool:
    return isinstance(item, Paragraph) and getattr(item.style, "name", "") == "FigureCaption"


def keep_figures_with_captions(flowables: List[Flowable]) -> List[Flowable]:
    """An image and the figure caption under it move to the next page together, never apart."""
    out: List[Flowable] = []
    i = 0
    while i < len(flowables):
        item = flowables[i]
        if isinstance(item, Image):
            j = i + 1
            while j < len(flowables) and isinstance(flowables[j], Spacer):
                j += 1
            if j < len(flowables) and _is_figure_caption(flowables[j]):
                out.append(KeepTogether(flowables[i:j + 1]))
                i = j + 1
                continue
        out.append(item)
        i += 1
    return out


_HEADING_STYLES = {"SectionTitle", "SubsectionTitle", "RecommendationsTitle", "TableCaption"}
# How much of splittable content (text, a table's first rows) must fit under a heading.
_KEEP_WITH_HEADING_TEXT = 0.9 * inch


def _is_heading(item: Flowable) -> bool:
    return isinstance(item, Paragraph) and getattr(item.style, "name", "") in _HEADING_STYLES


class _HeadingGuard(CondPageBreak):
    """Start a new page unless a run of headings fits together with the start of what follows.

    Measured at layout time, so it knows the real frame width. Unsplittable content (images,
    drawings, KeepTogether blocks) must fit whole; text and tables need only their first lines.
    Never breaks at the top of a frame, so oversized content cannot cause an endless page loop.
    """

    def __init__(self, headings: List[Flowable], following: List[Flowable]):
        super().__init__(0)
        self._headings = headings
        self._following = following

    def wrap(self, availWidth, availHeight):
        need = 0.0
        for heading in self._headings:
            need += heading.wrap(availWidth, availHeight)[1] + heading.getSpaceAfter()
        for item in self._following:
            if isinstance(item, Spacer):
                need += item.height
                continue
            # Only plain content is measured here; others (a TOC, charts that draw on the
            # canvas) cannot be wrapped outside layout, so they get the text allowance.
            if isinstance(item, (Paragraph, Table, Image)):
                height = item.wrap(availWidth, availHeight)[1]
                need += height if isinstance(item, Image) else min(height, _KEEP_WITH_HEADING_TEXT)
            elif isinstance(item, KeepTogether):
                # It moves as one block, so the heading must fit with all of it.
                for part in _keep_together_contents(item) or []:
                    if isinstance(part, Spacer):
                        need += part.height
                    elif isinstance(part, (Paragraph, Table, Image)):
                        need += part.wrap(availWidth, availHeight)[1]
            else:
                need += _KEEP_WITH_HEADING_TEXT
            break
        frame = self._doctemplateAttr("frame")
        if frame is not None and getattr(frame, "_atTop", 0):
            return 0, 0
        self.height = need
        return super().wrap(availWidth, availHeight)


def keep_headings_with_next(story: List[Flowable]) -> List[Flowable]:
    """Never leave a section title, subsection heading or table caption alone at a page end."""
    out: List[Flowable] = []
    i = 0
    while i < len(story):
        if not _is_heading(story[i]):
            out.append(story[i])
            i += 1
            continue
        j = i
        while j < len(story) and _is_heading(story[j]):
            j += 1
        headings = story[i:j]
        following: List[Flowable] = []
        k = j
        while k < len(story):
            following.append(story[k])
            if not isinstance(story[k], Spacer) or type(story[k]).__name__ in _UNWRAP_KEEPTOGETHER_NAMES:
                break
            k += 1
        if following and type(following[-1]).__name__ in _UNWRAP_KEEPTOGETHER_NAMES:
            following = []  # the heading ends its page on purpose
        out.append(_HeadingGuard(headings, following))
        out.extend(headings)
        i = j
    return out


class BasePDFProcessor(ABC):
    """
    Base class for all PDF section processors.
    
    Provides:
    - Common styling utilities
    - Document state management integration
    - Standard figure/table handling
    - Consistent spacing and formatting
    """
    
    def __init__(self, state_manager: DocumentStateManager, styles: Dict[str, ParagraphStyle]):
        self.state_manager = state_manager
        self.styles = styles
        self.content: List[Flowable] = []
        
    @abstractmethod
    def process_section(self, section: Section) -> List[Flowable]:
        """
        Process a section and return ReportLab flowables.
        
        Args:
            section: Section data to process
            
        Returns:
            List of ReportLab flowables for the PDF
        """
        pass
    
    @abstractmethod
    def get_section_name(self) -> str:
        """Return the internal section name (e.g., 'executive-summary')"""
        pass
    
    @abstractmethod
    def get_section_title(self) -> str:
        """Return the display title for this section"""
        pass
    
    def start_section(self, title: Optional[str] = None, level: int = 1) -> str:
        """
        Start a new section with automatic numbering.
        
        Args:
            title: Section title (uses get_section_title() if None)
            level: Section level for hierarchy
            
        Returns:
            Section number string
        """
        section_title = title or self.get_section_title()
        section_number = self.state_manager.start_section(
            self.get_section_name(), 
            section_title, 
            level
        )
        return section_number
    
    def add_section_title(self, title: Optional[str] = None, level: int = 1) -> Paragraph:
        """
        Add a numbered section title.
        
        Args:
            title: Section title (uses get_section_title() if None)
            level: Section level for styling
            
        Returns:
            Paragraph with numbered title
        """
        section_title = title or self.get_section_title()
        section_number = self.start_section(section_title, level)
        
        # Create numbered title
        numbered_title = f"{section_number}. {section_title}"
        
        # Use appropriate style based on level
        style_name = 'SectionTitle' if level == 1 else 'SubsectionTitle'
        if style_name not in self.styles:
            style_name = 'SectionTitle'  # Fallback
            
        title_paragraph = Paragraph(numbered_title, self.styles[style_name])
        self.content.append(title_paragraph)
        
        return title_paragraph
    
    def add_figure(self, image_data: str, caption: str, figure_id: Optional[str] = None, 
                   width_factor: float = 0.98) -> List[Flowable]:
        """
        Add a figure with automatic numbering.
        
        Args:
            image_data: Base64 encoded image data
            caption: Figure caption text
            figure_id: Unique ID for cross-referencing (auto-generated if None)
            width_factor: Fraction of page width to use
            
        Returns:
            List of flowables (image + caption)
        """
        if not figure_id:
            figure_id = f"{self.get_section_name()}_figure_{len(self.state_manager.figures) + 1}"
        
        # Get numbered caption
        figure_number = self.state_manager.add_figure(
            figure_id, 
            caption, 
            self.get_section_name()
        )
        
        flowables = []
        
        # Add image
        try:
            img_stream = decode_and_save_image(image_data)
            page_width = 8.5 * inch - 1.5 * inch  # Letter size minus margins
            img_width = page_width * width_factor
            
            # Calculate height maintaining aspect ratio
            scale_factor = img_width / TARGET_WIDTH
            img_height = TARGET_HEIGHT * scale_factor
            
            img = Image(img_stream, width=img_width, height=img_height)
            flowables.append(img)
            
        except Exception as e:
            logger.error(f"Error processing figure {figure_id}: {str(e)}")
            # Add error placeholder
            error_text = f"[Figure {figure_number}: Image could not be loaded]"
            flowables.append(Paragraph(error_text, self.styles['DefinitionParagraph']))
        
        # Add numbered caption with bookmark information
        full_caption = f"{figure_number}: {caption}"
        caption_paragraph = Paragraph(full_caption, self.styles['FigureCaption'])
        
        # Attach bookmark information for enhanced document template
        caption_paragraph._bookmark_key = f"figure_{figure_id}"
        caption_paragraph._bookmark_type = "figure"
        
        flowables.append(caption_paragraph)
        flowables.append(Spacer(1, 0.2 * inch))
        
        # Keep figure and caption together
        figure_group = KeepTogether(flowables)
        self.content.extend([figure_group])
        
        return flowables
    
    def add_table(self, table_data: List[List[str]], caption: str, table_id: Optional[str] = None,
                  col_widths: Optional[List[float]] = None, 
                  header_style: Optional[Dict] = None) -> List[Flowable]:
        """
        Add a table with automatic numbering.
        
        Args:
            table_data: 2D list of table data
            caption: Table caption text
            table_id: Unique ID for cross-referencing (auto-generated if None)
            col_widths: Column widths in inches
            header_style: Style dict for header row
            
        Returns:
            List of flowables (table + caption)
        """
        if not table_id:
            table_id = f"{self.get_section_name()}_table_{len(self.state_manager.tables) + 1}"
        
        # Get numbered caption
        table_number = self.state_manager.add_table(
            table_id, 
            caption, 
            self.get_section_name()
        )
        
        flowables = []
        
        # Add table caption above table with bookmark information
        full_caption = f"{table_number}: {caption}"
        caption_paragraph = Paragraph(full_caption, self.styles['TableCaption'])
        
        # Attach bookmark information for enhanced document template
        caption_paragraph._bookmark_key = f"table_{table_id}"
        caption_paragraph._bookmark_type = "table"
        
        flowables.append(caption_paragraph)
        flowables.append(Spacer(1, 0.1 * inch))
        
        # Create table
        if table_data:
            # Convert data to paragraphs for better styling
            styled_data = []
            for i, row in enumerate(table_data):
                styled_row = []
                for cell in row:
                    if i == 0 and header_style:  # Header row
                        cell_style = self.styles.get('TableHeader', self.styles['Normal'])
                    else:
                        cell_style = self.styles.get('TableData', self.styles['Normal'])
                    styled_row.append(Paragraph(str(cell), cell_style))
                styled_data.append(styled_row)
            
            # Determine column widths
            if not col_widths:
                page_width = 8.5 * inch - 1.5 * inch
                num_cols = len(table_data[0]) if table_data else 1
                col_widths = [page_width / num_cols] * num_cols
            
            table = Table(styled_data, colWidths=col_widths)
            
            # Apply default table style
            table_style = [
                ('BACKGROUND', (0, 0), (-1, 0), HexColor('#29ABE2')),
                ('TEXTCOLOR', (0, 0), (-1, 0), colors.white),
                ('ALIGN', (0, 0), (-1, -1), 'CENTER'),
                ('FONTNAME', (0, 0), (-1, 0), 'AvenirNext-Bold'),
                ('FONTSIZE', (0, 0), (-1, 0), 10),
                ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
                ('TOPPADDING', (0, 0), (-1, -1), 6),
                ('BOTTOMPADDING', (0, 0), (-1, -1), 6),
                ('GRID', (0, 0), (-1, -1), 0.5, HexColor('#BFBFBF')),
            ]
            
            # Apply custom header style if provided
            if header_style:
                for key, value in header_style.items():
                    if key == 'background':
                        table_style.append(('BACKGROUND', (0, 0), (-1, 0), HexColor(value)))
                    elif key == 'text_color':
                        table_style.append(('TEXTCOLOR', (0, 0), (-1, 0), HexColor(value)))
            
            table.setStyle(TableStyle(table_style))
            flowables.append(table)
        
        flowables.append(Spacer(1, 0.2 * inch))
        
        # Keep table and caption together
        table_group = KeepTogether(flowables)
        self.content.extend([table_group])
        
        return flowables
    
    def add_subsection(self, title: str, content: str, level: int = 2) -> List[Flowable]:
        """
        Add a subsection with automatic numbering.
        
        Args:
            title: Subsection title
            content: Text content
            level: Subsection level
            
        Returns:
            List of flowables
        """
        flowables = []
        
        # Add subsection title (automatically numbered)
        self.add_section_title(title, level)
        
        # Add content
        if content:
            content_paragraph = Paragraph(content, self.styles['DefinitionParagraph'])
            flowables.append(content_paragraph)
            flowables.append(Spacer(1, 0.1 * inch))
        
        self.content.extend(flowables)
        return flowables
    
    def add_bullet_points(self, items: List[str], style_name: str = 'RecommendationItem') -> List[Flowable]:
        """Add a list of bullet points with consistent bullet styling and indentation."""
        flowables = []
        for item in items:
            bullet_paragraph = Paragraph(item, self.styles[style_name], bulletText='•')
            flowables.append(bullet_paragraph)
        flowables.append(Spacer(1, 0.08 * inch))

        self.content.extend(flowables)
        return flowables
    
    # Usable width of the page frame (letter, 0.75 in margins each side).
    FRAME_WIDTH = 7.0 * inch

    def report_table(
        self,
        headers: List[str],
        rows: List[List[Any]],
        *,
        key: str,
        title: str,
        widths: Optional[List[float]] = None,
        align_right: Optional[List[int]] = None,
    ) -> List[Flowable]:
        """Caption + table in the report's standard table style, returned (not appended).

        Cells are Paragraphs so long text wraps; widths are fractions of the frame (equal when
        omitted) so the table always fits the page; the header repeats on page breaks and the
        table is registered in the List of Tables.
        """
        header_style = ParagraphStyle(
            'ReportTableHeader', fontName='AvenirNext-Bold', fontSize=9, leading=11,
            textColor=colors.white, alignment=TA_CENTER,
        )
        cell_style = ParagraphStyle('ReportTableCell', fontName='AvenirNext-Roman', fontSize=8.5, leading=10.5)
        right_style = ParagraphStyle('ReportTableCellRight', parent=cell_style, alignment=TA_RIGHT)
        right = set(align_right or [])

        def cell(value: Any, col: int) -> Paragraph:
            text = "-" if value is None or str(value).strip() == "" else str(value)
            return Paragraph(text, right_style if col in right else cell_style)

        fractions = widths or [1.0 / len(headers)] * len(headers)
        total = sum(fractions)
        col_widths = [self.FRAME_WIDTH * f / total for f in fractions]
        data = [[Paragraph(h, header_style) for h in headers]]
        data += [[cell(v, i) for i, v in enumerate(row)] for row in rows]
        table = Table(data, colWidths=col_widths, repeatRows=1)
        table.setStyle(TableStyle([
            ('BACKGROUND', (0, 0), (-1, 0), HexColor('#0F9ED5')),
            ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
            ('GRID', (0, 0), (-1, -1), 0.5, HexColor('#BFBFBF')),
            ('ROWBACKGROUNDS', (0, 1), (-1, -1), [colors.white, HexColor('#F5F5F5')]),
            ('TOPPADDING', (0, 0), (-1, -1), 5),
            ('BOTTOMPADDING', (0, 0), (-1, -1), 5),
            ('LEFTPADDING', (0, 0), (-1, -1), 4),
            ('RIGHTPADDING', (0, 0), (-1, -1), 4),
        ]))
        number = self.state_manager.add_table(key, title, self.get_section_name())
        caption = Paragraph(f"{number}: {title}", self.styles['TableCaption'])
        caption._bookmark_key = f"table_{key}"
        caption._bookmark_type = "table"
        return [Spacer(1, 0.1 * inch), caption, Spacer(1, 0.05 * inch), table, Spacer(1, 0.15 * inch)]

    def decode_and_save_image(self, base64_string: str) -> io.BytesIO:
        """Convert base64 string to image bytes."""
        return decode_and_save_image(base64_string)

    def pick_section_screenshot(self, section: Section, *attr_names: str) -> Optional[str]:
        """Return the first non-empty screenshot field, including the generic fallback."""
        names = attr_names + ("screenshot",)
        for name in names:
            val = getattr(section, name, None)
            if isinstance(val, str) and val.strip() and val.strip().upper() != "NA":
                return val
        return None

    def get_content(self) -> List[Flowable]:
        """Get all content generated by this processor"""
        return self.content
    
    def clear_content(self):
        """Clear accumulated content"""
        self.content = [] 