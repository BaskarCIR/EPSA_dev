"""
Electrical Infrastructure PDF processor that replicates exact logic from reports.py
"""

import io
import logging
from typing import List, Dict, Any, Optional, Tuple, Callable
from reportlab.lib.pagesizes import letter
from reportlab.lib.units import inch
from reportlab.platypus import Flowable, KeepTogether, Paragraph, Spacer, Table, TableStyle, Image, PageBreakIfNotEmpty
from reportlab.lib import colors
from reportlab.lib.colors import HexColor
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.enums import TA_LEFT, TA_CENTER, TA_RIGHT
from xml.sax.saxutils import escape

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

try:
    from app.services.project_types import has_project_type, project_types
except ImportError:
    def project_types(primary, components=None):  # type: ignore
        p = str(primary or "solar").strip().lower() or "solar"
        comps = [str(c).strip().lower() for c in (components or []) if str(c).strip()]
        return [p, *[c for c in comps if c != p]]

    def has_project_type(types, project_type):  # type: ignore
        return project_type in set(types)

logger = logging.getLogger(__name__)

# Display cap per distribution table (solar / BESS). Clip query unchanged.
ELECTRICAL_DISTRIBUTION_TABLE_ROW_LIMIT = 100
# PDF layout: vertical tables only; chunk attribute columns when too wide for one page.
# All display rows go in one Table per attribute chunk; ReportLab splitByRow + repeatRows
# repeats the header only at the top of a new page (not mid-page segment batches).
ELECTRICAL_DISTRIBUTION_FIELDS_PER_TABLE = 9
ELECTRICAL_DISTRIBUTION_PDF_CELL_MAX_CHARS = 500
DISTRIBUTION_STICKY_FIELDS = (
    "distance_from_edge",
    "feeder_id",
    "feeder_name",
    "owner_name",
)
# BESS charging/discharging PDF tables: only these identity cols are sticky.
BESS_DISTRIBUTION_STICKY_FIELDS = (
    "distance_from_edge",
    "owner_name",
    "category",
)
# Curated BESS body attributes (whitelist). All other raw keys are omitted from PDF tables.
BESS_DISTRIBUTION_REPORT_FIELDS = (
    "category",
    "sub_category",
    "distance_to_substation",
    "feeder_circuit_designation_file",
    "feeder_maximum_hosting_capacity_mw",
    "feeder_minimum_hosting_capacity_mw",
    "feeder_queued_dg_mw",
    "feeder_voltage_kv",
    "gridforce_feeder_url",
    "nyiso_load_zone",
    "nyiso_transmission_subzone",
    "operating_company",
    "phases",
    "primary_hosting_capacity_mw",
    "primary_voltage_kv",
    "substation_bank_name",
    "substation_bank_peak_mw",
    "substation_bank_queued_dg_mw",
    "substation_bank_total_dg_mw",
    "transmission_node",
    "notes",
    "feeder1",
)
BESS_DISTRIBUTION_REPORT_FIELD_SET = set(BESS_DISTRIBUTION_REPORT_FIELDS)
# Long URL columns get extra width in PDF tables; other columns keep relative weight 1.0.
DISTRIBUTION_WIDE_FIELD_WEIGHTS = {
    "gridforce_feeder_url": 3.0,
    "gridforce_substation_url": 3.0,
}
DISTRIBUTION_STANDARD_FIELD_ORDER = (
    "feeder_id",
    "feeder_name",
    "owner_name",
    "state_code",
    "substation",
    "voltage_kv",
    "hosting_capacity_kw",
)

def format_value(value):
    """Format numeric values with proper formatting"""
    if value is None or value == -999999:
        return "-"
    try:
        return f"{float(value):,.0f}"
    except (ValueError, TypeError):
        return str(value) if value else "-"


def _interconnection_capacity_mw(iq: Dict[str, Any]) -> float:
    """PDF model uses capacity_mw; API/DB often exposes mw_capacity."""
    v = iq.get("capacity_mw")
    if v is None or v == "":
        v = iq.get("mw_capacity")
    try:
        return float(v) if v not in (None, "") else 0.0
    except (TypeError, ValueError):
        return 0.0


def _interconnection_service_type(iq: Dict[str, Any]) -> str:
    v = iq.get("service_type")
    if v is not None and str(v).strip():
        return str(v).strip()
    for alt in ("iso_service_type", "project_service", "svc_type", "service", "queue_service_type"):
        a = iq.get(alt)
        if a is not None and str(a).strip():
            return str(a).strip()
    return "-"


