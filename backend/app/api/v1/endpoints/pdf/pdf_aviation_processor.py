"""
Aviation and Communication Compliance Section Processor for PDF Reports

This processor handles the Aviation and Communication Compliance section with numbered subsections:
n.1 FCC (Federal Communication Commission) Compliance
n.2 FAA (Federal Aviation Administration) Compliance

Replicates exact logic from reports.py with modular integration.
"""

import logging
import os
import base64
from typing import List, Optional
from io import BytesIO
from reportlab.lib.units import inch
from reportlab.lib.pagesizes import letter
from reportlab.platypus import Flowable, KeepTogether, Paragraph, Spacer, Image, PageBreakIfNotEmpty, Table, TableStyle
from reportlab.lib import colors
from reportlab.lib.colors import HexColor
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.enums import TA_LEFT, TA_CENTER, TA_RIGHT, TA_JUSTIFY

# Handle both relative and absolute imports
try:
    from .pdf_base_processor import BasePDFProcessor
    from .pdf_models import Section
    from .pdf_numbering_manager import DocumentStateManager, NumberedItem
    from .pdf_constants import TARGET_WIDTH, TARGET_HEIGHT
    from app.utils.narrative_format import describe_counts
except ImportError:
    from pdf_base_processor import BasePDFProcessor
    from pdf_models import Section
    from pdf_numbering_manager import DocumentStateManager, NumberedItem
    from pdf_constants import TARGET_WIDTH, TARGET_HEIGHT
    from app.utils.narrative_format import describe_counts

logger = logging.getLogger(__name__)

from app.services.faa_notice_criteria import MSG_NOT_REQUIRED as MSG_NOT_REQUIRED_TEXT  # noqa: E402
from app.services.faa_notice_criteria import MSG_REQUIRED as MSG_REQUIRED_TEXT  # noqa: E402
from app.services.faa_notice_criteria import MSG_ENERGY as MSG_ENERGY_TEXT  # noqa: E402


