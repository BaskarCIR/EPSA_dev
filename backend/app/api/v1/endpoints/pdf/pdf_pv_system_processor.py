"""
PV System Design and Equipment PDF Processor

Processes PV system design sections with EXACT same logic as reports.py.
Includes numbered subsections for System Configuration Summary, Module Configuration, and Inverter Configuration.
"""

import io
import logging
import os
from typing import List, Optional, Dict, Any
from reportlab.platypus import Flowable, Paragraph, Spacer, Image, Table, TableStyle, KeepTogether, PageBreak
from reportlab.lib.units import inch
from reportlab.lib.enums import TA_CENTER, TA_JUSTIFY, TA_LEFT, TA_RIGHT
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib import colors
from reportlab.lib.colors import HexColor

# Handle both relative and absolute imports
try:
    from .pdf_base_processor import BasePDFProcessor
    from .pdf_numbering_manager import DocumentStateManager
    from .pdf_models import Section, PVSystemData
except ImportError:
    # Fallback for direct execution
    from pdf_base_processor import BasePDFProcessor
    from pdf_numbering_manager import DocumentStateManager
    from pdf_models import Section, PVSystemData

logger = logging.getLogger(__name__)

class PVSystemProcessor(BasePDFProcessor):
    """
    Processor for PV System Design and Equipment sections.
    
    Uses EXACT same logic as reports.py with numbered subsections.
    """
    
    def __init__(self, state_manager: DocumentStateManager, styles: dict):
        super().__init__(state_manager, styles)
        self.subsection_counter = 0
        
        # Create subsection style (same font as RecommendationsTitle but not bold, same blue color as main headers)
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
        return "system-design-equipment"
    
    def get_section_title(self) -> str:
        return "PV System Design and Equipment"
    
    def add_numbered_subsection(self, title: str) -> str:
        """Add a numbered subsection (e.g., 8.1, 8.2, etc.) and register it in TOC"""
        self.subsection_counter += 1
        section_number = self.state_manager.sections[self.get_section_name()].number
        subsection_number = f"{section_number}.{self.subsection_counter}"
        numbered_title = f"{subsection_number} {title}"
        
        # Register subsection in TOC/LOF/LOT system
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
    
    def process_section(self, section: Section) -> List[Flowable]:
        """
        Process PV System Design section using EXACT same logic as reports.py.
        
        Returns:
            List containing a single KeepTogether flowable (like legacy)
        """
        logger.info("=== PV SYSTEM PROCESSOR - EXACT LEGACY LOGIC ===")
        
        # Check if PV system data exists (EXACT same as reports.py)
        if not section.pvSystemData:
            logger.warning("No PV system data provided")
            return []
        
        # Create PV system content (EXACT same as reports.py)
        pv_content = []
        pv_data = section.pvSystemData
        
        # Add numbered section title with bookmark attachment (EXACT same as other processors)
        section_number = self.start_section()
        
        # Create section title paragraph and attach bookmark information
        section_title = Paragraph(f"{section_number}. PV System Design and Equipment", self.styles['SectionTitle'])
        section_title._bookmark_key = "section_pv_system_design"
        section_title._bookmark_type = "section"
        pv_content.append(section_title)
        
        # Add innovative system summary (EXACT same as reports.py)
        summary_text = f"""This comprehensive photovoltaic system design analysis provides an optimized configuration for the project site based on available buildable area and industry best practices. The system configuration has been engineered to maximize energy output while maintaining optimal DC/AC ratios and equipment selection. The design incorporates {pv_data.selected_module['count']:,} high-efficiency {pv_data.selected_module['manufacturer']} {pv_data.selected_module['model']} modules rated at {pv_data.selected_module['wattage']}W each, delivering a total DC capacity of {pv_data.dc_capacity_mw:.2f} MWp across {pv_data.system_summary['land_area_acres']:.1f} acres. The inverter configuration utilizes {pv_data.inverter_config['count']} {pv_data.inverter_config['type'].lower()} inverters with a combined AC output capacity of {pv_data.ac_capacity_mw:.3f} MWac, achieving an optimal DC/AC ratio of {pv_data.dc_ac_ratio_achieved:.2f}."""
        pv_content.append(Paragraph(summary_text, self.styles['DefinitionParagraph']))
        pv_content.append(Spacer(1, 0.15*inch))
        
        # 8.1 System Configuration Summary (EXACT same as reports.py)
        config_subsection_title = self.add_numbered_subsection("System Configuration Summary")
        config_paragraph = Paragraph(config_subsection_title, self.subsection_style)
        config_paragraph._bookmark_key = f"subsection_{self.get_section_name()}_1"
        config_paragraph._bookmark_type = "subsection"
        pv_content.append(config_paragraph)
        
        # Create header and value styles (EXACT same as reports.py)
        header_style = ParagraphStyle(
            'HeaderStyle',
            parent=self.styles['Normal'],
            fontSize=10.5,
            leading=12,
            fontName='AvenirNext-Bold',
            alignment=TA_CENTER,
            textColor=colors.white
        )
        
        data_style = ParagraphStyle(
            'DataStyle',
            parent=self.styles['Normal'],
            fontName='AvenirNext-Roman',
            fontSize=9,
            leading=11,
            alignment=TA_LEFT
        )
        
        value_style = ParagraphStyle(
            'ValueStyle',
            parent=self.styles['Normal'],
            fontName='AvenirNext-Bold',
            fontSize=9,
            leading=11,
            alignment=TA_RIGHT,
            textColor=HexColor('#0F9ED5')
        )
        
        # System configuration summary table (EXACT same as reports.py)
        summary_data = [
            [Paragraph("Parameter", header_style), Paragraph("Value", header_style)],
            [Paragraph("DC Capacity", data_style), Paragraph(f"{pv_data.dc_capacity_mw:.2f} MWp", value_style)],
            [Paragraph("AC Capacity", data_style), Paragraph(f"{pv_data.ac_capacity_mw:.3f} MWac", value_style)],
            [Paragraph("DC/AC Ratio", data_style), Paragraph(f"{pv_data.dc_ac_ratio_achieved:.2f}", value_style)],
            [Paragraph("Land Area Utilized", data_style), Paragraph(f"{pv_data.system_summary['land_area_acres']:.1f} acres", value_style)],
            [Paragraph("Module Count", data_style), Paragraph(f"{pv_data.selected_module['count']:,} modules", value_style)],
            [Paragraph("Inverter Count", data_style), Paragraph(f"{pv_data.inverter_config['count']} units", value_style)],
            [Paragraph("DC Capacity per Acre", data_style), Paragraph(f"{pv_data.system_summary['dc_capacity_per_acre']:.2f} MWp/acre", value_style)]
        ]
        
        summary_table = Table(summary_data, colWidths=[3*inch, 2*inch])
        summary_table.setStyle(TableStyle([
            ('BACKGROUND', (0, 0), (-1, 0), HexColor('#0F9ED5')),
            ('TEXTCOLOR', (0, 0), (-1, 0), colors.white),
            ('FONTNAME', (0, 0), (-1, 0), 'AvenirNext-Bold'),
            ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
            ('TOPPADDING', (0, 0), (-1, -1), 6),
            ('BOTTOMPADDING', (0, 0), (-1, -1), 6),
            ('GRID', (0, 0), (-1, -1), 0.5, HexColor('#BFBFBF')),
            ('LINEBELOW', (0, 0), (-1, 0), 1, HexColor('#BFBFBF')),
        ]))
        
        # Add table with numbered caption for TOC/LOT
        table_number = self.state_manager.add_table("pv_system_config", "System Configuration Summary", self.get_section_name())
        table_caption = Paragraph(f"{table_number}: System Configuration Summary", self.styles['TableCaption'])
        table_caption._bookmark_key = "table_pv_system_config"
        table_caption._bookmark_type = "table"
        pv_content.append(table_caption)
        pv_content.append(Spacer(1, 0.1*inch))
        pv_content.append(summary_table)
        pv_content.append(Spacer(1, 0.15*inch))
        
        # 8.2 Module Configuration (EXACT same as reports.py)
        module_subsection_title = self.add_numbered_subsection("Module Configuration")
        module_paragraph = Paragraph(module_subsection_title, self.subsection_style)
        module_paragraph._bookmark_key = f"subsection_{self.get_section_name()}_2"
        module_paragraph._bookmark_type = "subsection"
        pv_content.append(module_paragraph)
        
        # Module description (EXACT same as reports.py)
        module_description = f"""The photovoltaic array utilizes {pv_data.selected_module['count']:,} {pv_data.selected_module['manufacturer']} {pv_data.selected_module['model']} modules, each rated at {pv_data.selected_module['wattage']}W under Standard Test Conditions (STC). This configuration was selected through an optimization process that evaluates multiple module options to maximize total system capacity while minimizing unused area. The module selection represents the optimal balance between power density and installation efficiency for the available buildable area."""
        pv_content.append(Paragraph(module_description, self.styles['DefinitionParagraph']))
        pv_content.append(Spacer(1, 0.1*inch))
        
        # Module Technical Specifications Table
        # Qcells Q.PEAK DUO XL-G11.3 / BFG at STC, from the datasheet (2023-02 Rev03, North America).
        # The series stops at 585 W; a stored 590 W design falls through to the dashes below.
        def _xl_g11(watts, efficiency, vmpp, impp, voc, isc):
            return {
                'Model': f'Q.PEAK DUO XL-G11 {watts}W',
                'Power (Wp)': f'{watts} W',
                'Module Efficiency': f'≥ {efficiency}%',
                'Voltage at Pmax (Vmpp)': f'{vmpp} V',
                'Current at Pmax (Impp)': f'{impp} A',
                'Open Circuit Voltage (Voc)': f'{voc} V',
                'Short Circuit Current (Isc)': f'{isc} A',
                'Dimensions': '2416 × 1134 × 35 mm',
                'Weight': '34.4 kg',
                'Cell Type': 'Monocrystalline Q.ANTUM half cells (156), bifacial',
                'Frame Material': 'Anodised aluminium'
            }

        qcells_modules = {
            570: _xl_g11(570, '20.8', '44.44', '12.83', '53.50', '13.50'),
            575: _xl_g11(575, '21.0', '44.66', '12.87', '53.53', '13.52'),
            580: _xl_g11(580, '21.2', '44.88', '12.92', '53.56', '13.55'),
            585: _xl_g11(585, '21.4', '45.10', '12.97', '53.59', '13.57'),
        }
        
        # Get specifications for the selected module wattage (EXACT same as reports.py)
        selected_wattage = pv_data.selected_module['wattage']
        module_specs = qcells_modules.get(selected_wattage, {
            'Model': pv_data.selected_module['model'],
            'Power (Wp)': f"{selected_wattage} W",
            'Module Efficiency': '-',
            'Voltage at Pmax (Vmpp)': '-',
            'Current at Pmax (Impp)': '-',
            'Open Circuit Voltage (Voc)': '-',
            'Short Circuit Current (Isc)': '-',
            'Dimensions': '-',
            'Weight': '-',
            'Cell Type': '-',
            'Frame Material': '-'
        })
        
        module_spec_data = [[Paragraph("Specification", header_style), Paragraph("Value", header_style)]]
        for spec, value in module_specs.items():
            module_spec_data.append([
                Paragraph(spec, data_style),
                Paragraph(str(value), value_style)
            ])
        
        module_spec_table = Table(module_spec_data, colWidths=[3*inch, 2*inch])
        module_spec_table.setStyle(TableStyle([
            ('BACKGROUND', (0, 0), (-1, 0), HexColor('#0F9ED5')),
            ('TEXTCOLOR', (0, 0), (-1, 0), colors.white),
            ('FONTNAME', (0, 0), (-1, 0), 'AvenirNext-Bold'),
            ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
            ('TOPPADDING', (0, 0), (-1, -1), 6),
            ('BOTTOMPADDING', (0, 0), (-1, -1), 6),
            ('GRID', (0, 0), (-1, -1), 0.5, HexColor('#BFBFBF')),
            ('LINEBELOW', (0, 0), (-1, 0), 1, HexColor('#BFBFBF')),
        ]))
        
        # Add table with numbered caption for TOC/LOT
        module_table_number = self.state_manager.add_table("pv_module_specs", "Module Technical Specifications", self.get_section_name())
        module_table_caption = Paragraph(f"{module_table_number}: Module Technical Specifications", self.styles['TableCaption'])
        module_table_caption._bookmark_key = "table_pv_module_specs"
        module_table_caption._bookmark_type = "table"
        pv_content.append(module_table_caption)
        pv_content.append(Spacer(1, 0.1*inch))
        pv_content.append(module_spec_table)
        pv_content.append(Spacer(1, 0.15*inch))
        
        # 8.3 Inverter Configuration (EXACT same as reports.py)
        inverter_subsection_title = self.add_numbered_subsection("Inverter Configuration")
        inverter_paragraph = Paragraph(inverter_subsection_title, self.subsection_style)
        inverter_paragraph._bookmark_key = f"subsection_{self.get_section_name()}_3"
        inverter_paragraph._bookmark_type = "subsection"
        pv_content.append(inverter_paragraph)
        
        # Inverter description (EXACT same as reports.py)
        inverter_description = f"""The power conversion system employs {pv_data.inverter_config['count']} {pv_data.inverter_config['type'].lower()} inverters, each rated at {pv_data.inverter_config['individual_capacity_kw']:.0f}kW, providing a combined AC output capacity of {pv_data.inverter_config['total_capacity_mw']:.3f} MWac. The inverter selection is based on system size optimization, with {'string inverters recommended for distributed installation and enhanced system flexibility' if pv_data.inverter_config['type'].lower() == 'string' else 'central inverters selected for utility-scale efficiency and reduced balance-of-system costs'}. The configuration maintains an optimal DC/AC ratio of {pv_data.dc_ac_ratio_achieved:.2f}, ensuring efficient power conversion while accommodating module over-irradiance conditions."""
        pv_content.append(Paragraph(inverter_description, self.styles['DefinitionParagraph']))
        pv_content.append(Spacer(1, 0.1*inch))
        
        # Inverter Technical Specifications Table (EXACT same as reports.py)
        if pv_data.inverter_config['type'].lower() == 'string':
            # String inverter specifications (SCH125KTL-AIO/US-600)
            inverter_specs = {
                'Model': 'SCH125KTL-AIO/US-600',
                'Manufacturer': 'Chint Power Systems',
                'AC Power Rating': '125 kW',
                'Maximum DC Power': '137.5 kW',
                'Max Efficiency': '98.7%',
                'Operating Voltage Range': '620-1000 VDC',
                'Startup Voltage': '650 VDC',
                'Max Input Current': '240 A',
                'MPPT Trackers': '12',
                'AC Voltage': '480 VAC',
                'Frequency': '60 Hz',
                'Power Factor': '>0.99',
                'Protection Class': 'IP65'
            }
        else:
            # Central inverter specifications: Sungrow SG4400UD-MV-US datasheet (V22, 2023-10, North America)
            inverter_specs = {
                'Model': 'SG4400UD-MV-US',
                'Manufacturer': 'Sungrow',
                'AC Power Rating': '4400 kVA @ 40 °C',
                'Max Efficiency': '98.9%',
                'CEC Efficiency': '98.5%',
                'MPP Voltage Range': '915-1500 VDC',
                'Max DC Input Voltage': '1500 VDC',
                'Startup Voltage': '915 / 955 VDC',
                'Max Input Current': '4 × 1226 A',
                'Independent MPP Inputs': '4',
                'AC Voltage': '34.5 kV (integrated MV transformer)',
                'Frequency': '60 Hz',
                'Power Factor': '>0.99',
                'Protection Class': 'NEMA 4X (inverter) / NEMA 3R (others)'
            }
        
        inverter_spec_data = [[Paragraph("Specification", header_style), Paragraph("Value", header_style)]]
        for spec, value in inverter_specs.items():
            inverter_spec_data.append([
                Paragraph(spec, data_style),
                Paragraph(str(value), value_style)
            ])
        
        inverter_spec_table = Table(inverter_spec_data, colWidths=[3*inch, 2*inch])
        inverter_spec_table.setStyle(TableStyle([
            ('BACKGROUND', (0, 0), (-1, 0), HexColor('#0F9ED5')),
            ('TEXTCOLOR', (0, 0), (-1, 0), colors.white),
            ('FONTNAME', (0, 0), (-1, 0), 'AvenirNext-Bold'),
            ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
            ('TOPPADDING', (0, 0), (-1, -1), 6),
            ('BOTTOMPADDING', (0, 0), (-1, -1), 6),
            ('GRID', (0, 0), (-1, -1), 0.5, HexColor('#BFBFBF')),
            ('LINEBELOW', (0, 0), (-1, 0), 1, HexColor('#BFBFBF')),
        ]))
        
        # Add table with numbered caption for TOC/LOT
        inverter_table_number = self.state_manager.add_table("pv_inverter_specs", "Inverter Technical Specifications", self.get_section_name())
        inverter_table_caption = Paragraph(f"{inverter_table_number}: Inverter Technical Specifications", self.styles['TableCaption'])
        inverter_table_caption._bookmark_key = "table_pv_inverter_specs"
        inverter_table_caption._bookmark_type = "table"
        pv_content.append(inverter_table_caption)
        pv_content.append(Spacer(1, 0.1*inch))
        pv_content.append(inverter_spec_table)
        
        logger.info(f"=== PV SYSTEM COMPLETED - {len(pv_content)} content items ===")
        
        # Return content wrapped in KeepTogether (EXACT same as reports.py)
        return [KeepTogether(pv_content)] 