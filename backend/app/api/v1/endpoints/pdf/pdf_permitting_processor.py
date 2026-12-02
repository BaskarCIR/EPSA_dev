"""
Permitting Section Processor for PDF Reports

Generates Federal, State, County, and AHJ level permitting tables.
"""

import logging
import re
from typing import List
from urllib.parse import urlparse
from reportlab.lib.units import inch
from reportlab.platypus import Flowable, Paragraph, Spacer, Table, TableStyle
from reportlab.lib import colors
from reportlab.lib.colors import HexColor
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.enums import TA_CENTER, TA_JUSTIFY

try:
    from .pdf_base_processor import BasePDFProcessor
    from .pdf_models import Section
    from .pdf_numbering_manager import DocumentStateManager
except ImportError:
    from pdf_base_processor import BasePDFProcessor
    from pdf_models import Section
    from pdf_numbering_manager import DocumentStateManager

logger = logging.getLogger(__name__)

# http(s) URL, or hostname-like fragment without scheme (not after @ — avoids emails)
_HTTP_IN_TEXT = re.compile(r"(https?://[^\s\)\]<]+)", re.I)
_SCHEMELESS_IN_TEXT = re.compile(
    r"(?<![@/])\b(www\.[^\s\)\]<]+|(?=[a-z0-9])(?:[a-z0-9-]{1,63}\.)+[a-z]{2,}(?:/[^\s\)\]<]*)?)",
    re.I,
)
_HOST_ONLY = re.compile(
    r"(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}(?:/[^\s]*)?",
    re.I,
)


