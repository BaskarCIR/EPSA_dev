"""
Fiber Optics PDF processor

Renders the Fiber Optics section with a summary, map screenshot, and data table.
Based on FCC National Broadband Map data. Integrated with TOC/LOF via the numbering manager.
"""

import json
from typing import List
from reportlab.lib.pagesizes import letter
from reportlab.lib.units import inch
from reportlab.platypus import Flowable, Paragraph, Spacer, Image, Table, TableStyle
from reportlab.lib import colors
from reportlab.lib.colors import HexColor

try:
    from .pdf_base_processor import BasePDFProcessor
    from .pdf_models import Section
    from .pdf_numbering_manager import DocumentStateManager
    from .pdf_constants import TARGET_WIDTH, TARGET_HEIGHT, COLORS
except ImportError:
    from pdf_base_processor import BasePDFProcessor
    from pdf_models import Section
    from pdf_numbering_manager import DocumentStateManager
    from pdf_constants import TARGET_WIDTH, TARGET_HEIGHT, COLORS


_TECHNOLOGY_NAMES = {'50': 'Fiber to the Premises', '40': 'Cable Modem', '30': 'DSL', '20': 'Fixed Wireless',
                     '10': 'Satellite', '60': 'Other'}


def _join(items):
    items = list(items)
    return items[0] if len(items) == 1 else ", ".join(items[:-1]) + " and " + items[-1]


