"""
Existing Datacenters Section Processor for PDF Reports

This processor handles the Existing Datacenters section:
- Summary text
- Map screenshot
- Table of existing datacenters with details
"""

import logging
from io import BytesIO
from typing import Any, List, Optional

from app.utils.narrative_format import format_distance_miles, is_placeholder_value


def _datacenter_feature_rows(dc: Any) -> List[dict]:
    if dc is None:
        return []
    if isinstance(dc, dict):
        datacenters = dc.get("datacenters")
    else:
        datacenters = getattr(dc, "datacenters", None)
    if isinstance(datacenters, dict):
        features = datacenters.get("features") or []
    elif datacenters is not None:
        features = getattr(datacenters, "features", None) or []
    else:
        features = []
    rows: List[dict] = []
    for feature in features:
        if not isinstance(feature, dict):
            continue
        props = feature.get("properties")
        if not isinstance(props, dict):
            continue
        rows.append(
            {
                **props,
                "map_image_firebase_url": props.get("map_image_firebase_url")
                or feature.get("map_image_firebase_url"),
            }
        )
    return rows


def _has_datacenter_identity(row: dict) -> bool:
    name = row.get("name")
    return bool(name) and not is_placeholder_value(name)


from reportlab.lib.units import inch
from reportlab.lib.pagesizes import letter
from reportlab.platypus import Flowable, Paragraph, Spacer, Table, TableStyle, Image
from reportlab.lib import colors
from reportlab.lib.colors import HexColor
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.enums import TA_LEFT, TA_RIGHT, TA_CENTER

# Handle both relative and absolute imports
try:
    from .pdf_base_processor import BasePDFProcessor
    from .pdf_models import Section
    from .pdf_numbering_manager import DocumentStateManager
    from .pdf_constants import TARGET_WIDTH, TARGET_HEIGHT
except ImportError:
    from pdf_base_processor import BasePDFProcessor
    from pdf_models import Section
    from pdf_numbering_manager import DocumentStateManager
    from pdf_constants import TARGET_WIDTH, TARGET_HEIGHT

logger = logging.getLogger(__name__)

try:
    from app.services.datacenter_map_images import load_datacenter_map_image_bytes
except ImportError:
    load_datacenter_map_image_bytes = None  # type: ignore


