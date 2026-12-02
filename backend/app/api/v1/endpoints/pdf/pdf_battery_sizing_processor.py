"""
Battery Sizing PDF Processor

Processes the Battery Sizing section with a screenshot and a simple key-value table
of the sizing inputs/results, mirroring the styling from other processors.
"""

import json
import logging
from typing import List, Any, Dict
from reportlab.platypus import Flowable, Paragraph, Spacer, Image, Table, TableStyle, KeepTogether
from reportlab.lib.units import inch
from reportlab.lib.enums import TA_CENTER, TA_LEFT
from reportlab.lib import colors
from reportlab.lib.colors import HexColor
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.pagesizes import letter
import re

# Handle both relative and absolute imports
try:
    from .pdf_base_processor import BasePDFProcessor
    from .pdf_numbering_manager import DocumentStateManager
    from .pdf_models import Section
    from .pdf_utils import decode_and_save_image
    from .pdf_constants import TARGET_WIDTH, TARGET_HEIGHT
except ImportError:
    from pdf_base_processor import BasePDFProcessor
    from pdf_numbering_manager import DocumentStateManager
    from pdf_models import Section
    from pdf_utils import decode_and_save_image
    from pdf_constants import TARGET_WIDTH, TARGET_HEIGHT

logger = logging.getLogger(__name__)