class ElectricalInfrastructureProcessor(BasePDFProcessor):
    def __init__(self, state_manager: DocumentStateManager, styles: dict):
        super().__init__(state_manager, styles)
        self.subsection_counter = 0
        
        # Create subsection style (blue, non-bold)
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
        
        # Define common table styles matching soil survey tables (EXACT from reports.py)
        self.header_style = ParagraphStyle(
            'HeaderStyle',
            parent=self.styles['Normal'],
            fontSize=10.5,
            leading=12,
            fontName='AvenirNext-Bold',
            alignment=TA_CENTER,
            textColor=colors.white
        )
        
        self.data_style = ParagraphStyle(
            'DataStyle',
            parent=self.styles['Normal'],
            fontName='AvenirNext-Roman',
            fontSize=9,
            leading=11,
            alignment=TA_LEFT
        )
        
        self.value_style = ParagraphStyle(
            'ValueStyle',
            parent=self.styles['Normal'],
            fontName='AvenirNext-Roman',
            fontSize=9,
            leading=11,
            alignment=TA_RIGHT
        )

    def get_section_name(self) -> str:
        return "electrical-infrastructure"

    def get_section_title(self) -> str:
        return "Electrical Infrastructure"
    
    def add_numbered_subsection(self, title: str) -> str:
        """Add a numbered subsection (e.g., 10.1, 10.2, etc.)"""
        self.subsection_counter += 1
        section_number = self.state_manager.sections[self.get_section_name()].number
        subsection_number = f"{section_number}.{self.subsection_counter}"
        numbered_title = f"{subsection_number} {title}"
        
        # Register subsection in TOC/LOF/LOT system (same pattern as meteorology processor)
        from .pdf_numbering_manager import NumberedItem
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

    def process_section(self, section: Section, request=None) -> List[Flowable]:
        """Process electrical infrastructure section with EXACT reports.py logic"""
        logger.info("=== ELECTRICAL INFRASTRUCTURE PROCESSOR - EXACT LEGACY LOGIC ===")
        
        if not section.electricalInfrastructureData:
            logger.warning("No electrical infrastructure data found")
            return []
        
        electrical_data = section.electricalInfrastructureData

        # Gate solar / BESS distribution subsections by project technologies.
        types = project_types(
            getattr(request, "projectType", None) if request is not None else None,
            getattr(request, "projectComponents", None) if request is not None else None,
        )
        includes_solar = has_project_type(types, "solar")
        includes_bess = has_project_type(types, "bess")
        
        infra_content = []
        
        # Add numbered section title (using state manager)
        section_title = self.add_section_title()
        section_title._bookmark_key = f"section_{self.get_section_name()}"
        section_title._bookmark_type = "section"
        infra_content.append(section_title)
        
        # Add main electrical infrastructure summary (EXACT from reports.py)
        infra_summary = ("This section provides a comprehensive analysis of electrical infrastructure within the project area, "
                        "including service territories, distribution lines, transmission lines, and substations. Understanding "
                        "the existing electrical infrastructure is critical for determining interconnection requirements, "
                        "utility coordination, and project feasibility.")
        infra_content.append(Paragraph(infra_summary, self.styles['DefinitionParagraph']))
        infra_content.append(Spacer(1, 0.2*inch))
        
        # Always include shared subsections; solar / BESS distribution only when the
        # project includes that technology (BESS-only → no solar distribution, etc.).
        infra_content.extend(self._process_service_territories(section, electrical_data))
        infra_content.extend(self._process_interconnection_queue(section, electrical_data))
        infra_content.extend(self._process_electricity_price(section, electrical_data))
        if includes_solar:
            infra_content.extend(self._process_distribution_lines(section, electrical_data))
        if includes_bess:
            infra_content.extend(self._process_bess_distribution_lines(section, electrical_data))
        infra_content.extend(self._process_transmission_lines(section, electrical_data))
        infra_content.extend(self._process_substations(section, electrical_data))
        
        logger.info(f"=== ELECTRICAL INFRASTRUCTURE COMPLETED - {len(infra_content)} content items ===")
        # Allow the section to naturally paginate; avoid forcing entire section on one page
        return infra_content
    
    def _process_service_territories(self, section: Section, electrical_data) -> List[Flowable]:
        """Process Service Territories subsection with EXACT reports.py logic"""
        st_content = []
        territories = getattr(electrical_data, "service_territories", None) or []
        
        # 10.1 Service Territories (numbered subsection)
        subsection_title = self.add_numbered_subsection("Service Territories")
        subsection_idx = self.subsection_counter
        subsection_paragraph = Paragraph(subsection_title, self.subsection_style)
        subsection_paragraph._bookmark_key = f"subsection_{self.get_section_name()}_{subsection_idx}"
        subsection_paragraph._bookmark_type = "subsection"
        st_content.append(subsection_paragraph)
        
        # Service Territories Summary (EXACT from reports.py)
        if territories:
            identified = f"Analysis identified <b>{len(territories)}</b> service territor{'y' if len(territories) == 1 else 'ies'} covering the project area."
        else:
            identified = "Analysis identified <b>no</b> service territories covering the project area."
        st_summary = ("Service territories represent the geographic areas served by electric utilities. These boundaries define "
                     "which utility company provides electric service to customers within specific regions. Understanding service "
                     "territory coverage is essential for determining interconnection requirements, utility coordination, and "
                     f"regulatory compliance. {identified}")
        st_content.append(Paragraph(st_summary, self.styles['DefinitionParagraph']))
        st_content.append(Spacer(1, 0.15*inch))
        
        # Service Territory Screenshot (EXACT from reports.py)
        if section.serviceTerritoriesScreenshot:
            img_stream = self.decode_and_save_image(section.serviceTerritoriesScreenshot)
            page_width = letter[0] - 1.5*inch
            scale_factor = page_width / TARGET_WIDTH
            scaled_height = TARGET_HEIGHT * scale_factor
            
            img = Image(img_stream, width=page_width, height=scaled_height)
            st_content.append(img)
            
            # Add figure caption and register in LOF
            figure_number = self.state_manager.add_figure("service_territories_map", "Service Territories Map", self.get_section_name())
            caption = f"{figure_number}: Service Territories Map"
            figure_caption = Paragraph(caption, self.styles['FigureCaption'])
            figure_caption._bookmark_key = "figure_service_territories_map"
            figure_caption._bookmark_type = "figure"
            st_content.append(figure_caption)
            st_content.append(Spacer(1, 0.15*inch))

            
        
        # Service Territories Table - Optimized columns (removed Regulated, Address, Website)
        if not territories:
            return st_content

        service_headers = [Paragraph(h, self.header_style) for h in 
                         ["Name", "Holding Company", "Type", "Coverage (%)", "Customers", "Summer Peak (MW)", "Winter Peak (MW)"]]
        service_data = [service_headers]
        
        for territory in territories:
            # Add color indicator in the first column (EXACT from reports.py)
            color_box = f'<font color="{territory.color or "#FF0000"}">●</font>'
            territory_name_with_color = f'{color_box} {territory.service_territory_name or "-"}'
            holding_company = (
                territory.get("holding_company")
                if isinstance(territory, dict)
                else getattr(territory, "holding_company", None)
            )
            if holding_company in (None, "", -999999, "NOT AVAILABLE"):
                holding_company_display = "-"
            else:
                holding_company_display = str(holding_company)
            
            service_data.append([
                Paragraph(territory_name_with_color, self.data_style),
                Paragraph(holding_company_display, self.data_style),
                Paragraph(territory.type or "-", self.data_style),
                Paragraph(f"({territory.coverage_percent:.1f}%)" if territory.coverage_percent and territory.coverage_percent != -999999 else "-", self.value_style),
                Paragraph(f"{territory.customers:,}" if territory.customers and territory.customers != -999999 else "-", self.value_style),
                Paragraph(format_value(territory.summer_peak) if territory.summer_peak != -999999 else "-", self.value_style),
                Paragraph(format_value(territory.winter_peak) if territory.winter_peak != -999999 else "-", self.value_style)
            ])
        
        service_table = Table(service_data, colWidths=[1.5*inch, 1.3*inch, 0.85*inch, 0.85*inch, 0.85*inch, 1.05*inch, 1.05*inch], repeatRows=1)
        service_table.setStyle(TableStyle([
            ('BACKGROUND', (0, 0), (-1, 0), HexColor('#0F9ED5')),
            ('TEXTCOLOR', (0, 0), (-1, 0), colors.white),
            ('FONTNAME', (0, 0), (-1, 0), 'AvenirNext-Bold'),
            ('ALIGN', (0, 0), (-1, 0), 'CENTER'),
            ('ALIGN', (3, 1), (-1, -1), 'RIGHT'),
            ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
            ('TOPPADDING', (0, 0), (-1, -1), 4),
            ('BOTTOMPADDING', (0, 0), (-1, -1), 4),
            ('GRID', (0, 0), (-1, -1), 0.5, HexColor('#BFBFBF')),
            ('LINEBELOW', (0, 0), (-1, 0), 1, HexColor('#BFBFBF')),
        ]))
        # Add table caption and register in LOT (ABOVE table)
        table_number = self.state_manager.add_table("service_territories", "Service Territories", self.get_section_name())
        caption = f"{table_number}: Service Territories"
        table_caption = Paragraph(caption, self.styles['TableCaption'])
        table_caption._bookmark_key = "table_service_territories"
        table_caption._bookmark_type = "table"
        st_content.append(table_caption)
        st_content.append(Spacer(1, 0.1*inch))
        st_content.append(service_table)

        
        return st_content

    @staticmethod
    def _line_distance_sort_key(line_dict: dict) -> float:
        dist = line_dict.get("distance_from_edge")
        try:
            return float(dist) if dist is not None else float("inf")
        except (TypeError, ValueError):
            return float("inf")

    @staticmethod
    def _normalize_field_compare_value(value: Any) -> str:
        """
        Meaningful normalize for BESS uniqueness:
        null / blank / '-' / numeric zero → empty (ignored).
        Non-zero numbers, text, IDs, URLs remain meaningful.
        """
        if value is None:
            return ""
        if isinstance(value, bool):
            return "true" if value else "false"
        if isinstance(value, (int, float)) and not isinstance(value, bool):
            if isinstance(value, float) and value != value:  # NaN
                return ""
            if value == -999999 or value == 0:
                return ""
            if isinstance(value, float) and value != int(value):
                return f"{value:.6f}"
            return str(int(value) if isinstance(value, float) and value == int(value) else value)
        text = str(value).strip()
        if text in ("", "-", "null", "undefined", "0", "0.0", "0.00"):
            return ""
        try:
            as_num = float(text)
            if as_num == 0:
                return ""
            # Align string numbers (11260.5 vs 11260.50) with numeric normalize.
            if as_num == int(as_num):
                return str(int(as_num))
            return f"{as_num:.6f}"
        except (TypeError, ValueError):
            pass
        return text

    def _dedupe_unique_segment_attribute_rows(
        self,
        lines: list,
        line_to_dict,
        varying_keys: List[str],
    ) -> List[Dict[str, Any]]:
        """Collapse displayed BESS rows to unique varying-attribute combinations + segment_count."""
        if not varying_keys or not lines:
            return []

        by_signature: Dict[str, Dict[str, Any]] = {}
        for line in lines:
            row = line_to_dict(line)
            parts = [f"{key}={self._normalize_field_compare_value(row.get(key))}" for key in varying_keys]
            signature = "|".join(parts)
            try:
                dist = float(row.get("distance_from_edge"))
            except (TypeError, ValueError):
                dist = float("inf")

            existing = by_signature.get(signature)
            if existing is None:
                values = {key: row.get(key) for key in varying_keys}
                values["segment_count"] = 1
                values["_sort_distance"] = dist
                by_signature[signature] = values
            else:
                existing["segment_count"] = int(existing.get("segment_count") or 0) + 1
                if dist < float(existing.get("_sort_distance", float("inf"))):
                    existing["_sort_distance"] = dist
                    for key in varying_keys:
                        existing[key] = row.get(key)

        unique_rows = list(by_signature.values())
        unique_rows.sort(
            key=lambda r: (
                float(r.get("_sort_distance", float("inf"))),
                int(r.get("segment_count") or 0),
            )
        )
        for row in unique_rows:
            row.pop("_sort_distance", None)
        return unique_rows

    def _partition_constant_vs_varying_fields(
        self,
        lines: list,
        line_to_dict,
        candidate_keys: List[str],
    ) -> Tuple[List[Tuple[str, Any]], List[str]]:
        """
        Split attributes for BESS PDF tables using meaningful values only:
        - 0 meaningful → omit
        - 1 meaningful unique → Attribute / Value summary
        - 2+ meaningful unique → segment table columns
        """
        if not candidate_keys:
            return [], []
        if not lines:
            return [], list(candidate_keys)

        constant_fields: List[Tuple[str, Any]] = []
        varying_keys: List[str] = []

        for key in candidate_keys:
            unique: Dict[str, Any] = {}
            for line in lines:
                raw = line_to_dict(line).get(key)
                norm = self._normalize_field_compare_value(raw)
                if norm == "":
                    continue
                if norm not in unique:
                    unique[norm] = raw
            if not unique:
                continue
            if len(unique) == 1:
                only = next(iter(unique.values()))
                constant_fields.append((key, only))
            else:
                varying_keys.append(key)

        return constant_fields, varying_keys

    def _append_bess_common_attributes_table(
        self,
        dist_content: List[Flowable],
        constant_fields: List[Tuple[str, Any]],
        format_field_value,
        format_header_name: Callable[[str], str],
    ) -> None:
        """Two-column Attribute / Value table for fields identical across displayed segments."""
        if not constant_fields:
            return

        dist_content.append(
            Paragraph("<b>Properties</b>", ParagraphStyle(name="BessCommonAttrsHead", fontSize=10))
        )
        dist_content.append(Spacer(1, 0.06 * inch))

        available_width = letter[0] - 2.25 * inch
        col_widths = [available_width * 0.38, available_width * 0.62]
        table_data: List[list] = [
            [
                Paragraph("<b>Attribute</b>", self.header_style),
                Paragraph("<b>Value</b>", self.header_style),
            ]
        ]
        for key, value in constant_fields:
            table_data.append(
                [
                    Paragraph(self._pdf_cell_text(format_header_name(key)), self.value_style),
                    Paragraph(self._pdf_cell_text(format_field_value(value)), self.value_style),
                ]
            )

        common_table = Table(table_data, colWidths=col_widths, repeatRows=1)
        common_table.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), HexColor("#0F9ED5")),
                    ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                    ("FONTNAME", (0, 0), (-1, 0), "AvenirNext-Bold"),
                    ("BACKGROUND", (0, 1), (0, -1), HexColor("#F3F4F6")),
                    ("ALIGN", (0, 0), (-1, -1), "LEFT"),
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                    ("TOPPADDING", (0, 0), (-1, -1), 4),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                    ("GRID", (0, 0), (-1, -1), 0.5, HexColor("#BFBFBF")),
                    ("WORDWRAP", (0, 0), (-1, -1), "CJK"),
                ]
            )
        )
        dist_content.append(common_table)
        dist_content.append(Spacer(1, 0.12 * inch))

    def _table_display_lines(self, lines: list, line_to_dict) -> Tuple[list, int]:
        """Nearest-N rows for PDF tables; full in-buffer count returned separately."""
        ordered = sorted(lines, key=lambda line: self._line_distance_sort_key(line_to_dict(line)))
        total = len(ordered)
        limit = ELECTRICAL_DISTRIBUTION_TABLE_ROW_LIMIT
        return ordered[:limit], total

    @staticmethod
    def _truncation_note_paragraph(total: int, limit: int = ELECTRICAL_DISTRIBUTION_TABLE_ROW_LIMIT) -> Optional[Paragraph]:
        if total <= limit:
            return None
        text = (
            f"<i>Table shows the nearest {limit} segments by distance from the project site "
            f"({total:,} identified within 1 mile).</i>"
        )
        return Paragraph(text, ParagraphStyle(name="DistTableTruncNote", fontSize=9, alignment=TA_LEFT))

    @staticmethod
    def _order_distribution_field_names(field_names: List[str]) -> List[str]:
        """Match web report: standard columns first, then remaining keys alphabetically."""
        names_set = set(field_names)
        ordered: List[str] = []
        for key in DISTRIBUTION_STANDARD_FIELD_ORDER:
            if key in names_set:
                ordered.append(key)
                names_set.discard(key)
        ordered.extend(sorted(names_set))
        return ordered

    @staticmethod
    def _pdf_cell_text(value: str, max_chars: int = ELECTRICAL_DISTRIBUTION_PDF_CELL_MAX_CHARS) -> str:
        text = escape(str(value))
        if len(text) > max_chars:
            return text[: max_chars - 3] + "..."
        return text

    @staticmethod
    def _format_bess_attribute_label(field_name: str) -> str:
        """Display-only: feeder_voltage_kv → Feeder Voltage (KV). Data keys unchanged."""
        name = str(field_name)
        unit_suffix = ""
        lower = name.lower()
        for suffix, label in (("_mw", "(MW)"), ("_kw", "(KW)"), ("_kv", "(KV)")):
            if lower.endswith(suffix):
                name = name[: -len(suffix)]
                unit_suffix = f" {label}"
                break
        parts = [p for p in name.split("_") if p]
        title = " ".join(p[:1].upper() + p[1:].lower() for p in parts)
        return f"{title}{unit_suffix}"

    @staticmethod
    def _distribution_col_widths(field_names: List[str], available_width: float) -> List[float]:
        """Allocate column widths; URL fields get more space, others stay equal among themselves."""
        if not field_names:
            return [available_width]
        weights = [
            float(DISTRIBUTION_WIDE_FIELD_WEIGHTS.get(name, 1.0)) for name in field_names
        ]
        total = sum(weights) or float(len(weights))
        return [available_width * (w / total) for w in weights]

    def _distribution_vertical_table_style(self) -> TableStyle:
        return TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), HexColor("#0F9ED5")),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("FONTNAME", (0, 0), (-1, 0), "AvenirNext-Bold"),
            ("ALIGN", (0, 0), (-1, -1), "LEFT"),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("TOPPADDING", (0, 0), (-1, -1), 4),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
            ("GRID", (0, 0), (-1, -1), 0.5, HexColor("#BFBFBF")),
            ("WORDWRAP", (0, 0), (-1, -1), "CJK"),
        ])

    def _append_distribution_feature_table(
        self,
        dist_content: List[Flowable],
        lines_to_display: list,
        sorted_field_names: list,
        line_to_dict,
        is_valid_value,
        format_field_value,
        table_key: str,
        table_title: str,
        sticky_fields: Tuple[str, ...] = DISTRIBUTION_STICKY_FIELDS,
        preferred_field_order: Optional[Tuple[str, ...]] = None,
        format_header_name: Optional[Callable[[str], str]] = None,
    ) -> None:
        """Vertical tables: lines as rows, attributes as columns.

        Wide attribute sets are split into column chunks only. All display rows for a
        column set share one Table so the header is not re-emitted mid-page for segment
        batches. ReportLab repeatRows repeats the header only when the table continues
        onto a new page.
        """
        if not lines_to_display:
            return

        header_label = format_header_name or (lambda name: name)

        if preferred_field_order:
            order_index = {name: idx for idx, name in enumerate(preferred_field_order)}
            ordered_fields = sorted(
                list(sorted_field_names),
                key=lambda name: (order_index.get(name, len(order_index)), name),
            )
        else:
            ordered_fields = self._order_distribution_field_names(list(sorted_field_names))
        sticky_set = set(sticky_fields)
        body_fields = [f for f in ordered_fields if f not in sticky_set]

        table_number = self.state_manager.add_table(table_key, table_title, self.get_section_name())
        table_caption = Paragraph(f"{table_number}: {table_title}", self.styles["TableCaption"])
        table_caption._bookmark_key = f"table_{table_key}"
        table_caption._bookmark_type = "table"
        dist_content.append(table_caption)
        dist_content.append(Spacer(1, 0.1 * inch))

        available_width = letter[0] - 2.25 * inch
        fields_per_table = ELECTRICAL_DISTRIBUTION_FIELDS_PER_TABLE
        base_style = self._distribution_vertical_table_style()

        if not body_fields:
            field_chunks: List[List[str]] = [[]]
        else:
            field_chunks = [
                body_fields[start : start + fields_per_table]
                for start in range(0, len(body_fields), fields_per_table)
            ]

        for field_slice in field_chunks:
            chunk_field_names: List[str] = []
            seen_fields: set[str] = set()
            for name in sticky_fields:
                if name not in seen_fields:
                    chunk_field_names.append(name)
                    seen_fields.add(name)
            for name in field_slice:
                if name not in seen_fields:
                    chunk_field_names.append(name)
                    seen_fields.add(name)

            header = [
                Paragraph(self._pdf_cell_text(header_label(field_name)), self.header_style)
                for field_name in chunk_field_names
            ]
            table_data: List[list] = [header]
            for line in lines_to_display:
                line_dict = line_to_dict(line)
                row = []
                for field_name in chunk_field_names:
                    value = line_dict.get(field_name)
                    if is_valid_value(value):
                        formatted = format_field_value(value)
                        row.append(
                            Paragraph(self._pdf_cell_text(formatted), self.value_style)
                        )
                    else:
                        row.append(Paragraph("-", self.value_style))
                table_data.append(row)

            col_widths = self._distribution_col_widths(chunk_field_names, available_width)
            chunk_table = Table(table_data, colWidths=col_widths, repeatRows=1)
            chunk_table.splitByRow = 1
            chunk_table.setStyle(base_style)
            dist_content.append(chunk_table)
            dist_content.append(Spacer(1, 0.12 * inch))

    def _process_distribution_lines(self, section: Section, electrical_data) -> List[Flowable]:
        """Process Distribution Lines subsection with EXACT reports.py logic"""
        dist_content = []
        dist_lines = getattr(electrical_data, "distribution_lines", None) or []
        
        # 10.2 Distribution Lines within 1 Mile (numbered subsection)
        subsection_title = self.add_numbered_subsection("Distribution Lines within 1 Mile")
        subsection_idx = self.subsection_counter
        subsection_paragraph = Paragraph(subsection_title, self.subsection_style)
        subsection_paragraph._bookmark_key = f"subsection_{self.get_section_name()}_{subsection_idx}"
        subsection_paragraph._bookmark_type = "subsection"
        dist_content.append(subsection_paragraph)
        
        # Helper function to convert line to dict
        def line_to_dict(line):
            """Convert Pydantic model to dict, preserving all extra fields"""
            if isinstance(line, dict):
                return line
            try:
                return line.dict() if hasattr(line, 'dict') else vars(line)
            except Exception:
                return {}
        
        # Helper function to check if value is valid (0 is considered valid)
        def is_valid_value(value):
            """Check if value is valid - None, empty string, and -999999 are invalid, but 0 is valid"""
            if value is None or value == "" or value == -999999:
                return False
            return True
        
        # Helper function to format value (similar to frontend checks)
        def format_field_value(value):
            """Format field value with frontend-style checks - treats 0 as valid"""
            if not is_valid_value(value):
                return "-"
            
            # Try to format as number if it's numeric
            try:
                num_value = float(value)
                # 0 is valid, only exclude -999999
                if num_value == -999999:
                    return "-"
                # Format with 2 decimals like frontend
                return f"{num_value:,.2f}"
            except (ValueError, TypeError):
                # Not a number, return as string
                return str(value) if value is not None else "-"
        
        # Distribution Lines Summary - extract voltage from actual data fields
        valid_voltages = []
        for l in dist_lines:
            line_dict = line_to_dict(l)
            # Check all fields for voltage values
            for key, value in line_dict.items():
                if is_valid_value(value):
                    try:
                        voltage_float = float(value)
                        # For voltage range, only include positive values (0kV doesn't make sense)
                        if voltage_float > 0 and ('voltage' in str(key).lower() or 'volt' in str(key).lower()):
                            valid_voltages.append(voltage_float)
                            break  # Found voltage, move to next line
                    except (ValueError, TypeError):
                        continue
        
        if valid_voltages:
            voltage_range = f"with voltage levels ranging from {min(valid_voltages):.0f}kV to {max(valid_voltages):.0f}kV"
        else:
            voltage_range = ""
        if dist_lines:
            identified = (
                f"Analysis identified <b>{len(dist_lines)}</b> distribution "
                f"line{'s' if len(dist_lines) != 1 else ''} {voltage_range}.".strip()
            )
        else:
            identified = "Analysis identified <b>no</b> distribution lines within 1 mile of the project site."
        dist_summary = ("Distribution lines carry electricity from substations to end customers at medium voltage levels. "
                       "These lines form the backbone of local electricity distribution networks and include important "
                       "characteristics such as hosting capacity for distributed generation. Understanding distribution "
                       f"infrastructure is crucial for project interconnection planning. {identified}")
        dist_content.append(Paragraph(dist_summary, self.styles['DefinitionParagraph']))
        dist_content.append(Spacer(1, 0.15*inch))
        
        # Distribution Screenshot (EXACT from reports.py)
        if section.distributionLinesScreenshot:
            img_stream = self.decode_and_save_image(section.distributionLinesScreenshot)
            page_width = letter[0] - 1.5*inch
            scale_factor = page_width / TARGET_WIDTH
            scaled_height = TARGET_HEIGHT * scale_factor
            
            img = Image(img_stream, width=page_width, height=scaled_height)
            dist_content.append(img)
            
            # Add figure caption and register in LOF
            figure_number = self.state_manager.add_figure("distribution_lines_map", "Distribution Lines Map", self.get_section_name())
            caption = f"{figure_number}: Distribution Lines Map"
            figure_caption = Paragraph(caption, self.styles['FigureCaption'])
            figure_caption._bookmark_key = "figure_distribution_lines_map"
            figure_caption._bookmark_type = "figure"
            dist_content.append(figure_caption)
            dist_content.append(Spacer(1, 0.15*inch))
        
        # Collect field names that have at least one valid value across all rows
        # Only include fields where at least one row has a valid value (0 is considered valid)
        field_validity = {}  # Track if each field has at least one valid value
        excluded_fields = {'distance_from_edge', 'geom_type', 'has_geojson'}
        
        for line in dist_lines:
            line_dict = line_to_dict(line)
            for key, value in line_dict.items():
                if key not in excluded_fields:
                    # Check if this field has a valid value in this row
                    if is_valid_value(value):
                        field_validity[key] = True
        
        # Only include fields that have at least one valid value
        all_field_names = {key for key, has_valid in field_validity.items() if has_valid}
        
        # Sort field names for consistent display
        sorted_field_names = sorted(all_field_names)
        
        lines_to_display, total_in_buffer = self._table_display_lines(dist_lines, line_to_dict)
        note = self._truncation_note_paragraph(total_in_buffer)
        if note:
            dist_content.append(note)
            dist_content.append(Spacer(1, 0.08 * inch))
        self._append_distribution_feature_table(
            dist_content,
            lines_to_display,
            sorted_field_names,
            line_to_dict,
            is_valid_value,
            format_field_value,
            "distribution_lines",
            "Distribution Lines within 1 Mile",
        )
        return dist_content

    def _process_bess_distribution_lines(self, section: Section, electrical_data) -> List[Flowable]:
        """BESS distribution: one subsection for all segments within 1 mile (Option B)."""
        all_lines = getattr(electrical_data, "bess_distribution_lines", None) or []
        return self._process_bess_distribution_lines_unified(section, all_lines)

    def _process_bess_distribution_lines_unified(
        self,
        section: Section,
        all_lines: List[Any],
    ) -> List[Flowable]:
        """Single BESS distribution subsection — all categories / uncategorized."""
        dist_content: List[Flowable] = []
        subsection_title = "BESS Distribution Lines within 1 Mile"
        summary_intro = (
            "BESS distribution lines show utility-published hosting segments and network areas "
            "for battery energy storage within the local distribution network. "
            "Segments may be charging, discharging, or uncategorized. "
        )
        figure_key = "bess_distribution_lines_map"
        figure_title = "BESS Distribution Lines Map"
        table_key = "bess_distribution_lines"
        table_title = "BESS Distribution Lines within 1 Mile"

        def line_to_dict(line):
            if isinstance(line, dict):
                return line
            try:
                return line.dict() if hasattr(line, "dict") else vars(line)
            except Exception:
                return {}

        def is_valid_value(value):
            if value is None or value == "" or value == -999999:
                return False
            return True

        def format_field_value(value):
            if not is_valid_value(value):
                return "-"
            try:
                num_value = float(value)
                if num_value == -999999:
                    return "-"
                # Whole numbers (IDs like feeder_circuit_designation_file / transmission_node):
                # plain digits — no thousands commas and no trailing .00.
                # True decimals (e.g. 13.20 MW/kV) keep ,,.2f formatting.
                if num_value.is_integer() and abs(num_value) < 1e15:
                    return str(int(num_value))
                return f"{num_value:,.2f}"
            except (ValueError, TypeError):
                return str(value) if value is not None else "-"

        dist_lines = list(all_lines)

        title = self.add_numbered_subsection(subsection_title)
        subsection_idx = self.subsection_counter
        subsection_paragraph = Paragraph(title, self.subsection_style)
        subsection_paragraph._bookmark_key = f"subsection_{self.get_section_name()}_{subsection_idx}"
        subsection_paragraph._bookmark_type = "subsection"
        dist_content.append(subsection_paragraph)

        if dist_lines:
            identified = (
                f"Analysis identified <b>{len(dist_lines)}</b> BESS distribution "
                f"segment{'s' if len(dist_lines) != 1 else ''} within 1 mile of the project site."
            )
        else:
            identified = (
                "Analysis identified <b>no</b> BESS distribution segments within 1 mile "
                "of the project site."
            )
        dist_content.append(Paragraph(f"{summary_intro}{identified}", self.styles['DefinitionParagraph']))
        dist_content.append(Spacer(1, 0.15 * inch))

        screenshot = (
            getattr(section, "bessDistributionLinesScreenshot", None)
            or getattr(section, "bessDistributionChargingScreenshot", None)
            or getattr(section, "bessDistributionDischargingScreenshot", None)
        )
        if screenshot:
            img_stream = self.decode_and_save_image(screenshot)
            page_width = letter[0] - 1.5 * inch
            scale_factor = page_width / TARGET_WIDTH
            scaled_height = TARGET_HEIGHT * scale_factor
            img = Image(img_stream, width=page_width, height=scaled_height)
            dist_content.append(img)
            figure_number = self.state_manager.add_figure(figure_key, figure_title, self.get_section_name())
            figure_caption = Paragraph(f"{figure_number}: {figure_title}", self.styles['FigureCaption'])
            figure_caption._bookmark_key = f"figure_{figure_key}"
            figure_caption._bookmark_type = "figure"
            dist_content.append(figure_caption)
            dist_content.append(Spacer(1, 0.15 * inch))

        excluded_fields = {
            'geom_type',
            'has_geojson',
            'raw',
            'feeder_id',
            'feeder_name',
        }
        lines_to_display, total_in_buffer = self._table_display_lines(dist_lines, line_to_dict)
        note = self._truncation_note_paragraph(total_in_buffer)
        if note:
            dist_content.append(note)
            dist_content.append(Spacer(1, 0.08 * inch))

        # Candidate columns: sticky identity first, then curated whitelist with any valid value
        # on the displayed nearest-N rows (same policy as the web BESS panel).
        field_validity: Dict[str, bool] = {}
        for line in lines_to_display:
            line_dict = line_to_dict(line)
            for key, value in line_dict.items():
                if key in excluded_fields:
                    continue
                if key in BESS_DISTRIBUTION_STICKY_FIELDS or key in BESS_DISTRIBUTION_REPORT_FIELD_SET:
                    if is_valid_value(value):
                        field_validity[key] = True

        candidate_keys: List[str] = []
        seen_candidates: set = set()
        for key in BESS_DISTRIBUTION_STICKY_FIELDS:
            if field_validity.get(key) and key not in seen_candidates:
                candidate_keys.append(key)
                seen_candidates.add(key)
        for key in BESS_DISTRIBUTION_REPORT_FIELDS:
            if field_validity.get(key) and key not in seen_candidates:
                candidate_keys.append(key)
                seen_candidates.add(key)

        constant_fields, varying_keys = self._partition_constant_vs_varying_fields(
            lines_to_display,
            line_to_dict,
            candidate_keys,
        )
        self._append_bess_common_attributes_table(
            dist_content,
            constant_fields,
            format_field_value,
            self._format_bess_attribute_label,
        )

        if varying_keys:
            unique_rows = self._dedupe_unique_segment_attribute_rows(
                lines_to_display,
                line_to_dict,
                varying_keys,
            )
            unique_field_names = [*varying_keys, "segment_count"]

            def unique_line_to_dict(line):
                return line if isinstance(line, dict) else line_to_dict(line)

            def format_unique_header(name: str) -> str:
                if name == "segment_count":
                    return "Segment Count"
                return self._format_bess_attribute_label(name)

            def format_unique_value(value):
                if isinstance(value, bool):
                    return format_field_value(value)
                if isinstance(value, int):
                    return str(value)
                if isinstance(value, float) and value == int(value) and abs(value) < 1e12:
                    return str(int(value))
                return format_field_value(value)

            subtitle = "<b>Segment attributes (vary across rows)</b>"
            if len(unique_rows) < len(lines_to_display):
                subtitle = (
                    f"<b>Segment attributes (vary across rows)</b> — "
                    f"{len(unique_rows)} unique row{'s' if len(unique_rows) != 1 else ''} "
                    f"from {len(lines_to_display)} segments"
                )
            dist_content.append(
                Paragraph(subtitle, ParagraphStyle(name="BessVaryingAttrsHead", fontSize=10))
            )
            dist_content.append(Spacer(1, 0.06 * inch))
            self._append_distribution_feature_table(
                dist_content,
                unique_rows,
                unique_field_names,
                unique_line_to_dict,
                is_valid_value,
                format_unique_value,
                table_key,
                table_title,
                sticky_fields=(),
                preferred_field_order=tuple(unique_field_names),
                format_header_name=format_unique_header,
            )
        elif constant_fields and lines_to_display:
            dist_content.append(
                Paragraph(
                    f"<i>All displayed attributes are the same across the "
                    f"{len(lines_to_display)} segment"
                    f"{'s' if len(lines_to_display) != 1 else ''} shown above.</i>",
                    ParagraphStyle(name="BessAllConstantNote", fontSize=9, alignment=TA_LEFT),
                )
            )
        return dist_content

    def _process_interconnection_queue(self, section: Section, electrical_data) -> List[Flowable]:
        """Process Interconnection Queue subsection."""
        content: List[Flowable] = []

        # Interconnection Queue (numbered)
        title = self.add_numbered_subsection("Interconnection Queue")
        subsection_idx = self.subsection_counter
        p = Paragraph(title, self.subsection_style)
        p._bookmark_key = f"subsection_{self.get_section_name()}_{subsection_idx}"
        p._bookmark_type = "subsection"
        content.append(p)
        content.append(Spacer(1, 0.15*inch))

        queue = electrical_data.interconnection_queue or []
        count = len(queue)
        total_capacity = sum(_interconnection_capacity_mw(item) for item in queue if isinstance(item, dict))
        if count > 0:
            inter_summary = (
                f"In the service territory, there {'is' if count == 1 else 'are'} "
                f"<b>{count}</b> interconnection request{'s' if count != 1 else ''} "
                f"totaling <b>{total_capacity:.2f}</b> MW. The interconnection queue is the "
                "ordered registry of projects awaiting approval to connect to the "
                "transmission network."
            )
        else:
            inter_summary = (
                "<b>No</b> interconnection requests were found in the service territory. "
                "The interconnection queue is the ordered registry of projects awaiting "
                "approval to connect to the transmission network."
            )
        content.append(Paragraph(inter_summary, self.styles["DefinitionParagraph"]))
        content.append(Spacer(1, 0.15 * inch))

        headers = [
            "Application ID",
            "POI Name",
            "Status",
            "Transmission Owner",
            "Fuel",
            "Capacity (MW)",
            "ISO Type",
            "Service Type",
        ]

        # Prepare header and data rows with truncation to prevent oversized rows
        header_row = [Paragraph(h, self.header_style) for h in headers]

        def _truncate(text, max_len: int) -> str:
            if text is None or text == "-":
                return "-"
            s = str(text)
            return s if len(s) <= max_len else s[: max_len - 1] + "…"

        trunc_limits = {
            0: 32,  # Application ID
            1: 40,  # POI Name
            2: 24,  # Status
            3: 40,  # Transmission Owner
            4: 14,  # Fuel
            5: 16,  # Capacity (MW)
            6: 16,  # ISO Type
            7: 22,  # Service Type
        }

        data_rows = []
        for iq in queue:
            c0 = _truncate(iq.get('application_id', '-') or "-", trunc_limits[0])
            c1 = _truncate(iq.get('poi_name', '-') or "-", trunc_limits[1])
            c2 = _truncate(iq.get('status', '-') or "-", trunc_limits[2])
            c3 = _truncate(escape(iq.get('transmission_owner', '-') or "-"), trunc_limits[3])
            c4 = _truncate(iq.get('fuel', '-') or "-", trunc_limits[4])
            c5 = format_value(_interconnection_capacity_mw(iq) if isinstance(iq, dict) else 0)
            c6 = _truncate(iq.get('iso_type', '-') or "-", trunc_limits[6])
            c7 = _truncate(
                _interconnection_service_type(iq) if isinstance(iq, dict) else "-",
                trunc_limits[7],
            )

            data_rows.append([
                Paragraph(c0, self.data_style),
                Paragraph(c1, self.data_style),
                Paragraph(c2, self.data_style),
                Paragraph(c3, self.data_style),
                Paragraph(c4, self.data_style),
                Paragraph(c5, self.value_style),
                Paragraph(c6, self.data_style),
                Paragraph(c7, self.data_style),
            ])

        # Calculate available width conservatively to fit within the document frame
        # SimpleDocTemplate defaults to 1" left/right margins; some frames are slightly narrower
        available_width = letter[0] - 2.25 * inch
        col_widths = [
            available_width * 0.144,  # Application ID
            available_width * 0.156,  # POI Name
            available_width * 0.100,  # Status
            available_width * 0.150,  # Transmission Owner
            available_width * 0.089,  # Fuel
            available_width * 0.109,  # Capacity (MW)
            available_width * 0.089,  # ISO Type
            available_width * 0.177,  # Service Type
    ]

        # Base table style applied to each chunk
        base_style = TableStyle([
            ("BACKGROUND",  (0, 0), (-1, 0),       HexColor("#0F9ED5")),
            ("TEXTCOLOR",   (0, 0), (-1, 0),       colors.white),
            ("FONTNAME",    (0, 0), (-1, 0),       "AvenirNext-Bold"),
            ("ALIGN",       (0, 0), (-1, 0),       "CENTER"),
            ("VALIGN",      (0, 0), (-1, -1),      "MIDDLE"),
            ("TOPPADDING",  (0, 0), (-1, -1),      3),
            ("BOTTOMPADDING",(0, 0), (-1, -1),     3),
            ("GRID",        (0, 0), (-1, -1),      0.5, HexColor("#BFBFBF")),
            ("LINEBELOW",   (0, 0), (-1, 0),       1,   HexColor("#BFBFBF")),
            ("WORDWRAP",    (0, 0), (-1, -1),      "CJK"),
        ])

        # Append chunked tables with repeated header (skip if no data rows)
        if data_rows:
            table_num = self.state_manager.add_table(
                "interconnection_queue", "Interconnection Queue", self.get_section_name()
            )
            caption = f"{table_num}: Interconnection Queue"
            caption_para = Paragraph(caption, self.styles["TableCaption"])
            caption_para._bookmark_key = "table_interconnection_queue"
            caption_para._bookmark_type = "table"
            content.append(caption_para)
            content.append(Spacer(1, 0.1 * inch))

            max_rows_per_table = 25
            for start in range(0, len(data_rows), max_rows_per_table):
                chunk = data_rows[start:start + max_rows_per_table]
                table_data_chunk = [header_row] + chunk
                chunk_table = Table(table_data_chunk, colWidths=col_widths, repeatRows=1)
                chunk_table.setStyle(base_style)
                chunk_table.splitByRow = 1
                content.append(chunk_table)
                content.append(Spacer(1, 0.15 * inch))

        return content

    def _process_electricity_price(self, section: Section, electrical_data) -> List[Flowable]:
        """Process Electricity Price subsection (state vs US averages)."""
        content: List[Flowable] = []

        # No data → skip this subsection entirely (no heading, no filler text)
        price = getattr(electrical_data, "electricity_price_data", None)
        if not isinstance(price, dict):
            return content

        title = self.add_numbered_subsection("Average Electricity Price")
        subsection_idx = self.subsection_counter
        p = Paragraph(title, self.subsection_style)
        p._bookmark_key = f"subsection_{self.get_section_name()}_{subsection_idx}"
        p._bookmark_type = "subsection"
        content.append(p)
        content.append(Spacer(1, 0.15 * inch))

        state_label = (price.get("state_description") or price.get("state_code") or "-")
        period = price.get("period") or "-"

        summary = (
            f"This subsection summarizes the latest available average electricity prices for {state_label} "
            f"and the United States (period: {period}). Values are reported by sector."
        )
        content.append(Paragraph(summary, self.styles["DefinitionParagraph"]))
        content.append(Spacer(1, 0.15 * inch))

        def _index_rows(rows: Any) -> Dict[str, Any]:
            if not isinstance(rows, list):
                return {}
            out: Dict[str, Any] = {}
            for r in rows:
                if not isinstance(r, dict):
                    continue
                name = (r.get("sector_name") or "").strip().lower()
                if name:
                    out[name] = r
            return out

        state_map = _index_rows(price.get("state_data"))
        usa_map = _index_rows(price.get("usa_data"))

        def _fmt(v: Any) -> str:
            try:
                if v is None or v == "":
                    return "-"
                return f"{float(v):.2f}"
            except (TypeError, ValueError):
                return "-"

        sectors = ["residential", "commercial", "industrial"]
        headers = [Paragraph(h, self.header_style) for h in ["Sector", f"{state_label}", "United States"]]
        table_data: List[List[Any]] = [headers]
        for sec in sectors:
            table_data.append(
                [
                    Paragraph(sec.capitalize(), self.data_style),
                    Paragraph(_fmt((state_map.get(sec) or {}).get("price")), self.value_style),
                    Paragraph(_fmt((usa_map.get(sec) or {}).get("price")), self.value_style),
                ]
            )

        # Add table caption and register in LOT (ABOVE table)
        table_number = self.state_manager.add_table(
            "electricity_price", "Average Electricity Price", self.get_section_name()
        )
        caption = f"{table_number}: Average Electricity Price"
        caption_para = Paragraph(caption, self.styles["TableCaption"])
        caption_para._bookmark_key = "table_electricity_price"
        caption_para._bookmark_type = "table"
        content.append(caption_para)
        content.append(Spacer(1, 0.1 * inch))

        tbl = Table(table_data, colWidths=[1.6 * inch, 2.0 * inch, 2.0 * inch], repeatRows=1)
        tbl.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), HexColor("#0F9ED5")),
                    ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                    ("FONTNAME", (0, 0), (-1, 0), "AvenirNext-Bold"),
                    ("ALIGN", (0, 0), (-1, 0), "CENTER"),
                    ("ALIGN", (1, 1), (-1, -1), "RIGHT"),
                    ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                    ("TOPPADDING", (0, 0), (-1, -1), 4),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                    ("GRID", (0, 0), (-1, -1), 0.5, HexColor("#BFBFBF")),
                    ("LINEBELOW", (0, 0), (-1, 0), 1, HexColor("#BFBFBF")),
                ]
            )
        )
        content.append(tbl)
        return content

    def _process_transmission_lines(self, section: Section, electrical_data) -> List[Flowable]:
        """Process Transmission Lines subsection with EXACT reports.py logic"""
        trans_content = []
        trans_lines = getattr(electrical_data, "transmission_lines", None) or []
        # New subsection after Distribution (or previous blocks): first flowable on a fresh page
        # is PageBegin + PageBreakIfNotEmpty, which is skipped—no blank page. A Spacer must
        # not appear before this or the break is not skipped.
        trans_content.append(PageBreakIfNotEmpty())
        
        # 10.3 Transmission Lines (numbered subsection)
        subsection_title = self.add_numbered_subsection("Transmission Lines")
        subsection_idx = self.subsection_counter
        subsection_paragraph = Paragraph(subsection_title, self.subsection_style)
        subsection_paragraph._bookmark_key = f"subsection_{self.get_section_name()}_{subsection_idx}"
        subsection_paragraph._bookmark_type = "subsection"
        trans_content.append(subsection_paragraph)
        
        # Transmission Lines Summary (EXACT from reports.py)
        valid_voltages = [l.voltage_kv for l in trans_lines if l.voltage_kv and l.voltage_kv > 0 and l.voltage_kv != -999999]
        if valid_voltages:
            voltage_range = f"{min(valid_voltages):.0f}kV to {max(valid_voltages):.0f}kV"
        else:
            voltage_range = "N/A"
        if trans_lines:
            identified = (
                f"Analysis identified <b>{len(trans_lines)}</b> transmission "
                f"line{'s' if len(trans_lines) != 1 else ''} with voltage levels ranging from {voltage_range}."
            )
        else:
            identified = "Analysis identified <b>no</b> transmission lines within 5 miles of the project site."
        trans_summary = ("Transmission lines transport electricity at high voltages over long distances from power plants "
                        "to distribution substations. These critical infrastructure components operate at voltage levels "
                        "typically above 69kV and form the high-voltage backbone of the electrical grid. Proximity to "
                        f"transmission infrastructure can impact interconnection options and costs. {identified}")
        trans_content.append(Paragraph(trans_summary, self.styles['DefinitionParagraph']))

        has_lines = bool(trans_lines)
        has_map = bool(section.transmissionLinesScreenshot)
        # Space only when a map or table follows. A trailing spacer with nothing
        # after it is the first mark on the next sheet, so the Substations
        # PageBreakIfNotEmpty does not collapse and a blank page is left behind.
        if has_lines or has_map:
            trans_content.append(Spacer(1, 0.15*inch))
        
        # Transmission Screenshot (EXACT from reports.py)
        if has_map:
            img_stream = self.decode_and_save_image(section.transmissionLinesScreenshot)
            page_width = letter[0] - 1.5*inch
            scale_factor = page_width / TARGET_WIDTH
            scaled_height = TARGET_HEIGHT * scale_factor
            
            img = Image(img_stream, width=page_width, height=scaled_height)
            trans_content.append(img)
            
            # Add figure caption and register in LOF
            figure_number = self.state_manager.add_figure("transmission_lines_map", "Transmission Lines Map", self.get_section_name())
            caption = f"{figure_number}: Transmission Lines Map"
            figure_caption = Paragraph(caption, self.styles['FigureCaption'])
            figure_caption._bookmark_key = "figure_transmission_lines_map"
            figure_caption._bookmark_type = "figure"
            trans_content.append(figure_caption)
            # Break before the table only. With no lines there is no table, and a
            # break here would open a page that contains only the spacer below.
            if has_lines:
                trans_content.append(PageBreakIfNotEmpty())

        if not has_lines:
            return trans_content
        
        # Transmission Lines Table - Optimized columns (removed ID, added kV to voltage class)
        trans_headers = [Paragraph(h, self.header_style) for h in 
                        ["Type", "Voltage", "Voltage Class (kV)", "Status", "Owner", "Substation 1", "Substation 2"]]
        trans_data = [trans_headers]
        
        # Sort by voltage (handle -999999 as 0) (EXACT from reports.py)
        sorted_trans_lines = sorted(trans_lines, key=lambda x: x.voltage_kv if x.voltage_kv and x.voltage_kv != -999999 else 0, reverse=True)
        
        for line in sorted_trans_lines[:10]:  # Show top 10 by voltage (EXACT from reports.py)
            trans_data.append([
                Paragraph(line.line_type or "-", self.data_style),
                Paragraph(format_value(line.voltage_kv) if line.voltage_kv != -999999 else "-", self.value_style),
                Paragraph(line.voltage_class or "-", self.data_style),
                Paragraph(line.status or "-", self.data_style),
                Paragraph(line.owner or "-", self.data_style),
                Paragraph(line.sub_1 or "-", self.data_style),
                Paragraph(line.sub_2 or "-", self.data_style)
            ])
        
        trans_table = Table(trans_data, colWidths=[1.0*inch, 0.8*inch, 1.2*inch, 1.0*inch, 1.5*inch, 1.3*inch, 1.3*inch], repeatRows=1)
        trans_table.setStyle(TableStyle([
            ('BACKGROUND', (0, 0), (-1, 0), HexColor('#0F9ED5')),
            ('TEXTCOLOR', (0, 0), (-1, 0), colors.white),
            ('FONTNAME', (0, 0), (-1, 0), 'AvenirNext-Bold'),
            ('ALIGN', (0, 0), (-1, 0), 'CENTER'),
            ('ALIGN', (1, 1), (1, -1), 'RIGHT'),
            ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
            ('TOPPADDING', (0, 0), (-1, -1), 4),
            ('BOTTOMPADDING', (0, 0), (-1, -1), 4),
            ('GRID', (0, 0), (-1, -1), 0.5, HexColor('#BFBFBF')),
            ('LINEBELOW', (0, 0), (-1, 0), 1, HexColor('#BFBFBF')),
        ]))
        # Add table caption and register in LOT (ABOVE table)
        table_number = self.state_manager.add_table("transmission_lines", "Transmission Lines", self.get_section_name())
        caption = f"{table_number}: Transmission Lines"
        table_caption = Paragraph(caption, self.styles['TableCaption'])
        table_caption._bookmark_key = "table_transmission_lines"
        table_caption._bookmark_type = "table"
        trans_content.append(table_caption)
        trans_content.append(Spacer(1, 0.1*inch))
        trans_content.append(trans_table)
        
        return trans_content
    
    def _process_substations(self, section: Section, electrical_data) -> List[Flowable]:
        """Process Substations subsection with EXACT reports.py logic"""
        sub_content = []
        substations = getattr(electrical_data, "substations", None) or []
        sub_content.append(PageBreakIfNotEmpty())
        
        # 10.4 Substations (numbered subsection)
        subsection_title = self.add_numbered_subsection("Substations")
        subsection_idx = self.subsection_counter
        subsection_paragraph = Paragraph(subsection_title, self.subsection_style)
        subsection_paragraph._bookmark_key = f"subsection_{self.get_section_name()}_{subsection_idx}"
        subsection_paragraph._bookmark_type = "subsection"
        sub_content.append(subsection_paragraph)
        
        # Substations Summary - collect BOTH min_volt and max_volt for true range
        valid_voltages = []
        for s in substations:
            # Collect max_volt
            try:
                mv = getattr(s, 'max_volt', None)
                if mv is not None and mv != -999999 and float(mv) > 0:
                    valid_voltages.append(float(mv))
            except Exception:
                pass
            # Collect min_volt
            try:
                mnv = getattr(s, 'min_volt', None)
                if mnv is not None and mnv != -999999 and float(mnv) > 0:
                    valid_voltages.append(float(mnv))
            except Exception:
                pass
        if valid_voltages:
            min_v = min(valid_voltages)
            max_v = max(valid_voltages)
            if min_v == max_v:
                voltage_range = f"{min_v:.0f}kV"
            else:
                voltage_range = f"{min_v:.0f}kV to {max_v:.0f}kV"
        else:
            voltage_range = "N/A"
        if substations:
            identified = (
                f"Analysis identified <b>{len(substations)}</b> "
                f"substation{'s' if len(substations) != 1 else ''} with voltage levels ranging from {voltage_range}."
            )
        else:
            identified = "Analysis identified <b>no</b> substations within 5 miles of the project site."
        sub_summary = ("Substations are critical nodes in the electrical grid that transform voltage levels and provide "
                      "switching capabilities for power flow control. These facilities contain transformers, switches, "
                      "and protective equipment necessary for safe and reliable electricity transmission and distribution. "
                      f"Substation locations and capacities are key factors in interconnection feasibility studies. {identified}")
        sub_content.append(Paragraph(sub_summary, self.styles['DefinitionParagraph']))
        sub_content.append(Spacer(1, 0.15*inch))
        
        # Substations Screenshot (EXACT from reports.py)
        if section.substationsScreenshot:
            img_stream = self.decode_and_save_image(section.substationsScreenshot)
            page_width = letter[0] - 1.5*inch
            scale_factor = page_width / TARGET_WIDTH
            scaled_height = TARGET_HEIGHT * scale_factor
            
            img = Image(img_stream, width=page_width, height=scaled_height)
            sub_content.append(img)
            
            # Add figure caption and register in LOF
            figure_number = self.state_manager.add_figure("substations_map", "Substations Map", self.get_section_name())
            caption = f"{figure_number}: Substations Map"
            figure_caption = Paragraph(caption, self.styles['FigureCaption'])
            figure_caption._bookmark_key = "figure_substations_map"
            figure_caption._bookmark_type = "figure"
            sub_content.append(figure_caption)
            sub_content.append(Spacer(1, 0.15*inch))
        
        # Substations Table - Updated columns to match new schema
        sub_headers = [Paragraph(h, self.header_style) for h in 
                      ["Name", "Substation Type", "Operator", "Frequency (Hz)", "Max Voltage (kV)", "Min Voltage (kV)"]]
        sub_data = [sub_headers]
        
        # Sort by max_volt (handle -999999/None as 0)
        sorted_substations = sorted(
            substations,
            key=lambda x: (getattr(x, 'max_volt', 0) or 0) if getattr(x, 'max_volt', None) not in (None, -999999) else 0,
            reverse=True
        )
        
        for substation in sorted_substations[:10]:  # Show top 10 by voltage
            # Use actual DB column names only
            name = getattr(substation, 'name', None) or "-"
            sub_type = getattr(substation, 'substation', None) or "-"
            operator_display = getattr(substation, 'operator', None) or "-"
            freq_display = getattr(substation, 'frequency', None) or "-"
            
            # Handle max voltage display - use "-" instead of "0" which is misleading
            max_voltage_display = "-"
            if substation.max_volt and substation.max_volt != -999999 and substation.max_volt > 0:
                max_voltage_display = format_value(substation.max_volt)
            
            # Handle min voltage display - use "-" instead of "0" which is misleading
            min_voltage_display = "-"
            if substation.min_volt and substation.min_volt != -999999 and substation.min_volt > 0:
                min_voltage_display = format_value(substation.min_volt)
            
            sub_data.append([
                Paragraph(name, self.data_style),
                Paragraph(sub_type, self.data_style),
                Paragraph(operator_display, self.data_style),
                Paragraph(str(freq_display), self.data_style),
                Paragraph(max_voltage_display, self.value_style),
                Paragraph(min_voltage_display, self.value_style)
            ])
        
        if len(sub_data) <= 1:
            return sub_content

        sub_table = Table(sub_data, colWidths=[1.6*inch, 1.2*inch, 1.2*inch, 1.1*inch, 0.9*inch, 0.9*inch], repeatRows=1)
        sub_table.setStyle(TableStyle([
            ('BACKGROUND', (0, 0), (-1, 0), HexColor('#0F9ED5')),
            ('TEXTCOLOR', (0, 0), (-1, 0), colors.white),
            ('FONTNAME', (0, 0), (-1, 0), 'AvenirNext-Bold'),
            ('ALIGN', (0, 0), (-1, 0), 'CENTER'),
            ('ALIGN', (4, 1), (5, -1), 'RIGHT'),
            ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
            ('TOPPADDING', (0, 0), (-1, -1), 4),
            ('BOTTOMPADDING', (0, 0), (-1, -1), 4),
            ('GRID', (0, 0), (-1, -1), 0.5, HexColor('#BFBFBF')),
            ('LINEBELOW', (0, 0), (-1, 0), 1, HexColor('#BFBFBF')),
        ]))
        # Add table caption and register in LOT (ABOVE table)
        table_number = self.state_manager.add_table("substations", "Substations", self.get_section_name())
        caption = f"{table_number}: Substations"
        table_caption = Paragraph(caption, self.styles['TableCaption'])
        table_caption._bookmark_key = "table_substations"
        table_caption._bookmark_type = "table"
        sub_content.append(table_caption)
        sub_content.append(Spacer(1, 0.1*inch))
        sub_content.append(sub_table)
        
        return sub_content 