class PermittingProcessor(BasePDFProcessor):
    """Processes Permitting section into Federal, State, County, and AHJ tables."""

    def __init__(self, state_manager: DocumentStateManager, styles: dict):
        super().__init__(state_manager, styles)

        self.header_style = ParagraphStyle(
            'PermittingHeaderStyle',
            parent=self.styles['Normal'],
            fontSize=10.5,
            leading=12,
            fontName='AvenirNext-Bold',
            alignment=TA_CENTER,
            textColor=colors.white,
        )

        self.data_style = ParagraphStyle(
            'PermittingDataStyle',
            parent=self.styles['Normal'],
            fontName='AvenirNext-Roman',
            fontSize=9,
            leading=11,
            alignment=TA_JUSTIFY,
        )

        self.link_style = ParagraphStyle(
            'PermittingLinkStyle',
            parent=self.data_style,
            textColor=HexColor('#0000EE'),
        )

    def get_section_name(self) -> str:
        return "Permitting"

    def get_section_title(self) -> str:
        return "Permitting"

    @staticmethod
    def _xml_safe_href(url: str) -> str:
        """Escape characters that break ReportLab mini-HTML link href attributes."""
        return url.replace("&", "&amp;").replace('"', "%22")

    @staticmethod
    def _xml_safe_text(text: str) -> str:
        """Escape characters for text inside ReportLab Paragraph markup."""
        return (
            text.replace("&", "&amp;")
            .replace("<", "&lt;")
            .replace(">", "&gt;")
        )

    @staticmethod
    def _strip_trailing_punct(url: str) -> str:
        u = url.strip()
        while u and u[-1] in ".,;)]}":
            u = u[:-1]
        return u

    @classmethod
    def _normalize_href(cls, fragment: str) -> str | None:
        """Build a usable href from http(s), www..., or domain.tld[/path] (no scheme)."""
        s = cls._strip_trailing_punct(fragment.strip())
        if not s:
            return None
        low = s.lower()
        if low.startswith("http://") or low.startswith("https://"):
            return s
        if low.startswith("www."):
            return f"https://{s}"
        if _HOST_ONLY.fullmatch(s):
            return f"https://{s}"
        return None

    @classmethod
    def _link_markup(cls, label: str, href: str) -> str:
        return (
            f'<link href="{cls._xml_safe_href(href)}" color="blue">'
            f'<u>{cls._xml_safe_text(label)}</u></link>'
        )

    @classmethod
    def _parse_authority(cls, value: str | None) -> str:
        """Convert regulatory authority text into ReportLab clickable links.

        Link when the value contains:
        - ``http://`` or ``https://``
        - ``www.…`` (normalized to https)
        - A hostname with a letter TLD, e.g. ``agency.state.gov/path`` (normalized to https)

        Also supports ``Name (url)`` where *url* may use any of the above shapes.
        Plain text with no detectable web address stays as text (not a link).
        """
        if not value:
            return "-"
        raw = value.strip()
        if not raw:
            return "-"

        named = re.match(r"^(.+?)\s*\(([^)]+)\)\s*$", raw)
        if named:
            label = named.group(1).strip()
            href = cls._normalize_href(named.group(2))
            if href:
                return cls._link_markup(label, href)
            return cls._xml_safe_text(raw)

        url_m = _HTTP_IN_TEXT.search(raw)
        if url_m:
            url = cls._strip_trailing_punct(url_m.group(1))
            if not url:
                return cls._xml_safe_text(raw)
            remainder = (raw[: url_m.start()] + raw[url_m.end() :]).strip()
            if remainder:
                label = remainder
            else:
                try:
                    host = urlparse(url).netloc
                    label = host if host else url
                except Exception:
                    label = url
            return cls._link_markup(label, url)

        sm = _SCHEMELESS_IN_TEXT.search(raw)
        if sm:
            matched = cls._strip_trailing_punct(sm.group(1))
            href = cls._normalize_href(matched)
            if href:
                remainder = (raw[: sm.start()] + raw[sm.end() :]).strip()
                if remainder:
                    label = remainder
                else:
                    try:
                        label = urlparse(href).netloc or matched
                    except Exception:
                        label = matched
                return cls._link_markup(label, href)

        return cls._xml_safe_text(raw)

    @staticmethod
    def _county_display_title(data: dict, county_permits: list) -> tuple[str, str]:
        """Return (subsection heading, Lot caption) for county permits."""
        base = "County Level Permits"
        name = ((data.get("county") or "") or "").strip()
        if not name:
            for p in county_permits:
                c = (p.get("county_name") or "").strip()
                if c:
                    name = c
                    break
        title = f"{base} — {name}" if name else base
        return title, title

    @staticmethod
    def _ahj_display_title(data: dict, ahj_permits: list) -> str:
        """Subheading and table caption text for AHJ permits (included in List of Tables)."""
        base = "AHJ Level Permits"
        seen: set[str] = set()
        names: List[str] = []
        for p in ahj_permits:
            n = (p.get("ahj_name") or "").strip()
            key = n.lower()
            if n and key not in seen:
                seen.add(key)
                names.append(n)
        suffix = ", ".join(names)
        intersects = bool(data.get("intersects_ahj_geometry"))
        geo_note = "" if intersects else " (No intersecting AHJ geometry)"
        core = f"{base} — {suffix}" if suffix else base
        return f"{core}{geo_note}"

    def _build_table(self, permits: list, table_key: str, caption_label: str) -> List[Flowable]:
        """Build a styled table for a list of permit dicts."""
        elements: List[Flowable] = []

        if not permits:
            # No data → skip creating this table entirely (no filler text)
            return elements

        headers = [Paragraph(h, self.header_style) for h in [
            "Permit / Approval", "Regulatory Authority", "Description",
            "When Required", "Est. Cost", "Timeline",
        ]]
        col_widths = [1.3 * inch, 1.2 * inch, 2.0 * inch, 1.0 * inch, 0.8 * inch, 0.7 * inch]

        table_data = [headers]
        for p in permits:
            table_data.append([
                Paragraph(p.get("permit_approval") or "-", self.data_style),
                Paragraph(self._parse_authority(p.get("regulatory_authority")), self.data_style),
                Paragraph(p.get("description") or "-", self.data_style),
                Paragraph(p.get("when_required") or "-", self.data_style),
                Paragraph(p.get("estimated_cost") or "-", self.data_style),
                Paragraph(p.get("timeline") or "-", self.data_style),
            ])

        table = Table(table_data, colWidths=col_widths, repeatRows=1)
        table.setStyle(TableStyle([
            ('BACKGROUND', (0, 0), (-1, 0), HexColor('#0F9ED5')),
            ('TEXTCOLOR', (0, 0), (-1, 0), colors.white),
            ('ALIGN', (0, 0), (-1, 0), 'CENTER'),
            ('FONTNAME', (0, 0), (-1, 0), 'AvenirNext-Bold'),
            ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
            ('TOPPADDING', (0, 0), (-1, -1), 6),
            ('BOTTOMPADDING', (0, 0), (-1, -1), 6),
            ('GRID', (0, 0), (-1, -1), 0.5, HexColor('#BFBFBF')),
            ('LINEBELOW', (0, 0), (-1, 0), 1, HexColor('#BFBFBF')),
        ]))

        table_number = self.state_manager.add_table(table_key, caption_label, self.get_section_name())
        caption = f"{table_number}: {caption_label}"
        table_caption = Paragraph(caption, self.styles['TableCaption'])
        table_caption._bookmark_key = f"table_{table_key}"
        table_caption._bookmark_type = "table"
        elements.append(table_caption)
        elements.append(Spacer(1, 0))
        elements.append(table)
        return elements

    def process_section(self, section: Section) -> List[Flowable]:
        logger.info("=== PERMITTING PROCESSOR ===")
        content: List[Flowable] = []

        section_title = self.add_section_title()
        section_title._bookmark_key = f"section_{self.get_section_name()}"
        section_title._bookmark_type = "section"
        content.append(section_title)

        data = section.permittingData or {}
        federal = data.get("federal_permits", [])
        state = data.get("state_permits", [])
        state_code = data.get("state_code", "")

        state_name = state_code or "the project state"
        summary_text = (
            f"The proposed project will be developed in {state_name} and will be subject to "
            f"applicable federal, state, and local permitting requirements. During the development "
            f"phase, the project will follow the standard zoning and land use approval processes as "
            f"defined by the relevant authorities. The specific classification and permitting pathway "
            f"will depend on the final project configuration and applicable regulations at the time of "
            f"application. An indicative permit matrix outlining key approvals and regulatory "
            f"considerations is provided below."
        )
        content.append(Paragraph(summary_text, self.styles['DefinitionParagraph']))
        content.append(Spacer(1, 0.3 * inch))

        # Federal table (skip heading + table entirely when there's no data)
        if federal:
            federal_title = Paragraph("Federal Level Permits", self.styles['SubsectionTitle'])
            content.append(federal_title)
            content.append(Spacer(1, 0.15 * inch))
            content.extend(self._build_table(federal, "federal_permits", "Federal Level Permits"))
            content.append(Spacer(1, 0.3 * inch))

        # State / county / AHJ tables (skip heading + table entirely when there's no data)
        if state:
            state_label = f"State Level Permits — {state_code}" if state_code else "State Level Permits"
            state_title = Paragraph(state_label, self.styles['SubsectionTitle'])
            content.append(state_title)
            content.append(Spacer(1, 0.15 * inch))
            content.extend(self._build_table(state, "state_permits", state_label))
            content.append(Spacer(1, 0.3 * inch))

        cnt = data.get("county_permits")
        ahj = data.get("ahj_permits")
        county_permits = list(cnt) if isinstance(cnt, list) else []
        ahj_permits = list(ahj) if isinstance(ahj, list) else []

        if county_permits:
            county_heading, county_caption = self._county_display_title(data, county_permits)
            content.append(Paragraph(county_heading, self.styles['SubsectionTitle']))
            content.append(Spacer(1, 0.15 * inch))
            content.extend(self._build_table(county_permits, "county_permits", county_caption))
            content.append(Spacer(1, 0.3 * inch))

        if ahj_permits:
            ahj_title_text = self._ahj_display_title(data, ahj_permits)
            content.append(Paragraph(ahj_title_text, self.styles['SubsectionTitle']))
            content.append(Spacer(1, 0.15 * inch))
            content.extend(self._build_table(ahj_permits, "ahj_permits", ahj_title_text))

        logger.info(f"=== PERMITTING COMPLETED - {len(content)} content items ===")
        return content