class ExistingDatacentersProcessor(BasePDFProcessor):
    """Processes Existing Datacenters section"""
    
    def __init__(self, state_manager: DocumentStateManager, styles: dict):
        super().__init__(state_manager, styles)
        
        # Styles consistent with other processors
        self.header_style = ParagraphStyle(
            'DCHeaderStyle',
            parent=self.styles['Normal'],
            fontSize=10.5,
            leading=12,
            fontName='AvenirNext-Bold',
            alignment=TA_LEFT,
            textColor=colors.white,
        )
        
        self.data_style = ParagraphStyle(
            'DCDataStyle',
            parent=self.styles['Normal'],
            fontName='AvenirNext-Roman',
            fontSize=9,
            leading=11,
            alignment=TA_LEFT,
        )
        
        self.value_style = ParagraphStyle(
            'DCValueStyle',
            parent=self.styles['Normal'],
            fontName='AvenirNext-Roman',
            fontSize=9,
            leading=11,
            alignment=TA_RIGHT,
        )
        
    def get_section_name(self) -> str:
        return "existing-datacenters"
    
    def get_section_title(self) -> str:
        return "Existing Datacenters"
    
    def decode_and_save_image(self, base64_image: str) -> BytesIO:
        """Decode base64 image and return as BytesIO stream"""
        try:
            import base64
            # Remove data URL prefix if present
            if base64_image.startswith('data:image'):
                base64_image = base64_image.split(',')[1]
            
            # Decode the base64 image
            image_data = base64.b64decode(base64_image)
            return BytesIO(image_data)
        except Exception as e:
            logger.error(f"Error decoding image: {e}")
            return None
    
    def download_image_from_url(self, url: str, max_size: float = 0.8 * inch) -> Optional[Image]:
        """Download image from URL and return as ReportLab Image object"""
        if not url or not isinstance(url, str) or url.strip() == '':
            return None
            
        try:
            from app.services.report_assembly import image_bytes

            # The copy stored at report generation; older reports fetch the URL.
            raw = image_bytes(url, timeout=15)
            if not raw:
                return None
            img_data = BytesIO(raw)
            
            # Try to create ReportLab Image
            try:
                img = Image(img_data, width=max_size, height=max_size, kind='proportional')
                return img
            except Exception as img_error:
                logger.error(f"Error creating ReportLab Image from downloaded data: {img_error}")
                # Try without proportional sizing
                try:
                    img_data.seek(0)  # Reset stream
                    img = Image(img_data, width=max_size, height=max_size)
                    return img
                except Exception as img_error2:
                    logger.error(f"Error creating ReportLab Image with fixed sizing: {img_error2}")
                    return None
                    
        except Exception as e:
            logger.error(f"Unexpected error downloading image: {e}", exc_info=True)
            return None

    def load_row_image(self, image_ref: str, max_size: float = 0.8 * inch) -> Optional[Image]:
        """Load a datacenter row image from Storage or HTTP."""
        if load_datacenter_map_image_bytes:
            raw = load_datacenter_map_image_bytes(image_ref)
            if raw:
                try:
                    img_data = BytesIO(raw)
                    return Image(img_data, width=max_size, height=max_size, kind="proportional")
                except Exception as exc:
                    logger.warning("ReportLab image from storage bytes failed: %s", exc)
        return self.download_image_from_url(image_ref, max_size=max_size)
    
    def process_section(self, section: Section) -> List[Flowable]:
        """Process Existing Datacenters section"""
        content: List[Flowable] = []
        
        # Expect section.existingDatacentersData with optional screenshot
        dc = getattr(section, 'existingDatacentersData', None)
        if not dc:
            # No data → skip creating this section
            return []
        
        # Add numbered section title and register in TOC
        section_title = self.add_section_title()
        section_title._bookmark_key = f"section_{self.get_section_name()}"
        section_title._bookmark_type = "section"
        content.append(section_title)
        
        # Summary paragraph
        if isinstance(dc, dict):
            total = int(dc.get('total_datacenters', 0) or 0)
            radius = dc.get('search_radius_miles', 0) or 0
        else:
            total = int(getattr(dc, 'total_datacenters', 0) or 0)
            radius = getattr(dc, 'search_radius_miles', 0) or 0

        identity_rows = [r for r in _datacenter_feature_rows(dc) if _has_datacenter_identity(r)]
        effective_total = len(identity_rows) if identity_rows else total

        if effective_total > 0:
            summary = (
                f"Within a {radius}-mile radius of the proposed datacenter site, there are {effective_total} existing "
                f"datacenter facilities. The table below provides details of these facilities and their proximity to the site."
            )
        else:
            summary = (
                f"Within a {radius}-mile radius of the proposed datacenter site, there are <b>no</b> existing "
                f"datacenter facilities."
            )
        content.append(Paragraph(summary, self.styles['DefinitionParagraph']))
        content.append(Spacer(1, 0.2 * inch))
        
        # Screenshot (if provided)
        screenshot = self.pick_section_screenshot(section, "existingDatacentersScreenshot")
        if screenshot:
            img_stream = self.decode_and_save_image(screenshot)
            if img_stream:
                page_width = letter[0] - 1.5 * inch
                scale_factor = page_width / TARGET_WIDTH
                scaled_height = TARGET_HEIGHT * scale_factor
                
                img = Image(img_stream, width=page_width, height=scaled_height)
                content.append(img)
                
                # Add figure caption and register in LOF
                figure_number = self.state_manager.add_figure(
                    "existing_datacenters",
                    "Existing datacenters within search radius",
                    self.get_section_name()
                )
                caption = f"{figure_number}: Existing datacenters within search radius"
                figure_caption = Paragraph(caption, self.styles['FigureCaption'])
                figure_caption._bookmark_key = "figure_existing_datacenters"
                figure_caption._bookmark_type = "figure"
                content.append(figure_caption)
                content.append(Spacer(1, 0.15 * inch))
        
        table_rows = []
        for r in identity_rows:
            name = r.get('name', '-')
            owner = r.get('companyname') or r.get('owner', '-')
            datacenter_type = r.get('type', '-')
            address = r.get('address', '-')
            dist = r.get('distance_miles') or r.get('distance_from_edge', None)
            image_url = r.get('map_image_firebase_url')

            img_element = None
            if image_url:
                img_element = self.load_row_image(image_url, max_size=0.8 * inch)
                if not img_element:
                    logger.warning(f"Failed to download image for datacenter {name}")

            image_cell = img_element if img_element else Paragraph('-', self.data_style)

            table_rows.append([
                image_cell,
                Paragraph(str(name or 'NA'), self.data_style),
                Paragraph(str(owner or 'NA'), self.data_style),
                Paragraph(str(datacenter_type or 'NA'), self.data_style),
                Paragraph(str(address or 'NA'), self.data_style),
                Paragraph(format_distance_miles(dist), self.value_style),
            ])
        
        if not table_rows:
            # No data → skip creating this table entirely (no filler text)
            return content
        
        # Add header row
        headers = [
            Paragraph("Image", self.header_style),
            Paragraph("Name", self.header_style),
            Paragraph("Owner", self.header_style),
            Paragraph("Type", self.header_style),
            Paragraph("Address", self.header_style),
            Paragraph("Distance (mi)", self.header_style),
        ]
        rows = [headers] + table_rows
        
        table = Table(
            rows,
            colWidths=[0.8 * inch, 1.3 * inch, 1.3 * inch, 0.9 * inch, 1.8 * inch, 0.8 * inch],
            repeatRows=1,
        )
        table.setStyle(
            TableStyle(
                [
                    ('BACKGROUND', (0, 0), (-1, 0), HexColor('#0F9ED5')),
                    ('TEXTCOLOR', (0, 0), (-1, 0), colors.white),
                    ('FONTNAME', (0, 0), (-1, 0), 'AvenirNext-Bold'),
                    ('ALIGN', (0, 0), (-1, 0), 'CENTER'),
                    ('ALIGN', (0, 1), (0, -1), 'CENTER'),  # Center image column
                    ('ALIGN', (5, 1), (5, -1), 'RIGHT'),  # Right align distance column
                    ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
                    ('TOPPADDING', (0, 0), (-1, -1), 4),
                    ('BOTTOMPADDING', (0, 0), (-1, -1), 4),
                    ('GRID', (0, 0), (-1, -1), 0.5, HexColor('#BFBFBF')),
                    ('LINEBELOW', (0, 0), (-1, 0), 1, HexColor('#BFBFBF')),
                    ('WORDWRAP', (0, 0), (-1, -1), 'CJK'),
                ]
            )
        )
        
        # LOT entry above table
        table_number = self.state_manager.add_table(
            "existing_datacenters", "Existing Datacenters", self.get_section_name()
        )
        caption = f"{table_number}: Existing Datacenters"
        table_caption = Paragraph(caption, self.styles['TableCaption'])
        table_caption._bookmark_key = "table_existing_datacenters"
        table_caption._bookmark_type = "table"
        content.append(table_caption)
        content.append(Spacer(1, 0.1 * inch))
        content.append(table)
        
        return content