class AviationProcessor(BasePDFProcessor):
    """Processes Aviation and Communication Compliance section with numbered subsections"""
    
    def __init__(self, state_manager: DocumentStateManager, styles: dict):
        super().__init__(state_manager, styles)
        self.subsection_counter = 0
        
        # Create subsection style (blue, non-bold) - same as other numbered subsection processors
        self.subsection_style = ParagraphStyle(
            'SubsectionTitle',
            parent=self.styles.get('RecommendationsTitle', self.styles['Normal']),
            fontName='AvenirNext-Roman',  # Not bold (explicitly non-bold)
            fontSize=12,
            leading=14,
            textColor=HexColor('#0099CC'),  # Same blue color as main headers
            spaceAfter=6,
            spaceBefore=12
        )
        

    def get_section_name(self) -> str:
        return "aviation-communication-compliance"

    def get_section_title(self) -> str:
        return "Aviation and Communication Compliance"
    
    def add_numbered_subsection(self, title: str) -> str:
        """Add a numbered subsection (e.g., n.1, n.2, etc.)"""
        self.subsection_counter += 1
        section_number = self.state_manager.sections[self.get_section_name()].number
        subsection_number = f"{section_number}.{self.subsection_counter}"
        numbered_title = f"{subsection_number} {title}"
        
        # Register subsection in TOC/LOF/LOT system (same pattern as other processors)
        bookmark_id = f"subsection_{self.get_section_name()}_{self.subsection_counter}"
        
        subsection_item = NumberedItem(
            number=subsection_number,
            title=title,
            section_context=self.get_section_name(),
            bookmark_id=bookmark_id
        )
        
        # Add to the state manager's tracking
        self.state_manager.all_items.append(subsection_item)
        self.state_manager.bookmarks[bookmark_id] = subsection_item
        
        return numbered_title

    def decode_and_save_image(self, base64_image: str) -> BytesIO:
        """Decode base64 image and return as BytesIO stream"""
        try:
            # Remove data URL prefix if present
            if base64_image.startswith('data:image'):
                base64_image = base64_image.split(',')[1]
            
            # Decode the base64 image
            image_data = base64.b64decode(base64_image)
            return BytesIO(image_data)
        except Exception as e:
            logger.error(f"Error decoding image: {e}")
            return None

    def _styled_table(self, rows: list, col_widths: list) -> Table:
        cell = ParagraphStyle('NoticeCell', parent=self.styles['Normal'], fontName='AvenirNext-Roman', fontSize=8.5, leading=10)
        head = ParagraphStyle('NoticeHead', parent=cell, fontName='AvenirNext-Bold', textColor=colors.white)
        data = [[Paragraph(str(v), head if r == 0 else cell) for v in row] for r, row in enumerate(rows)]
        table = Table(data, colWidths=col_widths, repeatRows=1, hAlign="LEFT")
        table.setStyle(TableStyle([
            ('BACKGROUND', (0, 0), (-1, 0), HexColor('#0F9ED5')),
            ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
            ('GRID', (0, 0), (-1, -1), 0.5, HexColor('#BFBFBF')),
            ('TOPPADDING', (0, 0), (-1, -1), 4),
            ('BOTTOMPADDING', (0, 0), (-1, -1), 4),
        ]))
        return table

    TECHNOLOGY_LABELS = {"solar": "Solar PV", "bess": "BESS", "datacenter": "Data Center"}

    def _notice_structure_tables(self, structures: list) -> List[Flowable]:
        """One summary row per technology, then the boundary points with one column per technology.

        Every technology is screened on the same boundary points (only the height differs), so the
        points are listed once instead of one near-identical table per structure.
        """
        if not structures:
            return []
        label = lambda s: self.TECHNOLOGY_LABELS.get(s.get("project_type"), s.get("faa_structure_type"))
        summary = [[
            label(s), s.get("faa_structure_type"), f"{s.get('height_ft', 0):g}", s.get("points_screened"),
            s.get("points_exceeding"), f"{(s.get('highest_point') or {}).get('amsl_ft', 0):g}",
            "Required" if s.get("notice_required") else "Not required",
        ] for s in structures]
        out = self.report_table(
            ["Technology", "FAA Structure Type", "Height AGL (ft)", "Points Screened", "Points Exceeding",
             "Highest AMSL (ft)", "FAA Notice"],
            summary, key="faa_notice_summary", title="OE/AAA Pre-screening Results by Technology",
            widths=[1.1, 1.2, 0.9, 0.9, 0.9, 1.0, 1.0],
        )
        # Points: the union of each structure's representative points, in boundary order.
        points: dict = {}
        for s in structures:
            for p in s.get("table_points") or []:
                points.setdefault(p["label"], p)
        by_structure = [{p["label"]: p for p in s.get("table_points") or []} for s in structures]
        rows = []
        for name, p in points.items():
            row = [name, f"{p['lat']:.6f}°", f"{p['lon']:.6f}°", f"{p['site_elev_ft']}"]
            for s, lookup in zip(structures, by_structure):
                q = lookup.get(name)
                amsl = q["amsl_ft"] if q else p["site_elev_ft"] + s.get("height_ft", 0)
                row.append(f"{amsl:g} ({'Exceeds' if q and q['exceeds'] else 'No'})")
            rows.append(row)
        out += self.report_table(
            ["ID", "Latitude", "Longitude", "Site Elev. (ft)"]
            + [f"{label(s)} AMSL (ft) ({s.get('height_ft', 0):g} ft AGL)" for s in structures],
            rows, key="faa_notice_points", title="OE/AAA Pre-screening - Representative Boundary Points",
            widths=[0.5, 1.1, 1.1, 0.9] + [1.0] * len(structures),
        )
        screened = max(s.get("points_screened", 0) for s in structures)
        if screened > len(rows):
            out.append(Paragraph(
                "The table shows representative points; all boundary points were screened for each technology.",
                self.styles['FigureCaption']))
        verdict = (MSG_REQUIRED_TEXT if any(s.get("notice_required") for s in structures) else MSG_NOT_REQUIRED_TEXT)
        out.append(Paragraph(verdict, self.styles['DefinitionParagraph']))
        return out

    def _notice_criteria_flowables(self, notice: dict) -> List[Flowable]:
        """FAA Notice Criteria pre-screen: DDR text, OE/AAA results per structure, nearby facilities."""
        out: List[Flowable] = [
            Paragraph(para, self.styles['DefinitionParagraph'])
            for para in (notice.get("analysis_summary") or "").split("\n\n") if para.strip()
        ]
        page_width = letter[0] - 1.5*inch
        out += self._notice_structure_tables(notice.get("structures") or [])
        airports = notice.get("nearby_airports") or []
        if airports:
            rows = [["Facility", "Type", "Use", "Longest Runway (ft)", "Distance (mi)", "Direction"]]
            for a in airports:
                rows.append([f"{a['name']} ({a['id']})", a["type"], a["use"],
                             f"{a['longest_runway_ft']:,}" if a.get("longest_runway_ft") else "-",
                             f"{a['distance_mi']:g}", a["direction"]])
            table_number = self.state_manager.add_table("faa_nearby_airports", "Airports within 10 NM", self.get_section_name())
            caption = Paragraph(f"{table_number}: Airports within 10 NM", self.styles['TableCaption'])
            caption._bookmark_key = "table_faa_nearby_airports"
            caption._bookmark_type = "table"
            out += [Spacer(1, 0.15*inch), caption, Spacer(1, 0.05*inch),
                    self._styled_table(rows, [page_width * w for w in (0.34, 0.13, 0.11, 0.16, 0.13, 0.13)])]
        if notice.get("energy_note"):
            out += [Spacer(1, 0.1*inch),
                    Paragraph(f"<b>Note:</b> {MSG_ENERGY_TEXT}", self.styles['DefinitionParagraph'])]
        return out

    def process_section(self, section: Section) -> List[Flowable]:
        """Process Aviation and Communication Compliance section"""
        logger.info("=== AVIATION AND COMMUNICATION COMPLIANCE PROCESSOR ===")
        
        aviation_content = []
        
        # Add numbered section title (using state manager)
        section_title = self.add_section_title()
        section_title._bookmark_key = f"section_{self.get_section_name()}"
        section_title._bookmark_type = "section"
        aviation_content.append(section_title)
        
        # Add aviation and communication compliance description
        aviation_description = ("Aviation and communication compliance is essential for energy project development. "
                               "This section covers FAA (Federal Aviation Administration) compliance requirements "
                               "and FCC (Federal Communication Commission) compliance requirements to ensure the "
                               "project meets all regulatory standards and does not interfere with aviation operations "
                               "or communication infrastructure.")
        aviation_content.append(Paragraph(aviation_description, self.styles['DefinitionParagraph']))
        aviation_content.append(Spacer(1, 0.1*inch))
        
        # Process each subsection (FCC first, then FAA)
        if section.subsections:
            for i, subsection in enumerate(section.subsections):
                # Get subsection title
                display_title = subsection.title
                
                # Add numbered subsection title
                subsection_title = self.add_numbered_subsection(display_title)
                subsection_paragraph = Paragraph(subsection_title, self.subsection_style)
                subsection_paragraph._bookmark_key = f"subsection_{self.get_section_name()}_{self.subsection_counter}"
                subsection_paragraph._bookmark_type = "subsection"
                aviation_content.append(subsection_paragraph)
                
                # Add subsection text content
                if subsection.name == "fcc" and subsection.fccTvStationsData:
                    fcc_data = subsection.fccTvStationsData
                    total_towers = fcc_data.total_towers or 0
                    total_tv = fcc_data.total_tv_stations or 0
                    total_fm = fcc_data.total_fm_stations or 0
                    total_am = fcc_data.total_am_stations or 0
                    total_asr = fcc_data.total_asr_towers or 0

                    if total_towers > 0:
                        breakdown = describe_counts([
                            (total_tv, "TV station", "TV stations"),
                            (total_fm, "FM station", "FM stations"),
                            (total_am, "AM station", "AM stations"),
                            (total_asr, "ASR tower", "ASR towers"),
                        ])
                        breakdown_sentence = f"These include {breakdown}. " if breakdown else ""
                        fcc_text = (f"During the late development stage, it's essential to assess compliance with FCC requirements. "
                                   f"There are <b>{total_towers}</b> communication towers present in a two-mile radius of the project site. "
                                   f"{breakdown_sentence}Additionally, during construction, precautions must be taken to "
                                   f"avoid disrupting tower operations, which may involve coordination with the tower operators. Proper "
                                   f"planning and mitigation strategies will be crucial to integrating the FCC towers into the overall "
                                   f"development plan while ensuring uninterrupted functionality for both the towers and the structure.")
                    else:
                        fcc_text = (f"During the late development stage, it's essential to assess compliance with FCC requirements. "
                                   f"<b>No</b> communication towers were identified within a two-mile radius of the project site. "
                                   f"Proper planning and mitigation strategies will still be crucial to integrating any FCC towers "
                                   f"identified in future surveys into the overall development plan while ensuring uninterrupted "
                                   f"functionality for both the towers and the structure.")
                    aviation_content.append(Paragraph(fcc_text, self.styles['DefinitionParagraph']))

                elif subsection.name == "faa" and subsection.faaObstaclesData:
                    faa_data = subsection.faaObstaclesData
                    total_obstacles = faa_data.total_obstacles or 0

                    if total_obstacles > 0:
                        faa_text_1 = (f"Based on FAA compliance and USAF data, <b>{total_obstacles}</b> FAA towers are located within a "
                                     f"two-mile radius of the project site. FAA obstructions, such as tall structures, or buildings nearby, "
                                     f"may influence the design and height specifications of the structure, potentially imposing constraints "
                                     f"on its overall configuration and capacity. These factors are critical to ensuring compliance with "
                                     f"airspace safety regulations.")
                    else:
                        faa_text_1 = (f"Based on FAA compliance and USAF data, <b>no</b> FAA towers are located within a "
                                     f"two-mile radius of the project site. FAA obstructions, such as tall structures, or buildings nearby, "
                                     f"may influence the design and height specifications of the structure, potentially imposing constraints "
                                     f"on its overall configuration and capacity. These factors are critical to ensuring compliance with "
                                     f"airspace safety regulations.")
                    aviation_content.append(Paragraph(faa_text_1, self.styles['DefinitionParagraph']))
                    
                    faa_text_2 = (f"To address potential limitations, a detailed evaluation of FAA regulations and adherence to safety guidelines is essential during the planning and construction phases. It is recommended to obtain FAA and FCC approval for this development, considering the identified FAA obstructions in the surrounding area.")
                    aviation_content.append(Paragraph(faa_text_2, self.styles['DefinitionParagraph']))
                
                elif subsection.name == "faa-notice-criteria" and subsection.noticeCriteriaData:
                    aviation_content.extend(self._notice_criteria_flowables(subsection.noticeCriteriaData))

                # Add map screenshot (the spacer goes only before an image: a trailing spacer
                # ahead of the page break below can push a blank page)
                if subsection.screenshot:
                    aviation_content.append(Spacer(1, 0.2*inch))
                    img_stream = self.decode_and_save_image(subsection.screenshot)
                    if img_stream:
                        page_width = letter[0] - 1.5*inch  # Account for margins
                        scale_factor = page_width / TARGET_WIDTH
                        scaled_height = TARGET_HEIGHT * scale_factor
                        
                        img = Image(img_stream, width=page_width, height=scaled_height)
                        aviation_content.append(img)
                        
                        # Add figure caption and register in LOF
                        figure_number = self.state_manager.add_figure(f"{subsection.name}_map", f"{display_title} Map", self.get_section_name())
                        caption = f"{figure_number}: {display_title} Map"
                        figure_caption = Paragraph(caption, self.styles['FigureCaption'])
                        figure_caption._bookmark_key = f"figure_{subsection.name}_map"
                        figure_caption._bookmark_type = "figure"
                        aviation_content.append(figure_caption)
                
                # Add page breaks between subsections (no Spacer before break — same blank-page issue as full-page map)
                if i < len(section.subsections) - 1:
                    aviation_content.append(PageBreakIfNotEmpty())
        
        logger.info(f"=== AVIATION AND COMMUNICATION COMPLIANCE COMPLETED - {len(aviation_content)} content items ===")
        return aviation_content

