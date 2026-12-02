"""
PDF Constants

Standalone constants for PDF generation.
Extracted from reports.py to eliminate dependencies in modular processors.
"""

# Screenshot size constants
TARGET_WIDTH = 1280  # Base width for screenshots
TARGET_HEIGHT = 720  # 16:9 aspect ratio

# Color mapping for power generation charts
CATEGORY_COLOR_MAP = {
    "Coal Integrated Gasification Combined Cycle": "#1f77b4",
    "Conventional Hydroelectric": "#ff7f0e",
    "Conventional Steam Coal": "#2ca02c",
    "Hydroelectric Pumped Storage": "#d62728",
    "Municipal Solid Waste": "#9467bd",
    "Natural Gas Fired Combined Cycle": "#8c564b",
    "Natural Gas Fired Combustion Turbine": "#e377c2",
    "Natural Gas Internal Combustion Engine": "#7f7f7f",
    "Natural Gas Steam Turbine": "#bcbd22",
    "Natural Gas with Compressed Air Storage": "#17becf",
    "Nuclear": "#393b79",
    "Other Gases": "#637939",
    "Other Natural Gas": "#8c6d31",
    "Petroleum Coke": "#843c39",
    "Petroleum Liquids": "#7b4173",
    "Batteries": "#1b9e77",
    "Flywheels": "#d95f02",
    "Geothermal": "#7570b3",
    "Landfill Gas": "#e7298a",
    "Offshore Wind Turbine": "#66a61e",
    "Onshore Wind Turbine": "#e6ab02",
    "Other Waste Biomass": "#a6761d",
    "Solar Photovoltaic": "#666666",
    "Solar Thermal with Energy Storage": "#1c9099",
    "Solar Thermal without Energy Storage": "#d95f0e",
    "Wood/Wood Waste Biomass": "#a63603"
}

# Section ordering for reports
SECTION_ORDER = [
    "executive-summary",           # 1. Executive Summary
    "county-sentiment-analysis",   # 2. County Sentiment Analysis
    "technology-overview",         # 3. BESS Technology Overview (when present)
    "site-access",                 # 4. Site Access
    "ownership-title",             # 4. Land & Ownership Details
    "solar-resource",              # 5. Solar Resource Assessment
    "meteorology-assessment",      # 6. Meteorology Assessment
    "constraint-map-analysis",     # 7. Constraint Map Analysis
    "battery-sizing",              # 7a. Battery Sizing
    "system-design-equipment",     # 8. PV System Design and Equipment
    "energy-yield-analysis",       # 9. Energy Yield Analysis 
    "power-plants",                # 10. Nearby Power Plants
    "gas-pipelines",               # 11. Nearby Gas Pipelines
    "nearby-water-body",           # 12. Nearby Water Body
    "fiber-optics",                # 13. Fiber Optics
    "existing-datacenters",        # 13a. Existing Datacenters
    "electrical-infrastructure",   # 14. Electrical Infrastructure
    "environmental-due-diligence", # 11. Environmental Due Diligence
    "projected-species-analysis",  # 12. Projected Species Analysis
    "topography-analysis",         # 13. Topography Analysis
    "soil-survey",                 # 14. Soil Survey
    "zoning",                      # 15. Zoning
    "financial-incentives",        # 16. Financial Incentives
    "hurricanes",                  # 17. Hurricane Analysis
]

# Color codes for styling
COLORS = {
    'PRIMARY_BLUE': '#0099CC',
    'HEADER_BLUE': '#29ABE2',
    'SECTION_BLUE': '#0F9ED5',
    'BORDER_GRAY': '#BFBFBF',
    'WHITE': '#FFFFFF',
    'BLACK': '#000000',
    'RED': '#FF0000',
    'GREEN': '#008000',
    'YELLOW': '#FFFF00'
}

# Font sizes
FONT_SIZES = {
    'SECTION_TITLE': 12,
    'SUBSECTION_TITLE': 11,
    'NORMAL': 10,
    'SMALL': 9,
    'TINY': 8,
    'CAPTION': 10,
    'TABLE_HEADER': 10
}

# Spacing constants (in inches) - reduced by half for better layout
SPACING = {
    'SECTION_AFTER': 0.1,
    'SUBSECTION_AFTER': 0.075,
    'PARAGRAPH_AFTER': 0.05,
    'FIGURE_AFTER': 0.1,
    'TABLE_AFTER': 0.1,
    'SMALL_SPACE': 0.025
}

# Page layout constants (in inches)
PAGE_LAYOUT = {
    'PAGE_WIDTH': 8.5,
    'PAGE_HEIGHT': 11.0,
    'LEFT_MARGIN': 0.75,
    'RIGHT_MARGIN': 0.75,
    'TOP_MARGIN': 1.25,
    'BOTTOM_MARGIN': 0.75,
    'CONTENT_WIDTH': 7.0  # PAGE_WIDTH - LEFT_MARGIN - RIGHT_MARGIN
} 