class FiberOpticsProcessor(BasePDFProcessor):
    def __init__(self, state_manager: DocumentStateManager, styles: dict):
        super().__init__(state_manager, styles)

    def get_section_name(self) -> str:
        # Must match the frontend sectionName
        return "fiber-optics"

    def get_section_title(self) -> str:
        return "Fiber Optics"

    def process_section(self, section: Section) -> List[Flowable]:
        content: List[Flowable] = []

        # Expect section.fiberOpticsData with optional screenshot (fiberOpticsScreenshot)
        fo = getattr(section, 'fiberOpticsData', None)
        if not fo:
            # No data → skip creating this section
            return []

        # Add numbered section title and register in TOC
        section_title = self.add_section_title()
        section_title._bookmark_key = f"section_{self.get_section_name()}"
        section_title._bookmark_type = "section"
        content.append(section_title)

        # Summary paragraph - handle both 0 and >0 fiber locations
        if isinstance(fo, dict):
            total = fo.get('total_fiber_locations', 0) or 0
            message = fo.get('message', '')
        else:
            total = getattr(fo, 'total_fiber_locations', 0) or 0
            message = getattr(fo, 'message', '')
        
        features = []
        if isinstance(fo, dict):
            nested = fo.get('fiber_optics') if isinstance(fo.get('fiber_optics'), dict) else {}
            features = nested.get('features') or fo.get('tableData') or fo.get('features') or []
            if not isinstance(features, list):
                features = []
        hexagons = (fo.get('total_hexagons') if isinstance(fo, dict) else None) or len(
            {json.dumps(f.get('geometry'), sort_keys=True) for f in features if isinstance(f, dict)})

        if total > 0:
            # As the manual DDRs read the FCC map: who serves the site, with what, at what speed.
            props = [f.get('properties') or {} for f in features if isinstance(f, dict)]
            providers = sorted({p.get('brand_name') or p.get('provider_id') for p in props} - {None, ''})
            technologies = sorted({_TECHNOLOGY_NAMES.get(str(p.get('technology')), f"technology {p.get('technology')}")
                                   for p in props if p.get('technology') not in (None, '')})

            def top_speed(key):
                speeds = [float(p[key]) for p in props if str(p.get(key) or '').replace('.', '', 1).isdigit()]
                return f"{max(speeds):,.0f} Mbps" if speeds else None

            down, up = top_speed('max_advertised_download_speed'), top_speed('max_advertised_upload_speed')
            served_by = (f" is served by {_join(providers)}" if providers else " has reported broadband service") + (
                f" offering {_join([t.lower() if t != 'Fiber to the Premises' else t for t in technologies])}"
                if technologies else "")
            speeds = (f", with advertised speeds of up to {down} download and {up} upload" if down and up else "")
            summary = (
                f"A review of the FCC National Broadband Map indicates that the project site{served_by}{speeds}, "
                f"based on the {hexagons} broadband hexagon{'s' if hexagons != 1 else ''} intersecting the site "
                f"boundary. High-speed fiber connectivity is essential for datacenter operations; connecting to these "
                f"networks will require coordination with the service providers to confirm availability, capacity, "
                f"latency and service level agreements, which will inform network architecture, redundancy planning "
                f"and connectivity options. The table below lists each service offered."
            )
        else:
            summary = (
                f"Based on data from the FCC National Broadband Map, no fiber optics service locations intersect with the proposed datacenter site boundary. "
                f"This finding is important for datacenter due diligence, as high-speed fiber connectivity is essential for datacenter operations. "
                f"The absence of fiber service locations within the site boundary means that alternative connectivity options will need to be evaluated, "
                f"such as extending existing fiber networks, building new fiber infrastructure, or utilizing alternative connectivity technologies. "
                f"A comprehensive feasibility study should be conducted to assess available connectivity options, including fiber extension costs, "
                f"installation timelines, and the feasibility of alternative technologies. Site design considerations should account for the need "
                f"to bring fiber infrastructure to the site, including network architecture planning, redundancy requirements, and connectivity costs."
            )
        
        content.append(Paragraph(summary, self.styles['DefinitionParagraph']))
        content.append(Spacer(1, 0.2 * inch))

        # Screenshot (if provided)
        screenshot = self.pick_section_screenshot(section, "fiberOpticsScreenshot")
        if screenshot:
            img_stream = self.decode_and_save_image(screenshot)
            page_width = letter[0] - 1.5 * inch
            scale_factor = page_width / TARGET_WIDTH
            scaled_height = TARGET_HEIGHT * scale_factor

            img = Image(img_stream, width=page_width, height=scaled_height)
            content.append(img)

            # Figure caption + LOF registration
            figure_number = self.state_manager.add_figure(
                "fiber_optics_map", "Fiber Optics Map", self.get_section_name()
            )
            caption = f"{figure_number}: Fiber Optics Map"
            figure_caption = Paragraph(caption, self.styles['FigureCaption'])
            figure_caption._bookmark_key = "figure_fiber_optics_map"
            figure_caption._bookmark_type = "figure"
            content.append(figure_caption)
            content.append(Spacer(1, 0.15 * inch))

        # Data table (if features are available)
        
        if features and len(features) > 0:
            # Helper functions for formatting
            def get_technology_name(code: str) -> str:
                return _TECHNOLOGY_NAMES.get(code, f'Technology {code}')
            
            def get_service_type_name(code: str) -> str:
                type_map = {
                    'B': 'Business Only',
                    'R': 'Residential Only',
                    'X': 'Business & Residential',
                }
                return type_map.get(code, code)
            
            def format_speed(speed) -> str:
                if not speed:
                    return '-'
                try:
                    num_speed = float(speed) if isinstance(speed, str) else speed
                    if num_speed >= 1000:
                        return f"{num_speed / 1000:.1f} Gbps"
                    return f"{int(num_speed)} Mbps"
                except (ValueError, TypeError):
                    return str(speed)
            
            def format_latency(latency) -> str:
                if not latency:
                    return '-'
                try:
                    num_latency = float(latency) if isinstance(latency, str) else latency
                    return 'Yes' if num_latency == 1 else 'No'
                except (ValueError, TypeError):
                    return str(latency)

            # One row per distinct service across the intersecting hexagons.
            services: dict = {}
            for feature in features:
                props = feature.get('properties', {}) if isinstance(feature, dict) else {}
                row = (
                    props.get('brand_name') or props.get('provider_id') or '-',
                    get_technology_name(props.get('technology', '')),
                    format_speed(props.get('max_advertised_download_speed')),
                    format_speed(props.get('max_advertised_upload_speed')),
                    format_latency(props.get('low_latency')),
                    get_service_type_name(props.get('business_residential_code', '')),
                )
                services[row] = None
            rows = [list(row) for row in services]

            content.append(Spacer(1, 0.2 * inch))
            content.append(Paragraph("Fiber Optics Services", self.styles['SubsectionTitle']))
            content.extend(self.report_table(
                ['Provider / Brand', 'Technology', 'Download Speed', 'Upload Speed', 'Low Latency', 'Service Type'],
                rows, key="fiber_optics_locations", title="Fiber Optics Services",
                widths=[1.6, 1.4, 1.0, 1.0, 0.8, 1.2],
            ))

        return content