class BatterySizingProcessor(BasePDFProcessor):
    """Processor for Battery Sizing section."""

    def get_section_name(self) -> str:
        return "battery-sizing"

    def get_section_title(self) -> str:
        return "Battery Sizing"

    def _format_value(self, value: Any) -> str:
        """Format values into concise strings for the PDF table."""
        try:
            if value is None:
                return "-"
            if isinstance(value, (int, float)):
                return f"{value:.2f}".rstrip('0').rstrip('.')
            if isinstance(value, (list, dict)):
                text = json.dumps(value, separators=(',', ':'), ensure_ascii=False)
                # Truncate long JSON to keep table readable
                return text if len(text) <= 200 else text[:200] + "…"
            return str(value)
        except Exception:
            return str(value)

    def process_section(self, section: Section) -> List[Flowable]:
        """Render Battery Sizing with screenshot and details table if data exists."""
        logger.info("=== BATTERY SIZING PROCESSOR ===")

        content: List[Flowable] = []

        # Add numbered section title with bookmark attachment
        section_number = self.start_section()
        section_title = Paragraph(f"{section_number}. {self.get_section_title()}", self.styles['SectionTitle'])
        section_title._bookmark_key = "section_battery_sizing"
        section_title._bookmark_type = "section"
        content.append(section_title)

        # Extract normalized battery sizing data (as provided by API/cache)
        sizing: Dict[str, Any] = section.batterySizingData or {}
        no_data = (
            not sizing
            or sizing.get("available") is False
            or sizing.get("skipped") is True
        )

        # If no data (skipped/empty), render a concise note and exit without screenshot/table
        if no_data:
            note = Paragraph("No BESS layout has been generated for this project.", self.styles['BodyText'])
            content.append(Spacer(1, 0.15*inch))
            content.append(note)
            logger.info("Battery Sizing: no data/skipped - rendering note only")
            return [KeepTogether(content)]

        # Sizing write-up (older reports did not store one; build it from the same data).
        summary = sizing.get("analysis_summary")
        if not summary:
            from app.services.bess_sizing_summary import build_battery_sizing_summary

            summary = build_battery_sizing_summary(sizing)
        if summary:
            content.append(Paragraph(summary, self.styles['DefinitionParagraph']))
            content.append(Spacer(1, 0.1*inch))

        # Add screenshot if present
        if section.screenshot:
            img_stream = decode_and_save_image(section.screenshot)
            page_width = letter[0] - 1.5*inch  # Account for margins
            scale_factor = page_width / TARGET_WIDTH
            scaled_height = TARGET_HEIGHT * scale_factor

            img = Image(img_stream, width=page_width, height=scaled_height)
            content.append(img)

            # Add figure caption and register in LOF
            figure_number = self.state_manager.add_figure("battery_sizing_fig", "Battery Sizing Visualization", self.get_section_name())
            caption = f"{figure_number}: Battery Sizing Visualization"
            figure_caption = Paragraph(caption, self.styles['FigureCaption'])
            figure_caption._bookmark_key = "figure_battery_sizing"
            figure_caption._bookmark_type = "figure"
            content.append(figure_caption)
            content.append(Spacer(1, 0.2*inch))

        # Render a simple details table from batterySizingData if available
        if sizing:
            def format_label(key: str) -> str:
                if not isinstance(key, str):
                    return str(key)
                # Replace underscores with spaces and split camelCase
                label = key.replace('_', ' ')
                label = re.sub(r'(?<!^)(?=[A-Z])', ' ', label)
                label = re.sub(r'\s+', ' ', label).strip()
                # Title-case the label
                return label[:1].upper() + label[1:] if label else key

            # Styles
            header_style = ParagraphStyle(
                'HeaderStyle',
                parent=self.styles['Normal'],
                fontSize=10.5,
                leading=12,
                fontName='AvenirNext-Bold',
                alignment=TA_CENTER,
                textColor=colors.white
            )
            left_style = ParagraphStyle(
                'LeftStyle',
                parent=self.styles['Normal'],
                fontName='AvenirNext-Roman',
                fontSize=9,
                leading=11,
                alignment=TA_LEFT
            )

            headers = [Paragraph(h, header_style) for h in ["Parameter", "Value"]]
            table_data = [headers]

            # Build rows with custom rules
            rows: List[List[Paragraph]] = []

            # Build rows in the exact order requested
            def add_row(label: str, value: Any):
                rows.append([Paragraph(label, left_style), Paragraph(self._format_value(value), left_style)])

            layout = sizing.get("layout") if isinstance(sizing.get("layout"), dict) else {}
            params = sizing.get("params") if isinstance(sizing.get("params"), dict) else {}

            # Helpers
            def get_container_count() -> Any:
                cnt = sizing.get("num_containers", sizing.get("unit_count"))
                if cnt is None and isinstance(layout, dict):
                    r = layout.get("rows")
                    c = layout.get("cols", layout.get("columns"))
                    try:
                        if isinstance(r, (int, float)) and isinstance(c, (int, float)):
                            return int(r) * int(c)
                    except Exception:
                        return None
                return cnt

            def layout_rows_cols_str() -> str:
                r = layout.get("rows")
                c = layout.get("cols", layout.get("columns"))
                if r is None and c is None:
                    return "-"
                try:
                    r_str = str(int(r)) if r is not None else "—"
                    c_str = str(int(c)) if c is not None else "—"
                    return f"{r_str} × {c_str}"
                except Exception:
                    return "-"

            def dims_ft_str() -> str:
                dims = sizing.get("unit_dimensions_mm")
                if not isinstance(dims, dict):
                    return "-"
                def mm_to_ft(mm: Any) -> Any:
                    try:
                        return round(float(mm) / 304.8, 2)
                    except Exception:
                        return None
                w = mm_to_ft(dims.get("width_mm"))
                d = mm_to_ft(dims.get("depth_mm"))
                h = mm_to_ft(dims.get("height_mm"))
                parts = []
                for v in (w, d, h):
                    parts.append(self._format_value(v) if v is not None else "—")
                return " × ".join(parts)

            # 1) Energy Backup (MWh)
            add_row("Energy Backup (MWh)", sizing.get("energy_backup_mwh"))
            # 2) Manufacturer
            add_row("Manufacturer", sizing.get("manufacturer"))
            # 3) Model
            add_row("Model", sizing.get("model"))
            # 4) Configuration
            add_row("Configuration", sizing.get("configuration", sizing.get("smart_stack")))
            # 5) Energy Requirement (MW)
            add_row("Energy Requirement (MW)", sizing.get("energy_requirement_mw"))
            # 6) Energy Buffer (%)
            add_row("Energy Buffer (%)", sizing.get("energy_buffer_pct"))
            # 7) Round Trip Efficiency (%)
            add_row("Round Trip Efficiency (%)", sizing.get("round_trip_efficiency_pct"))
            # 8) Energy Per Container (MWh)
            add_row("Energy Per Container (MWh)", sizing.get("energy_per_container_mwh"))
            # 9) Container Count
            add_row("Container Count", get_container_count())
            # 10) Layout (Rows × Cols)
            add_row("Layout (Rows × Cols)", layout_rows_cols_str())
            # 11) Unit Dimensions (ft)
            add_row("Unit Dimensions (ft)", dims_ft_str())
            # 12) Road → Fence (ft)
            add_row("Road \u2192 Fence (ft)", params.get("roadToFenceFt"))
            # 13) Battery → Road (ft)
            add_row("Battery \u2192 Road (ft)", params.get("batteryToRoadEdgeFt"))
            # 14) Internal Road Width (ft)
            add_row("Internal Road Width (ft)", params.get("internalRoadWidthFt"))
            # 15) Main Access Road (ft)
            add_row("Main Access Road (ft)", params.get("mainAccessRoadWidthFt"))

            # Optionally include any other fields not already covered (skip verbose blobs)
            covered_keys = {
                "energy_backup_mwh", "manufacturer", "model", "configuration", "smart_stack",
                "energy_requirement_mw", "energy_buffer_pct", "round_trip_efficiency_pct",
                "energy_per_container_mwh", "num_containers", "unit_count",
                "layout", "unit_dimensions_mm", "params", "layout_geojson",
                # Metadata/status fields not intended for report display
                "available", "saved_at", "savedAt", "skipped", "analysis_summary",
            }
            for key in sorted(sizing.keys()):
                if key in covered_keys:
                    continue
                rows.append([Paragraph(format_label(key), left_style), Paragraph(self._format_value(sizing.get(key)), left_style)])

            # Append rows to table_data
            table_data.extend(rows)

            table = Table(table_data, colWidths=[3.0*inch, 4.0*inch], repeatRows=1)
            table.setStyle(TableStyle([
                ('BACKGROUND', (0, 0), (-1, 0), HexColor('#0F9ED5')),
                ('TEXTCOLOR', (0, 0), (-1, 0), colors.white),
                ('ALIGN', (0, 0), (-1, 0), 'CENTER'),
                ('ALIGN', (0, 1), (-1, -1), 'LEFT'),
                ('GRID', (0, 0), (-1, -1), 0.5, HexColor('#BFBFBF')),
                ('FONTNAME', (0, 0), (-1, 0), 'AvenirNext-Bold'),
                ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
                ('TOPPADDING', (0, 0), (-1, -1), 6),
                ('BOTTOMPADDING', (0, 0), (-1, -1), 6),
            ]))

            # Table caption
            table_number = self.state_manager.add_table("battery_sizing_details", "Battery Sizing Details", self.get_section_name())
            table_caption = Paragraph(f"{table_number}: Battery Sizing Details", self.styles['TableCaption'])
            table_caption._bookmark_key = "table_battery_sizing"
            table_caption._bookmark_type = "table"
            content.append(table_caption)
            content.append(Spacer(1, 0.1*inch))
            content.append(table)

        logger.info(f"=== BATTERY SIZING COMPLETED - {len(content)} content items ===")
        return [KeepTogether(content)]

