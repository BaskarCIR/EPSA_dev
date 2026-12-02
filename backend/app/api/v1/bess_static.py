"""
Static text sections for BESS (Battery Energy Storage Systems).

This module exposes simple functions that return fixed text content
to be used in backend streaming or assembled responses.
"""

from typing import Final


def technology_overview() -> str:
    """Return the BESS technology overview text."""
    return ("Energy storage is transforming the energy sector through its ability to support renewable energy and reduce grid reliance on carbon-intensive resources. By storing excess energy during demand lulls and discharging it as electricity during demand peaks, energy storage may cost-effectively lower consumers’ utility bills, relieve stress on the grid, lower carbon emissions, and provide resilient power. There are many forms of energy storage, each with its own costs, challenges, and benefits. The following section describes a high-level summary of various energy storage technologies. These are classified into four categories – mechanical storage, electrical storage, thermal storage, and electrochemical storage.")


def safety_requirements() -> str:
    """Return the BESS safety requirements text."""
    return ("A. System Certification - Battery energy storage systems and equipment shall be listed by a Nationally Recognized Testing Laboratory to UL 9540 (Standard for battery energy storage systems and Equipment) or approved equivalent, with subcomponents meeting each of the following standards as applicable: o UL 1973 (Standard for Batteries for Use in Stationary, Vehicle Auxiliary Power and Light Electric Rail Applications), o UL 1642 (Standard for Lithium Batteries), o UL 1741 or UL 62109 (Inverters and Power Converters), o Certified under the applicable electrical, building, and fire prevention codes as required. o Alternatively, field evaluation by an approved testing laboratory for compliance with UL 9540 (or approved equivalent) and applicable codes, regulations and safety standards may be used to meet system certification requirements. B. Site Access - Battery energy storage systems shall be maintained in good working order and in accordance with industry standards. Site access shall be maintained, including snow removal at a level acceptable to the local fire department. C. NFPA 70 - Battery energy storage systems, components, and associated ancillary equipment shall have required working space clearances, and electrical circuitry shall be within weatherproof enclosures marked with the environmental rating suitable for the type of exposure in compliance with NFPA 70.")


__all__: Final = [
    "technology_overview",
    "safety_requirements",
]


