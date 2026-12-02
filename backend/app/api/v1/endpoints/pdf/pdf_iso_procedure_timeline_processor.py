"""
ISO Procedure and Timeline PDF Processor

Renders:
- Section title
- Intro/summary paragraph
- Numbered steps (1..n) as separate lines
- One figure per ISO with caption
"""

import logging
from typing import List, Optional, Dict, Any
from io import BytesIO
from reportlab.platypus import Flowable, Paragraph, Spacer, Image
from reportlab.lib.units import inch
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.utils import ImageReader

# Relative/absolute imports
try:
    from .pdf_base_processor import BasePDFProcessor
    from .pdf_models import Section
    from .pdf_numbering_manager import DocumentStateManager
except ImportError:
    from pdf_base_processor import BasePDFProcessor
    from pdf_models import Section
    from pdf_numbering_manager import DocumentStateManager

logger = logging.getLogger(__name__)

class ISOProcedureTimelineProcessor(BasePDFProcessor):
    """Processes ISO Procedure and Timeline section"""

    def get_section_name(self) -> str:
        return "iso-procedure-timeline"

    def get_section_title(self) -> str:
        return "ISO Procedure and Timeline"

    def _download_image_from_url(self, url: str, max_width: float) -> Optional[Image]:
        if not url or not isinstance(url, str) or url.strip() == "":
            return None
        try:
            from app.services.report_assembly import image_bytes

            # The copy stored at report generation; older reports fetch the URL.
            raw = image_bytes(url, timeout=15)
            if not raw:
                return None
            img_data = BytesIO(raw)
            # Determine intrinsic image size and scale proportionally to max_width,
            # while ensuring the image height fits within a conservative frame height.
            try:
                reader = ImageReader(img_data)
                orig_w, orig_h = reader.getSize()
                if not orig_w or not orig_h:
                    raise ValueError("Invalid intrinsic image size")
                page_width = max_width
                # Conservative available frame height (letter page minus generous margins/header/footer)
                max_frame_height = letter[1] - 3 * inch
                # Compute scale to fit both width and height constraints
                scale_w = page_width / float(orig_w)
                scale_h = max_frame_height / float(orig_h)
                scale = min(scale_w, scale_h)
                # Slightly shrink the image to leave comfortable room for caption/layout
                # (requested: make image a little smaller, not much)
                scale *= 0.94
                scaled_width = orig_w * scale
                scaled_height = orig_h * scale
                img_data.seek(0)
                return Image(img_data, width=scaled_width, height=scaled_height)
            except Exception:
                # Fallback: attempt to place with width only and let reportlab handle
                try:
                    img_data.seek(0)
                    return Image(img_data, width=max_width, height=None)
                except Exception:
                    logger.warning("Failed to compute image size for ISO procedure timeline")
                    return None
        except Exception as e:
            logger.warning(f"Failed downloading ISO image: {e}")
            return None

    def _extract_intro_and_steps(self, summary: str) -> (str, List[str]):
        if not summary:
            return "", []
        lines = [l.strip() for l in summary.split('\n') if l.strip()]
        # Collect numeric steps like "1) text"
        steps: List[str] = []
        for l in lines:
            if l[:2].isdigit() or (len(l) > 2 and l[0].isdigit() and l[1] == ')'):
                # Format typically "1) Step text"
                try:
                    idx = l.index(')')
                    steps.append(l[idx+1:].strip())
                except ValueError:
                    pass
        # Intro = everything before the first step line
        intro_parts: List[str] = []
        for l in lines:
            if l and l[0].isdigit() and ')' in l:
                break
            intro_parts.append(l)
        intro = ' '.join(intro_parts).strip()
        return intro, steps

    def process_section(self, section: Section) -> List[Flowable]:
        content: List[Flowable] = []
        data: Dict[str, Any] = getattr(section, 'isoProcedureTimelineData', None) or {}
        if not data:
            return content

        # Title
        title_para = self.add_section_title()
        title_para._bookmark_key = f"section_{self.get_section_name()}"
        title_para._bookmark_type = "section"
        content.append(title_para)

        # Intro + steps
        summary: str = data.get('summary') or ""
        intro, steps = self._extract_intro_and_steps(summary)
        if intro:
            content.append(Paragraph(intro, self.styles['DefinitionParagraph']))
            content.append(Spacer(1, 0.15 * inch))
        if steps:
            # Render each step as a separate paragraph with numbered prefix
            step_style = ParagraphStyle(
                'ISOStep',
                parent=self.styles['DefinitionParagraph'],
                fontName='AvenirNext-Roman',
                fontSize=9.5,
                leading=12,
                alignment=TA_LEFT
            )
            for idx, txt in enumerate(steps, start=1):
                content.append(Paragraph(f"{idx}. {txt}", step_style))
            content.append(Spacer(1, 0.2 * inch))

        # Images per ISO
        items = data.get('items') or []
        for it in items:
            iso_name = (it.get('iso_name') or "ISO").strip()
            url = it.get('image_url') or ""

            # Image
            page_width = letter[0] - 1.5 * inch  # consistent with other processors
            img = self._download_image_from_url(url, page_width)
            if img:
                content.append(img)
                # Caption and LOF registration
                figure_number = self.state_manager.add_figure(
                    f"iso_{iso_name}_flow",
                    f"{iso_name} Procedure and Timeline",
                    self.get_section_name()
                )
                caption = Paragraph(f"{figure_number}: {iso_name} Procedure and Timeline", self.styles['FigureCaption'])
                caption._bookmark_key = f"figure_iso_{iso_name}_flow"
                caption._bookmark_type = "figure"
                content.append(caption)
                content.append(Spacer(1, 0.2 * inch))

        return content


