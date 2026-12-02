"""Feasibility Score Matrix PDF processor (DDR section 2: Land Parcel Feasibility Score Matrix)."""

import logging
from typing import List

from reportlab.lib import colors
from reportlab.lib.colors import HexColor
from reportlab.lib.enums import TA_CENTER, TA_JUSTIFY
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import inch
from reportlab.platypus import Flowable, Paragraph, Spacer, Table, TableStyle

try:
    from .pdf_base_processor import BasePDFProcessor
    from .pdf_models import Section
except ImportError:
    from pdf_base_processor import BasePDFProcessor
    from pdf_models import Section

logger = logging.getLogger(__name__)

# The manual DDR's table colours.
_HEADER_BLUE = HexColor("#199ED9")
_BAND_BLUE = HexColor("#CEECF9")
_GRID_BLUE = HexColor("#6EC6EE")


class FeasibilityMatrixProcessor(BasePDFProcessor):
    def get_section_name(self) -> str:
        return "feasibility-matrix"

    def get_section_title(self) -> str:
        return "Land Parcel: Feasibility Score Matrix"

    def process_section(self, section: Section) -> List[Flowable]:
        data = section.feasibilityMatrixData or {}
        title = self.add_section_title()
        title._bookmark_key = f"section_{self.get_section_name()}"
        title._bookmark_type = "section"
        content: List[Flowable] = [title, Paragraph(data.get("analysis_summary") or "", self.styles["DefinitionParagraph"])]

        # Laid out like the manual DDR's matrix: two header rows, one numbered item per
        # screening group with its sub-criteria as (a), (b)..., rows banded alternately.
        cell = ParagraphStyle("FmCell", parent=self.styles["Normal"], fontName="AvenirNext-Roman", fontSize=9, leading=11.5)
        head = ParagraphStyle("FmHead", parent=cell, fontName="AvenirNext-Bold", fontSize=8, leading=10, textColor=colors.white)
        sub_head = ParagraphStyle("FmSubHead", parent=cell, fontSize=8, leading=10, alignment=TA_CENTER)
        center = ParagraphStyle("FmCenter", parent=cell, alignment=TA_CENTER)
        remarks = ParagraphStyle("FmRemarks", parent=cell, alignment=TA_JUSTIFY)
        total_style = ParagraphStyle("FmTotal", parent=center, fontName="AvenirNext-Bold")
        note_style = ParagraphStyle("FmNote", parent=remarks, fontName="AvenirNext-Italic")
        rows = [
            [Paragraph(h, head) for h in ("Item", "Screening Criteria", "Screening criteria details", "Score Matrix", "", "Remarks")],
            ["", "", "", Paragraph("Max.", sub_head), Paragraph("Actual", sub_head), ""],
        ]
        style = [
            ("BACKGROUND", (0, 0), (-1, 0), _HEADER_BLUE),
            ("SPAN", (3, 0), (4, 0)),
            ("BACKGROUND", (0, 1), (-1, 1), _BAND_BLUE),
        ]
        criteria = data.get("criteria") or []
        groups: List[List[dict]] = []
        for c in criteria:
            if groups and groups[-1][0].get("group") == c.get("group"):
                groups[-1].append(c)
            else:
                groups.append([c])
        for item, members in enumerate(groups, start=1):
            first = len(rows)
            for letter_index, c in enumerate(members):
                tag = f"({chr(ord('a') + letter_index)})"
                if len(members) > 1:
                    details = f"{tag} {c['criterion']}" + (f"<br/>{c['details']}" if c.get("details") else "")
                else:
                    details = f"{tag} {c.get('details') or c['criterion']}"
                rows.append([
                    Paragraph(str(item), cell) if letter_index == 0 else "",
                    Paragraph(c.get("group") or c["criterion"], cell) if letter_index == 0 else "",
                    Paragraph(details, cell),
                    Paragraph(str(c["max"]), center),
                    Paragraph("-" if c.get("score") is None else str(c["score"]), center),
                    Paragraph(c.get("remarks") or "", remarks),
                ])
            if len(members) > 1:
                style += [("SPAN", (0, first), (0, len(rows) - 1)), ("SPAN", (1, first), (1, len(rows) - 1))]
        # The first data row is white, then alternating, as in the DDR; a group's item and
        # criteria cells take the colour of its first row.
        for r in range(3, len(rows), 2):
            style.append(("BACKGROUND", (0 if rows[r][0] != "" else 2, r), (-1, r), _BAND_BLUE))

        total = data.get("total_score", 0)
        note = ""
        if data.get("max_evaluated", 0) < data.get("total_max", 100):
            note = f"The score of {total} does not include those parameters which are yet to be evaluated."
        rows.append([Paragraph("Total Score", total_style), "", "",
                     Paragraph(str(data.get("total_max", 100)), total_style), Paragraph(str(total), total_style),
                     Paragraph(note, note_style)])
        style += [("SPAN", (0, -1), (2, -1)), ("BACKGROUND", (0, -1), (-1, -1), _BAND_BLUE)]

        width = letter[0] - 1.5 * inch
        table = Table(rows, colWidths=[width * w for w in (0.066, 0.154, 0.325, 0.064, 0.073, 0.318)], repeatRows=2)
        table.setStyle(TableStyle(style + [
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
            ("GRID", (0, 0), (-1, -1), 0.5, _GRID_BLUE),
            ("TOPPADDING", (0, 0), (-1, -1), 3),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
        ]))
        number = self.state_manager.add_table("feasibility_matrix", "Land Parcel - Feasibility Score Matrix", self.get_section_name())
        caption = Paragraph(f"{number}: Land Parcel - Feasibility Score Matrix", self.styles["TableCaption"])
        caption._bookmark_key = "table_feasibility_matrix"
        caption._bookmark_type = "table"
        content += [Spacer(1, 0.1 * inch), caption, Spacer(1, 0.05 * inch), table]
        return content
