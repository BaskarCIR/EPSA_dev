"""
BESS (Battery Energy Storage System) Layout Generation Module

This module generates utility-scale BESS layouts compliant with:
- NFPA 855 (Standard for the Installation of Stationary Energy Storage Systems)
- IFC (International Fire Code) requirements
- Industry best practices for BESS project design

Author: EPSA Development Team
"""

from typing import Any, Dict, List, Optional, Tuple
from shapely.geometry import shape, Polygon, mapping, LineString, Point, box
from shapely.geometry.base import BaseGeometry
from shapely.prepared import prep
from dataclasses import dataclass
import math
from shapely.ops import unary_union, transform
from pyproj import CRS, Transformer


def project_geom(geom, src_crs: str, dst_crs: str):
    """
    Reproject a shapely geometry from src_crs to dst_crs.
    """
    src = CRS.from_string(src_crs)
    dst = CRS.from_string(dst_crs)
    tfm = Transformer.from_crs(src, dst, always_xy=True)
    return transform(lambda x, y, z=None: tfm.transform(x, y), geom)


@dataclass(frozen=True)
class LW:
    """Footprint dimensions in feet: Length × Width."""
    L: float
    W: float


# ═══════════════════════════════════════════════════════════════════════════════
# NFPA 855 / FIRE CODE COMPLIANT SPACING CONSTANTS
# ═══════════════════════════════════════════════════════════════════════════════

# Default container spacings (NFPA 855 compliant for outdoor installations)
# These values are minimums; actual projects may require more based on AHJ
DEFAULT_CONTAINER_SIDE_TO_SIDE_FT: float = 10.0  # Min 3ft per NFPA, 10ft recommended
DEFAULT_CONTAINER_REAR_TO_REAR_FT: float = 6.0   # For maintenance access

# Fire access requirements
FIRE_LANE_WIDTH_FT: float = 20.0          # Minimum for fire apparatus
AERIAL_ACCESS_WIDTH_FT: float = 26.0      # For aerial ladder truck access
MAX_TRAVEL_DISTANCE_FT: float = 150.0     # Max distance from any point to fire lane

# Setback requirements
DEFAULT_PROPERTY_SETBACK_FT: float = 25.0     # From property line
DEFAULT_BUILDING_SEPARATION_FT: float = 50.0  # From occupied structures

FT_TO_M = 0.3048  # feet -> meters
M_TO_FT = 3.28084  # meters -> feet


# ═══════════════════════════════════════════════════════════════════════════════
# MANUFACTURER-SPECIFIC BESS CONFIGURATIONS
# ═══════════════════════════════════════════════════════════════════════════════

# Container footprints by manufacturer and model (L x W in feet)
BESS_MANUFACTURER_SPECS: Dict[str, Dict[str, LW]] = {
    "Fluence": {
        "SmartStack_2H": LW(L=50.2, W=23.0),
        "SmartStack_4H": LW(L=38.2, W=23.0),
        "2H": LW(L=50.2, W=23.0),  # Alias
        "4H": LW(L=38.2, W=23.0),  # Alias
        "Gridstack": LW(L=53.0, W=8.0),
        "Gridstack_Pro": LW(L=53.0, W=10.0),
    },
    "Tesla": {
        "Megapack_2": LW(L=29.5, W=5.3),
        "Megapack_2XL": LW(L=29.5, W=7.9),
        "Megapack": LW(L=23.0, W=5.3),  # Original
    },
    "BYD": {
        "Cube_T28": LW(L=22.0, W=7.5),
        "MC_Cube": LW(L=40.0, W=8.0),
        "Cube": LW(L=20.0, W=7.0),
    },
    "CATL": {
        "EnerOne": LW(L=20.5, W=7.5),
        "EnerC": LW(L=40.0, W=8.0),
        "EnerOne_Plus": LW(L=22.0, W=8.0),
    },
    "Samsung_SDI": {
        "E3_Plus": LW(L=20.0, W=6.5),
        "E3": LW(L=20.0, W=6.0),
    },
    "LG_Energy": {
        "RESU_Prime": LW(L=20.0, W=7.0),
        "Container_ESS": LW(L=40.0, W=8.0),
    },
    "Sungrow": {
        "PowerTitan": LW(L=20.0, W=8.2),
        "ST2752UX": LW(L=20.0, W=8.0),
    },
    "Generic": {
        "20ft_Container": LW(L=20.0, W=8.0),
        "40ft_Container": LW(L=40.0, W=8.0),
        "Default": LW(L=38.2, W=23.0),  # Fluence 4H as default
    },
}

# Legacy SmartStack core footprints (for backward compatibility)
SMART_STACK_CORE_2H_LW_FT = BESS_MANUFACTURER_SPECS["Fluence"]["SmartStack_2H"]
SMART_STACK_CORE_4H_LW_FT = BESS_MANUFACTURER_SPECS["Fluence"]["SmartStack_4H"]


# ═══════════════════════════════════════════════════════════════════════════════
# AUXILIARY EQUIPMENT SPECIFICATIONS
# ═══════════════════════════════════════════════════════════════════════════════

@dataclass(frozen=True)
class AuxEquipmentSpec:
    """Auxiliary equipment specification."""
    name: str
    footprint: LW
    clearance_ft: float  # Required clearance around equipment
    description: str


# Power Conversion System (PCS) / Inverter specifications
PCS_SPECS = {
    "string_inverter": AuxEquipmentSpec(
        name="String Inverter Pad",
        footprint=LW(L=6.0, W=3.0),
        clearance_ft=3.0,
        description="String inverter mounting pad (125kW typical)"
    ),
    "central_inverter": AuxEquipmentSpec(
        name="Central Inverter Station",
        footprint=LW(L=20.0, W=10.0),
        clearance_ft=6.0,
        description="Central inverter/PCS unit (2.5-4.4MW typical)"
    ),
    "pcs_skid": AuxEquipmentSpec(
        name="PCS Skid",
        footprint=LW(L=25.0, W=10.0),
        clearance_ft=8.0,
        description="Integrated power conversion skid"
    ),
}

# Transformer specifications
TRANSFORMER_SPECS = {
    "pad_mount": AuxEquipmentSpec(
        name="Pad-Mount Transformer",
        footprint=LW(L=8.0, W=6.0),
        clearance_ft=10.0,
        description="Pad-mount MV transformer with oil containment"
    ),
    "medium_voltage": AuxEquipmentSpec(
        name="MV Transformer",
        footprint=LW(L=15.0, W=12.0),
        clearance_ft=15.0,
        description="Medium voltage step-up transformer (34.5kV)"
    ),
    "main_power": AuxEquipmentSpec(
        name="Main Power Transformer",
        footprint=LW(L=25.0, W=20.0),
        clearance_ft=20.0,
        description="Main power transformer for grid interconnection"
    ),
}

# Switchgear specifications
SWITCHGEAR_SPECS = {
    "mv_switchgear": AuxEquipmentSpec(
        name="MV Switchgear",
        footprint=LW(L=20.0, W=8.0),
        clearance_ft=6.0,
        description="Medium voltage switchgear enclosure"
    ),
    "hv_switchyard": AuxEquipmentSpec(
        name="HV Switchyard",
        footprint=LW(L=40.0, W=30.0),
        clearance_ft=25.0,
        description="High voltage switchyard for transmission interconnection"
    ),
}

# Control/O&M building specifications
CONTROL_BUILDING_SPECS = {
    "small": AuxEquipmentSpec(
        name="Control Shelter",
        footprint=LW(L=20.0, W=12.0),
        clearance_ft=10.0,
        description="Small control/SCADA shelter (<50MW)"
    ),
    "standard": AuxEquipmentSpec(
        name="Control Building",
        footprint=LW(L=40.0, W=20.0),
        clearance_ft=15.0,
        description="Standard O&M building with SCADA"
    ),
    "large": AuxEquipmentSpec(
        name="O&M Complex",
        footprint=LW(L=60.0, W=30.0),
        clearance_ft=20.0,
        description="Large O&M complex for >100MW facilities"
    ),
}


# ═══════════════════════════════════════════════════════════════════════════════
# HELPER FUNCTIONS
# ═══════════════════════════════════════════════════════════════════════════════

def get_manufacturer_footprint(
    manufacturer: Optional[str] = None,
    model: Optional[str] = None,
    configuration: Optional[str] = None
) -> LW:
    """
    Get container footprint dimensions based on manufacturer/model/configuration.
    Falls back to generic/default if not found.
    """
    # Try manufacturer lookup
    if manufacturer and manufacturer in BESS_MANUFACTURER_SPECS:
        mfr_specs = BESS_MANUFACTURER_SPECS[manufacturer]
        
        # Try exact model match
        if model and model in mfr_specs:
            return mfr_specs[model]
        
        # Try configuration as model key
        if configuration and configuration in mfr_specs:
            return mfr_specs[configuration]
        
        # Try combining model and config
        if model and configuration:
            combined = f"{model}_{configuration}"
            if combined in mfr_specs:
                return mfr_specs[combined]
        
        # Return first available from manufacturer
        return next(iter(mfr_specs.values()))
    
    # Handle legacy SmartStack config parameter
    if configuration:
        config_upper = str(configuration).upper().replace(" ", "")
        if "4H" in config_upper:
            return SMART_STACK_CORE_4H_LW_FT
        elif "2H" in config_upper:
            return SMART_STACK_CORE_2H_LW_FT
    
    # Default to Fluence 4H
    return BESS_MANUFACTURER_SPECS["Generic"]["Default"]


def calculate_auxiliary_equipment(
    total_mw: float,
    total_mwh: float,
    num_containers: int
) -> Dict[str, Any]:
    """
    Calculate required auxiliary equipment based on system size.
    
    Returns equipment counts and specifications for:
    - PCS (Power Conversion Systems)
    - Transformers
    - Switchgear
    - Control building
    """
    equipment = {
        "pcs": [],
        "transformers": [],
        "switchgear": [],
        "control_building": None,
        "containment_basin": None,
    }
    
    # PCS/Inverter sizing
    # Typical: 1 PCS per 2-4MW, depends on manufacturer
    pcs_per_mw = 0.4  # ~2.5MW per PCS
    pcs_count = max(1, math.ceil(total_mw * pcs_per_mw))
    
    if total_mw < 10:
        pcs_spec = PCS_SPECS["string_inverter"]
    else:
        pcs_spec = PCS_SPECS["central_inverter"]
    
    for i in range(pcs_count):
        equipment["pcs"].append({
            "id": f"pcs_{i+1}",
            "type": pcs_spec.name,
            "footprint": {"L": pcs_spec.footprint.L, "W": pcs_spec.footprint.W},
            "clearance_ft": pcs_spec.clearance_ft,
        })
    
    # Transformer sizing
    # One MV transformer per ~25MW typically
    if total_mw < 25:
        xfmr_spec = TRANSFORMER_SPECS["pad_mount"]
        xfmr_count = 1
    elif total_mw < 100:
        xfmr_spec = TRANSFORMER_SPECS["medium_voltage"]
        xfmr_count = max(1, math.ceil(total_mw / 50))
    else:
        xfmr_spec = TRANSFORMER_SPECS["main_power"]
        xfmr_count = max(1, math.ceil(total_mw / 100))
    
    for i in range(xfmr_count):
        equipment["transformers"].append({
            "id": f"transformer_{i+1}",
            "type": xfmr_spec.name,
            "footprint": {"L": xfmr_spec.footprint.L, "W": xfmr_spec.footprint.W},
            "clearance_ft": xfmr_spec.clearance_ft,
        })
    
    # Switchgear
    if total_mw < 50:
        sg_spec = SWITCHGEAR_SPECS["mv_switchgear"]
    else:
        sg_spec = SWITCHGEAR_SPECS["hv_switchyard"]
    
    equipment["switchgear"].append({
        "id": "switchgear_1",
        "type": sg_spec.name,
        "footprint": {"L": sg_spec.footprint.L, "W": sg_spec.footprint.W},
        "clearance_ft": sg_spec.clearance_ft,
    })
    
    # Control building
    if total_mw < 25:
        ctrl_spec = CONTROL_BUILDING_SPECS["small"]
    elif total_mw < 100:
        ctrl_spec = CONTROL_BUILDING_SPECS["standard"]
    else:
        ctrl_spec = CONTROL_BUILDING_SPECS["large"]
    
    equipment["control_building"] = {
        "id": "control_building",
        "type": ctrl_spec.name,
        "footprint": {"L": ctrl_spec.footprint.L, "W": ctrl_spec.footprint.W},
        "clearance_ft": ctrl_spec.clearance_ft,
    }
    
    # Containment basin calculation
    # Per NFPA 855: containment for fire suppression water + potential electrolyte
    electrolyte_per_container_gal = 150  # Typical Li-ion
    fire_water_per_container_gal = 500   # Fire suppression estimate
    total_containment_gal = num_containers * (electrolyte_per_container_gal + fire_water_per_container_gal)
    total_containment_gal *= 1.10  # 10% safety factor
    
    containment_cf = total_containment_gal * 0.1337  # Gallons to cubic feet
    basin_depth_ft = 2.0  # Typical retention basin depth
    basin_area_sqft = containment_cf / basin_depth_ft
    basin_side_ft = math.sqrt(basin_area_sqft)
    
    equipment["containment_basin"] = {
        "id": "containment_basin",
        "type": "Fire Water Retention Basin",
        "required_gallons": round(total_containment_gal, 0),
        "area_sqft": round(basin_area_sqft, 1),
        "suggested_dimensions_ft": {"L": round(basin_side_ft, 1), "W": round(basin_side_ft, 1)},
        "depth_ft": basin_depth_ft,
    }
    
    return equipment


def generate_auxiliary_features(
    cores_union: BaseGeometry,
    road_outer_boundary: BaseGeometry,
    auxiliary_equipment: Dict[str, Any],
    field_width: float,
    field_height: float,
    perimeter_road_width: float = 20.0,
    road_setback: float = 10.0,
) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
    """
    Generate GeoJSON features for auxiliary equipment placement.
    Places equipment INSIDE the fence line, adjacent to the battery cores.
    
    Equipment is placed in designated zones within the site boundary:
    - Transformers & Switchgear: Right side of battery array
    - Control Building: Left side of battery array  
    - PCS Units: Integrated with battery rows (between internal roads)
    - Containment Basin: Adjacent to control building
    
    Returns:
        Tuple of (equipment_features, label_features)
    """
    features = []
    labels = []
    
    # Get the bounding box of cores for placement reference
    minx, miny, maxx, maxy = cores_union.bounds
    
    # Equipment will be placed INSIDE the perimeter road, adjacent to cores
    # Small offset from cores for access
    equipment_offset = 5.0  # 5ft from edge of cores
    
    def create_equipment_feature(
        eq_id: str,
        eq_type: str,
        equipment_name: str,
        x: float,
        y: float,
        width: float,
        length: float,
        label_text: str,
        extra_props: Optional[Dict] = None
    ) -> Tuple[Dict, Dict]:
        """Create equipment polygon and its label."""
        poly = Polygon([
            (x, y),
            (x + width, y),
            (x + width, y + length),
            (x, y + length),
            (x, y),
        ])
        
        # Create equipment feature
        props = {
            "id": eq_id,
            "type": eq_type,
            "equipment_type": equipment_name,
            "label": label_text,
            "footprint_ft": {"L": length, "W": width},
        }
        if extra_props:
            props.update(extra_props)
        
        eq_feature = {
            "type": "Feature",
            "geometry": mapping(poly),
            "properties": props,
        }
        
        # Create label feature (Point at center of equipment)
        label_point = poly.centroid
        label_feature = {
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [label_point.x, label_point.y]},
            "properties": {
                "id": f"label_{eq_id}",
                "type": "label",
                "text": label_text,
                "equipment_type": eq_type,
                "anchor": "center",
            }
        }
        
        return eq_feature, label_feature
    
    # Calculate available space to the right of cores (inside fence)
    # Equipment zone is between cores and the fence
    right_zone_start = maxx + equipment_offset
    
    # Place Transformer - Right side of battery array, upper portion
    xfmr_list = auxiliary_equipment.get("transformers", [])
    current_right_y = maxy  # Start from top
    
    if xfmr_list:
        for i, xfmr in enumerate(xfmr_list):
            fp = xfmr["footprint"]
            xfmr_width = fp["W"]
            xfmr_length = fp["L"]
            xfmr_x = right_zone_start
            xfmr_y = current_right_y - xfmr_length
            
            eq_feat, label_feat = create_equipment_feature(
                eq_id=xfmr["id"],
                eq_type="transformer",
                equipment_name=xfmr["type"],
                x=xfmr_x, y=xfmr_y,
                width=xfmr_width, length=xfmr_length,
                label_text="XFMR" if len(xfmr_list) == 1 else f"XFMR {i+1}"
            )
            features.append(eq_feat)
            labels.append(label_feat)
            current_right_y = xfmr_y - 10.0  # 10ft spacing
    
    # Place Switchgear - Right side, below transformer
    sg_list = auxiliary_equipment.get("switchgear", [])
    if sg_list:
        sg = sg_list[0]
        fp = sg["footprint"]
        sg_width = fp["W"]
        sg_length = fp["L"]
        sg_x = right_zone_start
        sg_y = current_right_y - sg_length
        
        eq_feat, label_feat = create_equipment_feature(
            eq_id=sg["id"],
            eq_type="switchgear",
            equipment_name=sg["type"],
            x=sg_x, y=sg_y,
            width=sg_width, length=sg_length,
            label_text="Switchgear"
        )
        features.append(eq_feat)
        labels.append(label_feat)
    
    # Place Control Building - Left side of battery array
    ctrl = auxiliary_equipment.get("control_building")
    if ctrl:
        fp = ctrl["footprint"]
        ctrl_width = fp["W"]
        ctrl_length = fp["L"]
        # Place to the left of cores, inside the fence
        ctrl_x = minx - equipment_offset - ctrl_width
        ctrl_y = (miny + maxy) / 2 - ctrl_length / 2  # Centered vertically
        
        eq_feat, label_feat = create_equipment_feature(
            eq_id=ctrl["id"],
            eq_type="control_building",
            equipment_name=ctrl["type"],
            x=ctrl_x, y=ctrl_y,
            width=ctrl_width, length=ctrl_length,
            label_text="Control Bldg"
        )
        features.append(eq_feat)
        labels.append(label_feat)
    
    # Place Containment Basin - Below the control building
    basin = auxiliary_equipment.get("containment_basin")
    if basin and ctrl:
        dims = basin["suggested_dimensions_ft"]
        basin_width = min(dims["W"], ctrl_width + 10)  # Limit size
        basin_length = min(dims["L"], 30)  # Limit size
        
        basin_x = ctrl_x
        basin_y = ctrl_y - basin_length - 10.0  # Below control building
        
        poly = Polygon([
            (basin_x, basin_y),
            (basin_x + basin_width, basin_y),
            (basin_x + basin_width, basin_y + basin_length),
            (basin_x, basin_y + basin_length),
            (basin_x, basin_y),
        ])
        
        eq_feature = {
            "type": "Feature",
            "geometry": mapping(poly),
            "properties": {
                "id": basin["id"],
                "type": "containment_basin",
                "equipment_type": basin["type"],
                "label": "Basin",
                "required_gallons": basin["required_gallons"],
                "area_sqft": basin["area_sqft"],
            }
        }
        features.append(eq_feature)
        
        # Basin label
        label_point = poly.centroid
        labels.append({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [label_point.x, label_point.y]},
            "properties": {
                "id": f"label_{basin['id']}",
                "type": "label",
                "text": "Basin",
                "equipment_type": "containment_basin",
                "anchor": "center",
            }
        })
    elif basin:
        # Place basin at bottom left if no control building
        dims = basin["suggested_dimensions_ft"]
        basin_width = min(dims["W"], 30)
        basin_length = min(dims["L"], 30)
        
        basin_x = minx - equipment_offset - basin_width
        basin_y = miny
        
        poly = Polygon([
            (basin_x, basin_y),
            (basin_x + basin_width, basin_y),
            (basin_x + basin_width, basin_y + basin_length),
            (basin_x, basin_y + basin_length),
            (basin_x, basin_y),
        ])
        
        eq_feature = {
            "type": "Feature",
            "geometry": mapping(poly),
            "properties": {
                "id": basin["id"],
                "type": "containment_basin",
                "equipment_type": basin["type"],
                "label": "Basin",
                "required_gallons": basin["required_gallons"],
                "area_sqft": basin["area_sqft"],
            }
        }
        features.append(eq_feature)
        
        label_point = poly.centroid
        labels.append({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [label_point.x, label_point.y]},
            "properties": {
                "id": f"label_{basin['id']}",
                "type": "label",
                "text": "Basin",
                "equipment_type": "containment_basin",
                "anchor": "center",
            }
        })
    
    # Place PCS units - Along the bottom of the battery field, inside the layout
    pcs_list = auxiliary_equipment.get("pcs", [])
    if pcs_list:
        pcs_spacing = 5.0  # Spacing between PCS units
        
        # Calculate total width needed
        total_pcs_width = sum(p["footprint"]["W"] for p in pcs_list) + pcs_spacing * (len(pcs_list) - 1)
        
        # Start from the left side, inside the cores area
        pcs_start_x = minx
        pcs_y = miny - equipment_offset  # Just below the cores
        
        pcs_x = pcs_start_x
        for i, pcs in enumerate(pcs_list):
            fp = pcs["footprint"]
            pcs_width = fp["W"]
            pcs_length = fp["L"]
            
            eq_feat, label_feat = create_equipment_feature(
                eq_id=pcs["id"],
                eq_type="pcs",
                equipment_name=pcs["type"],
                x=pcs_x, y=pcs_y - pcs_length,
                width=pcs_width, length=pcs_length,
                label_text=f"PCS{i+1}" if len(pcs_list) > 1 else "PCS"
            )
            features.append(eq_feat)
            labels.append(label_feat)
            pcs_x += pcs_width + pcs_spacing
    
    return features, labels


def generate_core_labels(features: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """
    Generate labels for battery container cores.
    Creates a single label for the entire battery block rather than individual containers.
    """
    labels = []
    
    # Get all core features
    core_features = [f for f in features if f.get("properties", {}).get("type") == "core"]
    
    if core_features:
        # Create union of all cores to get center point
        core_polys = [Polygon(f["geometry"]["coordinates"][0]) for f in core_features]
        cores_union = unary_union(core_polys)
        center = cores_union.centroid
        
        # Count containers
        num_containers = len(core_features)
        
        # Create a single label for the battery block
        labels.append({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [center.x, center.y]},
            "properties": {
                "id": "label_battery_block",
                "type": "label",
                "text": f"Battery Storage\n({num_containers} units)",
                "equipment_type": "core",
                "anchor": "center",
                "size": "large",
            }
        })
    
    # Add label for roads
    road_features = [f for f in features if f.get("properties", {}).get("type") == "roads"]
    if road_features:
        road_geom = shape(road_features[0]["geometry"])
        # Place road label near the entrance (bottom of the perimeter)
        bounds = road_geom.bounds
        road_label_x = (bounds[0] + bounds[2]) / 2
        road_label_y = bounds[1] + 5  # Near bottom edge
        
        labels.append({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [road_label_x, road_label_y]},
            "properties": {
                "id": "label_fire_lane",
                "type": "label",
                "text": "Fire Lane",
                "equipment_type": "roads",
                "anchor": "center",
            }
        })
    
    return labels


# Buildable area buffer constant
BUILDABLE_AREA_BUFFER_FT: float = 25.0  # Setback from buildable boundary




# ═══════════════════════════════════════════════════════════════════════════════
# MAIN LAYOUT GENERATION
# ═══════════════════════════════════════════════════════════════════════════════

def compute_layout_geojson_full(
    rows: int,
    cols: int,
    total_units: int,
    internal_road_width: float,
    perimeter_road_width: float,
    road_setback: float,
    turning_radius: float,
    fence_setback: float,
    rear_to_rear: float = DEFAULT_CONTAINER_REAR_TO_REAR_FT,
    side_to_side: float = DEFAULT_CONTAINER_SIDE_TO_SIDE_FT,
    block_dim: LW = SMART_STACK_CORE_4H_LW_FT,
    include_auxiliary: bool = False,
    total_mw: float = 0.0,
    total_mwh: float = 0.0,
) -> Dict[str, Any]:
    """
    Generate full GeoJSON layout **in local feet coordinates**:
      - Battery container cores
      - Internal fire access roads (with setback gaps)
      - Perimeter fire lane (20ft minimum per NFPA 855)
      - Fence line
      - Auxiliary equipment (if enabled): PCS, transformers, switchgear, control building

    Placement starts from TOP LEFT so leftover containers end up at the bottom.
    
    NFPA 855 Compliance:
      - Fire lane width: 20ft minimum (26ft for aerial access)
      - Max travel distance to fire lane: 150ft from any point
      - Container spacing: 10ft side-to-side, 6ft rear-to-rear minimum
    """
    if rows <= 0 or cols <= 0:
        raise ValueError("rows and cols must be positive integers")
    if total_units <= 0:
        raise ValueError("total_units must be positive")

    features = []
    
    # Ensure fire lane meets NFPA 855 minimum
    effective_perimeter_road = max(perimeter_road_width, FIRE_LANE_WIDTH_FT)
    effective_internal_road = max(internal_road_width, FIRE_LANE_WIDTH_FT)

    # --- Field (blocks + gaps) dimensions in feet ---
    n_gaps = rows - 1
    n_roads = n_gaps // 2
    n_rr = n_gaps - n_roads

    field_height = (
        rows * block_dim.L
        + n_rr * rear_to_rear
        + n_roads * (2 * road_setback + effective_internal_road)
    )
    field_width = cols * block_dim.W + (cols - 1) * side_to_side

    # --- Place cores and internal roads (local feet coords) ---
    y = field_height
    unit_count = 0

    for r in range(rows):
        if unit_count >= total_units:
            break

        row_bottom = y - block_dim.L
        x = 0.0
        for c in range(cols):
            if unit_count >= total_units:
                break

            poly = [
                (x, row_bottom),
                (x + block_dim.W, row_bottom),
                (x + block_dim.W, row_bottom + block_dim.L),
                (x, row_bottom + block_dim.L),
                (x, row_bottom),
            ]
            features.append({
                "type": "Feature",
                "geometry": {"type": "Polygon", "coordinates": [[list(p) for p in poly]]},
                "properties": {
                    "id": f"core_{r+1}_{c+1}",
                    "type": "core",
                    "row": r + 1,
                    "col": c + 1,
                    "unit_index": unit_count + 1,
                }
            })
            unit_count += 1
            x += block_dim.W + side_to_side

        # spacing to next row
        if r < rows - 1:
            if (r + 1) % 2 == 0:  # every 2 rows → internal road (setback, road, setback)
                y = row_bottom - road_setback
                road_bottom = y - effective_internal_road
                poly = [
                    (-road_setback, road_bottom),
                    (field_width + road_setback, road_bottom),
                    (field_width + road_setback, y),
                    (-road_setback, y),
                    (-road_setback, road_bottom),
                ]
                features.append({
                    "type": "Feature",
                    "geometry": {"type": "Polygon", "coordinates": [[list(p) for p in poly]]},
                    "properties": {
                        "id": f"internal_road_after_row_{r+1}",
                        "type": "internal_road",
                        "after_row": r + 1,
                        "width_ft": effective_internal_road,
                        "nfpa_compliant": effective_internal_road >= FIRE_LANE_WIDTH_FT,
                    }
                })
                y = road_bottom - road_setback
            else:
                y = row_bottom - rear_to_rear
        else:
            y = row_bottom

    # --- Perimeter road follows the actual cores (union + buffers) ---
    cores_union = unary_union([
        Polygon(f["geometry"]["coordinates"][0])
        for f in features
        if f["properties"]["type"] == "core"
    ])

    # Build perimeter fire lane ring around the cores footprint
    outer_buf = cores_union.buffer(road_setback + effective_perimeter_road, join_style=2, resolution=16)
    inner_buf = cores_union.buffer(road_setback, join_style=1, resolution=32)
    perimeter_donut = outer_buf.difference(inner_buf)

    # Union the perimeter ring with all internal strips into one road feature
    road_polys = [perimeter_donut]
    for f in features:
        if f["properties"]["type"] == "internal_road":
            road_polys.append(Polygon(f["geometry"]["coordinates"][0]))

    merged_roads = unary_union(road_polys)

    # Replace individual internal_road features with the merged network
    features = [f for f in features if f["properties"]["type"] != "internal_road"]
    features.append({
        "type": "Feature",
        "geometry": mapping(merged_roads),
        "properties": {
            "id": "roads_network",
            "type": "roads",
            "internal_road_width_ft": effective_internal_road,
            "perimeter_road_width_ft": effective_perimeter_road,
            "road_setback_ft": road_setback,
            "nfpa_855_compliant": effective_perimeter_road >= FIRE_LANE_WIDTH_FT,
            "fire_lane_min_width_ft": FIRE_LANE_WIDTH_FT,
        }
    })

    # Add fence line at given setback from the OUTER edge of the PERIMETER road
    fence_area = outer_buf.buffer(fence_setback, join_style=2, resolution=32)
    fence_boundary = fence_area.boundary

    # Ensure GeoJSON-compatible line geometry
    if fence_boundary.geom_type == "LinearRing":
        fence_boundary = LineString(fence_boundary.coords)

    features.append({
        "type": "Feature",
        "geometry": mapping(fence_boundary),
        "properties": {
            "id": "fence",
            "type": "fence",
            "fence_setback_ft": fence_setback,
        }
    })

    # --- Optional: Generate auxiliary equipment and labels ---
    auxiliary_equipment = None
    all_labels = []
    
    if include_auxiliary and total_units > 0:
        # Estimate MW/MWh if not provided
        if total_mw <= 0:
            # Rough estimate: assume 2.5MWh per container, 4H duration
            total_mwh = total_mwh if total_mwh > 0 else total_units * 2.5
            total_mw = total_mwh / 4.0
        
        auxiliary_equipment = calculate_auxiliary_equipment(
            total_mw=total_mw,
            total_mwh=total_mwh,
            num_containers=total_units
        )
        
        aux_features, aux_labels = generate_auxiliary_features(
            cores_union=cores_union,
            road_outer_boundary=outer_buf,
            auxiliary_equipment=auxiliary_equipment,
            field_width=field_width,
            field_height=field_height,
            perimeter_road_width=effective_perimeter_road,
            road_setback=road_setback,
        )
        features.extend(aux_features)
        all_labels.extend(aux_labels)
    
    # Generate labels for battery cores and roads
    core_labels = generate_core_labels(features)
    all_labels.extend(core_labels)
    
    # Add all labels to features
    features.extend(all_labels)

    # Calculate compliance metrics
    # Check max travel distance from any core to nearest road
    max_travel_distance = 0.0
    for f in features:
        if f["properties"]["type"] == "core":
            core_geom = Polygon(f["geometry"]["coordinates"][0])
            dist = core_geom.centroid.distance(merged_roads)
            max_travel_distance = max(max_travel_distance, dist)

    return {
        "type": "FeatureCollection",
        "features": features,
        "properties": {
            "rows": rows,
            "cols": cols,
            "total_units": unit_count,  # Actual placed units
            "total_units_requested": total_units,
            "field_width_ft": field_width,
            "field_height_ft": field_height,
            "units": "feet_local",
            # NFPA 855 Compliance Info
            "fire_code_compliance": {
                "nfpa_855_compliant": effective_perimeter_road >= FIRE_LANE_WIDTH_FT,
                "fire_lane_width_ft": effective_perimeter_road,
                "internal_road_width_ft": effective_internal_road,
                "max_travel_distance_ft": round(max_travel_distance, 1),
                "max_allowed_travel_ft": MAX_TRAVEL_DISTANCE_FT,
                "travel_distance_compliant": max_travel_distance <= MAX_TRAVEL_DISTANCE_FT,
            },
            # Spacing info
            "container_spacing": {
                "side_to_side_ft": side_to_side,
                "rear_to_rear_ft": rear_to_rear,
            },
            # Container dimensions
            "container_dimensions_ft": {
                "length": block_dim.L,
                "width": block_dim.W,
            },
            # Auxiliary equipment (if generated)
            "auxiliary_equipment": auxiliary_equipment,
        }
    }


# ---------- Reproject local-feet layout to real map (WGS84 lon/lat) ----------
def layout_feet_to_wgs84(
    fc_local: Dict[str, Any],
    origin_lon: float,
    origin_lat: float,
    epsg: int | None = None,
    force_simple: bool = True
) -> Dict[str, Any]:
    """
    Convert a FeatureCollection in *local feet coords* to WGS84 lon/lat,
    placing the (0,0) local origin at (origin_lon, origin_lat).

    Uses a simple equirectangular conversion aligned to lat/lon axes.
    """
    if force_simple:
        phi = math.radians(origin_lat)
        meters_per_deg_lat = 111132.92 - 559.82 * math.cos(2 * phi) + 1.175 * math.cos(4 * phi)
        meters_per_deg_lon = (111412.84 * math.cos(phi)
                              - 93.5 * math.cos(3 * phi)
                              + 0.118 * math.cos(5 * phi))

        def xyfeet_to_lonlat(pt):
            dx_m = pt[0] * FT_TO_M
            dy_m = pt[1] * FT_TO_M
            dlon = dx_m / meters_per_deg_lon
            dlat = dy_m / meters_per_deg_lat
            return [origin_lon + dlon, origin_lat + dlat]
    else:
        from pyproj import CRS, Transformer

        if epsg is None:
            zone = int((origin_lon + 180) // 6) + 1
            crs_proj = CRS.from_epsg(32600 + zone) if origin_lat >= 0 else CRS.from_epsg(32700 + zone)
        else:
            crs_proj = CRS.from_epsg(epsg)

        wgs84 = CRS.from_epsg(4326)
        to_proj = Transformer.from_crs(wgs84, crs_proj, always_xy=True)
        to_wgs = Transformer.from_crs(crs_proj, wgs84, always_xy=True)

        x0_m, y0_m = to_proj.transform(origin_lon, origin_lat)

        def xyfeet_to_lonlat(pt):
            x_m = x0_m + pt[0] * FT_TO_M
            y_m = y0_m + pt[1] * FT_TO_M
            lon, lat = to_wgs.transform(x_m, y_m)
            return [lon, lat]

    def transform_coords(coords):
        return [xyfeet_to_lonlat([x, y]) for x, y in coords]

    def transform_geom(geom):
        gtype = geom["type"]
        if gtype == "Point":
            # Transform single point coordinate
            coords = geom["coordinates"]
            return {
                "type": "Point",
                "coordinates": xyfeet_to_lonlat([coords[0], coords[1]])
            }
        elif gtype == "MultiPoint":
            # Transform multiple points
            return {
                "type": "MultiPoint",
                "coordinates": [xyfeet_to_lonlat([p[0], p[1]]) for p in geom["coordinates"]]
            }
        elif gtype == "Polygon":
            rings = geom["coordinates"]
            return {
                "type": "Polygon",
                "coordinates": [transform_coords(r) for r in rings]
            }
        elif gtype == "MultiPolygon":
            polys = geom["coordinates"]
            return {
                "type": "MultiPolygon",
                "coordinates": [[transform_coords(r) for r in poly] for poly in polys]
            }
        elif gtype == "LineString":
            return {
                "type": "LineString",
                "coordinates": transform_coords(geom["coordinates"])
            }
        elif gtype == "MultiLineString":
            return {
                "type": "MultiLineString",
                "coordinates": [transform_coords(line) for line in geom["coordinates"]]
            }
        else:
            return geom

    fc_out = {
        "type": "FeatureCollection",
        "features": [],
        "properties": {**(fc_local.get("properties") or {}), "crs": "EPSG:4326"}
    }

    for feat in fc_local["features"]:
        fc_out["features"].append({
            "type": "Feature",
            "geometry": transform_geom(feat["geometry"]),
            "properties": feat["properties"]
        })

    return fc_out


def compute_featurecollection_area(fc_wgs84: Dict[str, Any]) -> Dict[str, float]:
    """
    Compute the union area of all polygonal features in a FeatureCollection.
    Returns a dict: { "area_m2": float, "area_sqft": float, "area_acres": float }
    """
    try:
        polys = []
        for feat in (fc_wgs84.get("features") or []):
            geom = shape(feat.get("geometry"))
            if geom.geom_type in ("Polygon", "MultiPolygon"):
                polys.append(geom)
            elif geom.geom_type == "GeometryCollection":
                polys.extend([g for g in geom.geoms if g.geom_type in ("Polygon", "MultiPolygon")])

        if not polys:
            return {"area_m2": 0.0, "area_sqft": 0.0, "area_acres": 0.0}

        union_ll = unary_union(polys)
        union_proj = project_geom(union_ll, "EPSG:4326", "EPSG:3857")
        area_m2 = float(union_proj.area)
        area_sqft = area_m2 / (FT_TO_M ** 2)
        area_acres = area_sqft / 43560.0
        return {"area_m2": area_m2, "area_sqft": area_sqft, "area_acres": area_acres}
    except Exception:
        return {"area_m2": 0.0, "area_sqft": 0.0, "area_acres": 0.0}


def _to_geometry(obj: Dict[str, Any]) -> BaseGeometry:
    """
    Normalize incoming GeoJSON-like object to a shapely geometry.
    Supports Geometry, Feature, or FeatureCollection (unions features).
    """
    gtype = obj.get("type") if isinstance(obj, dict) else None
    if gtype == "FeatureCollection":
        features = obj.get("features") or []
        geoms: List[BaseGeometry] = []
        for f in features:
            geom_obj = f.get("geometry") if isinstance(f, dict) else None
            if geom_obj:
                try:
                    geoms.append(shape(geom_obj))
                except Exception:
                    continue
        return unary_union(geoms) if geoms else Polygon()
    if gtype == "Feature":
        return shape(obj.get("geometry"))
    return shape(obj)


def compute_parcel_orientation_deg(parcel_geojson: Dict[str, Any] | None) -> float:
    """
    Compute the dominant orientation angle of a parcel using the longest edge
    of its Minimum Rotated Rectangle (MRR). Returns degrees in [-90, 90].

    Inputs are expected in WGS84; the function reprojects to EPSG:3857 for
    stable measurements. Returns 0.0 on any error.
    """
    try:
        if not parcel_geojson:
            return 0.0

        # Build geometry in WGS84
        g_ll = _to_geometry(parcel_geojson)
        if g_ll.is_empty:
            return 0.0

        # Project to meters for robust angle computation
        g_m = project_geom(g_ll, "EPSG:4326", "EPSG:3857")
        if g_m.is_empty:
            return 0.0

        # Clean and simplify multiparts: use buffer(0) and prefer largest polygon
        try:
            g_m = g_m.buffer(0)
        except Exception:
            pass

        if g_m.geom_type in ("MultiPolygon", "GeometryCollection"):
            try:
                parts = [p for p in getattr(g_m, "geoms", []) if p.geom_type == "Polygon" and not p.is_empty]
                if not parts:
                    return 0.0
                g_m = max(parts, key=lambda p: p.area)
            except Exception:
                return 0.0
        elif g_m.geom_type != "Polygon":
            # Try convex hull if not a polygon
            try:
                hull = g_m.convex_hull
                if hull and not hull.is_empty and hull.geom_type == "Polygon":
                    g_m = hull
                else:
                    return 0.0
            except Exception:
                return 0.0

        # Compute minimum rotated rectangle
        try:
            mrr = g_m.minimum_rotated_rectangle
        except Exception:
            return 0.0

        if not mrr or mrr.is_empty or mrr.geom_type != "Polygon":
            return 0.0

        try:
            coords = list(mrr.exterior.coords)
        except Exception:
            return 0.0

        if not coords or len(coords) < 4:
            return 0.0

        # Iterate over unique edges, pick longest
        max_len = -1.0
        best_dx = 1.0
        best_dy = 0.0
        try:
            for i in range(min(4, len(coords) - 1)):
                x1, y1 = coords[i]
                x2, y2 = coords[i + 1]
                dx = float(x2) - float(x1)
                dy = float(y2) - float(y1)
                length = math.hypot(dx, dy)
                if length > max_len:
                    max_len = length
                    best_dx = dx
                    best_dy = dy
        except Exception:
            return 0.0

        if max_len <= 0.0:
            return 0.0

        # Convert to degrees, normalize to [-90, 90]
        try:
            theta = math.atan2(best_dy, best_dx)
            theta_deg = math.degrees(theta)
            if theta_deg > 90.0:
                theta_deg -= 180.0
            elif theta_deg < -90.0:
                theta_deg += 180.0
            return float(theta_deg)
        except Exception:
            return 0.0
    except Exception:
        return 0.0


def rotate_layout_fc_local(fc_local: Dict[str, Any], theta_deg: float) -> Dict[str, Any]:
    """
    Rotate an entire local-feet FeatureCollection by theta_deg around origin (0,0).
    Returns a new FeatureCollection with identical properties and rotated geometries.
    """
    try:
        if not fc_local or "features" not in fc_local:
            return fc_local

        from shapely.geometry import shape as _shp_shape
        from shapely.affinity import rotate as _shp_rotate

        rotated_features: List[Dict[str, Any]] = []
        for f in fc_local.get("features", []):
            geom = f.get("geometry")
            if not geom:
                rotated_features.append(f)
                continue
            try:
                g = _shp_shape(geom)
                g_rot = _shp_rotate(g, theta_deg, origin=(0.0, 0.0), use_radians=False)
                rotated_features.append({
                    "type": "Feature",
                    "geometry": mapping(g_rot),
                    "properties": f.get("properties", {}),
                })
            except Exception:
                rotated_features.append(f)

        return {
            "type": "FeatureCollection",
            "features": rotated_features,
            "properties": fc_local.get("properties", {}),
        }
    except Exception:
        return fc_local


def _translate_fc_local_ft(fc_local: Dict[str, Any], dx_ft: float, dy_ft: float) -> Dict[str, Any]:
    """
    Return a new FeatureCollection with all coordinates (in local feet) shifted by (dx_ft, dy_ft).
    """
    if not fc_local or "features" not in fc_local:
        return fc_local

    def shift_point(coord: List[float]) -> List[float]:
        if len(coord) >= 2 and isinstance(coord[0], (int, float)) and isinstance(coord[1], (int, float)):
            return [coord[0] + dx_ft, coord[1] + dy_ft] + list(coord[2:])
        return coord

    def shift_ring(ring: List[List[float]]) -> List[List[float]]:
        return [shift_point(p) for p in ring]

    def transform_geom(geom: Dict[str, Any]) -> Dict[str, Any]:
        gtype = geom.get("type")
        if not gtype:
            return geom
        if gtype == "Point":
            return {"type": "Point", "coordinates": shift_point(geom["coordinates"])}
        if gtype == "MultiPoint":
            return {"type": "MultiPoint", "coordinates": [shift_point(p) for p in geom["coordinates"]]}
        if gtype == "LineString":
            return {"type": "LineString", "coordinates": [shift_point(p) for p in geom["coordinates"]]}
        if gtype == "MultiLineString":
            return {"type": "MultiLineString", "coordinates": [[shift_point(p) for p in line] for line in geom["coordinates"]]}
        if gtype == "Polygon":
            return {"type": "Polygon", "coordinates": [shift_ring(r) for r in geom["coordinates"]]}
        if gtype == "MultiPolygon":
            return {"type": "MultiPolygon", "coordinates": [[shift_ring(r) for r in poly] for poly in geom["coordinates"]]}
        return geom

    return {
        "type": "FeatureCollection",
        "features": [
            {"type": "Feature", "geometry": transform_geom(f.get("geometry", {})), "properties": f.get("properties", {})}
            for f in fc_local["features"]
        ],
        "properties": dict(fc_local.get("properties") or {}),
    }


def generate_layout_manual(payload: Dict[str, Any]) -> Dict[str, Any]:
    """
    Generate a BESS layout and place it centered at the anchor point, without running
    placement optimization. Used for "Place Manually" so the user can move/rotate afterward.

    Uses the same params as generate_layout; buildable/parcel are optional (used only for
    parcel orientation). Returns GeoJSON FeatureCollection in WGS84.
    """
    boundary_obj = payload.get("buildable") or payload.get("boundary")
    parcel_boundary_obj = payload.get("parcelBoundary") or payload.get("parcel_boundary")
    params = payload.get("params", {}) or {}
    anchor = payload.get("anchor") or {}

    try:
        origin_lon = float(anchor.get("lng"))
        origin_lat = float(anchor.get("lat"))
    except (TypeError, ValueError):
        raise ValueError("anchor must contain lng and lat for manual placement")

    parcel_orientation_deg = 0.0
    if parcel_boundary_obj:
        try:
            parcel_orientation_deg = compute_parcel_orientation_deg(parcel_boundary_obj)
        except Exception:
            pass
    elif boundary_obj:
        try:
            parcel_orientation_deg = compute_parcel_orientation_deg(boundary_obj)
        except Exception:
            pass

    grid = params.get("grid", {}) or {}
    rows = int(grid.get("rows", 5))
    cols = int(grid.get("cols", 4))
    container_count_val = params.get("containerCount", params.get("numContainers"))
    try:
        total_units = int(container_count_val) if container_count_val is not None else rows * cols
    except Exception:
        total_units = rows * cols

    general_ft = params.get("generalSetbacksFt", {}) or {}
    roadway_ft = params.get("roadwayFt", {}) or {}
    road_setback_ft = float(general_ft.get("batteryToRoadEdge", 10.0))
    fence_setback_ft = float(general_ft.get("roadToFence", general_ft.get("batteryToFence", 10.0)))
    internal_road_width_ft = max(
        float(roadway_ft.get("internalRoadWidth", roadway_ft.get("mainAccessRoadWidth", FIRE_LANE_WIDTH_FT))),
        FIRE_LANE_WIDTH_FT
    )
    perimeter_road_width_ft = max(
        float(roadway_ft.get("mainAccessRoadWidth", FIRE_LANE_WIDTH_FT)),
        FIRE_LANE_WIDTH_FT
    )
    turning_radius_ft = 42.0

    manufacturer = params.get("manufacturer")
    model = params.get("model")
    smart_stack_config = params.get("smartStackConfig", "4H")
    block_dim = get_manufacturer_footprint(manufacturer=manufacturer, model=model, configuration=smart_stack_config)
    try:
        unit_dims_mm = params.get("unitDimensionsMm") or {}
        w_mm = float(unit_dims_mm.get("width_mm")) if unit_dims_mm.get("width_mm") is not None else None
        d_mm = float(unit_dims_mm.get("depth_mm")) if unit_dims_mm.get("depth_mm") is not None else None
        if w_mm and d_mm and w_mm > 0 and d_mm > 0:
            w_ft = w_mm / 304.8
            d_ft = d_mm / 304.8
            block_dim = LW(L=d_ft, W=w_ft)
    except Exception:
        pass

    side_to_side = float(params.get("sideToSideFt", DEFAULT_CONTAINER_SIDE_TO_SIDE_FT))
    rear_to_rear = float(params.get("rearToRearFt", DEFAULT_CONTAINER_REAR_TO_REAR_FT))
    include_auxiliary = bool(params.get("includeAuxiliary", False))
    total_mw = float(params.get("totalMW", params.get("energyRequirementMW", 0)) or 0)
    total_mwh = float(params.get("totalMWh", params.get("energyBackupMWh", 0)) or 0)

    fc_local = compute_layout_geojson_full(
        rows=rows,
        cols=cols,
        total_units=total_units,
        internal_road_width=internal_road_width_ft,
        perimeter_road_width=perimeter_road_width_ft,
        road_setback=road_setback_ft,
        turning_radius=turning_radius_ft,
        fence_setback=fence_setback_ft,
        side_to_side=side_to_side,
        rear_to_rear=rear_to_rear,
        block_dim=block_dim,
        include_auxiliary=include_auxiliary,
        total_mw=total_mw,
        total_mwh=total_mwh,
    )

    fc_local = rotate_layout_fc_local(fc_local, parcel_orientation_deg)

    from shapely.geometry import shape as shp_shape

    def fc_union_local_feet(fc: Dict[str, Any]) -> BaseGeometry:
        geoms = []
        for f in fc["features"]:
            geom = f.get("geometry")
            if not geom or geom.get("type") == "Point":
                continue
            try:
                geoms.append(shp_shape(geom))
            except Exception:
                continue
        return unary_union(geoms) if geoms else Polygon()

    union_ft = fc_union_local_feet(fc_local)
    minx_ft, miny_ft, maxx_ft, maxy_ft = union_ft.bounds
    cx_ft = (minx_ft + maxx_ft) / 2.0
    cy_ft = (miny_ft + maxy_ft) / 2.0
    fc_centered = _translate_fc_local_ft(fc_local, -cx_ft, -cy_ft)

    crs_proj = CRS.from_epsg(3857)
    fc_wgs84 = layout_feet_to_wgs84(
        fc_centered,
        origin_lon=origin_lon,
        origin_lat=origin_lat,
        epsg=int(crs_proj.to_epsg() or 4326),
        force_simple=False,
    )

    area = compute_featurecollection_area(fc_wgs84)
    unit_dims_mm = params.get("unitDimensionsMm") or {}
    fc_wgs84["properties"] = {
        **fc_wgs84.get("properties", {}),
        **area,
        "total_units": total_units,
        "orientation": "landscape",
        "manufacturer": manufacturer,
        "model": model,
        "configuration": smart_stack_config,
        "parcel_boundary": parcel_boundary_obj,
        "parcel_orientation_deg": round(float(parcel_orientation_deg), 3),
        "unit_dimensions_mm": {
            "width_mm": unit_dims_mm.get("width_mm"),
            "depth_mm": unit_dims_mm.get("depth_mm"),
            "height_mm": unit_dims_mm.get("height_mm"),
        },
        "unit_dimensions_ft": {"length": block_dim.L, "width": block_dim.W},
        "layout_parameters": {
            "rows": rows,
            "cols": cols,
            "side_to_side_ft": side_to_side,
            "rear_to_rear_ft": rear_to_rear,
            "internal_road_width_ft": internal_road_width_ft,
            "perimeter_road_width_ft": perimeter_road_width_ft,
            "road_setback_ft": road_setback_ft,
            "fence_setback_ft": fence_setback_ft,
        },
        "manual_placement": True,
    }
    return fc_wgs84


def generate_layout(payload: Dict[str, Any]) -> Dict[str, Any]:
    """
    Generate a complete BESS layout from input parameters.
    
    This is the main entry point for layout generation, supporting:
    - Multiple manufacturer configurations
    - NFPA 855 compliant fire lanes and spacing
    - Optional auxiliary equipment generation
    - Automatic orientation optimization (landscape/portrait)
    
    Args:
        payload: Dict containing:
            - buildable: GeoJSON geometry of buildable area
            - anchor: {lat, lng} for preferred placement location
            - params: Layout parameters including:
                - grid: {rows, cols}
                - manufacturer: Manufacturer name
                - model: Model name
                - smartStackConfig: Configuration (2H, 4H, etc.)
                - numContainers: Total container count
                - generalSetbacksFt: {batteryToRoadEdge, roadToFence}
                - roadwayFt: {internalRoadWidth, mainAccessRoadWidth}
                - unitDimensionsMm: {width_mm, depth_mm, height_mm}
                - includeAuxiliary: Whether to include PCS/transformers
                - totalMW: System power capacity
                - totalMWh: System energy capacity
    
    Returns:
        GeoJSON FeatureCollection with layout features in WGS84 coordinates
    """
    boundary_obj = payload.get("buildable") or payload.get("boundary")
    # Optional parcel boundary from frontend (GeoJSON Feature or None)
    parcel_boundary_obj = payload.get("parcelBoundary") or payload.get("parcel_boundary")

    # Compute parcel orientation (degrees) for downstream use/logging
    parcel_orientation_deg = 0.0
    try:
        if parcel_boundary_obj:
            parcel_orientation_deg = compute_parcel_orientation_deg(parcel_boundary_obj)
        else:
            # Fallback to overall boundary
            parcel_orientation_deg = compute_parcel_orientation_deg(boundary_obj)
    except Exception:
        parcel_orientation_deg = 0.0
    if not boundary_obj:
        return {"type": "FeatureCollection", "features": [], "properties": {"error": "MISSING_BUILDABLE"}}

    boundary = _to_geometry(boundary_obj)
    params = payload.get("params", {}) or {}
    anchor = payload.get("anchor") or {}

    # --- Parse user-provided parameters ---
    grid = params.get("grid", {}) or {}
    rows = int(grid.get("rows", 5))
    cols = int(grid.get("cols", 4))

    # Container count
    container_count_val = params.get("containerCount", params.get("numContainers"))
    try:
        total_units = int(container_count_val) if container_count_val is not None else rows * cols
    except Exception:
        total_units = rows * cols

    general_ft = params.get("generalSetbacksFt", {}) or {}
    roadway_ft = params.get("roadwayFt", {}) or {}

    # Map UI fields to layout inputs (all in feet)
    road_setback_ft = float(general_ft.get("batteryToRoadEdge", 10.0))
    fence_setback_ft = float(general_ft.get("roadToFence", general_ft.get("batteryToFence", 10.0)))
    
    # Ensure fire lane compliance
    internal_road_width_ft = max(
        float(roadway_ft.get("internalRoadWidth", roadway_ft.get("mainAccessRoadWidth", FIRE_LANE_WIDTH_FT))),
        FIRE_LANE_WIDTH_FT
    )
    perimeter_road_width_ft = max(
        float(roadway_ft.get("mainAccessRoadWidth", FIRE_LANE_WIDTH_FT)),
        FIRE_LANE_WIDTH_FT
    )
    
    turning_radius_ft = 42.0  # Default if not provided

    # Get manufacturer/model specific dimensions
    manufacturer = params.get("manufacturer")
    model = params.get("model")
    smart_stack_config = params.get("smartStackConfig", "4H")
    
    block_dim = get_manufacturer_footprint(
        manufacturer=manufacturer,
        model=model,
        configuration=smart_stack_config
    )

    # Override block footprint with provided unit dimensions (mm -> ft)
    try:
        unit_dims_mm = params.get("unitDimensionsMm") or {}
        w_mm = float(unit_dims_mm.get("width_mm")) if unit_dims_mm.get("width_mm") is not None else None
        d_mm = float(unit_dims_mm.get("depth_mm")) if unit_dims_mm.get("depth_mm") is not None else None
        if w_mm and d_mm and w_mm > 0 and d_mm > 0:
            w_ft = w_mm / 304.8
            d_ft = d_mm / 304.8
            block_dim = LW(L=d_ft, W=w_ft)
    except Exception:
        pass

    # Container spacing (NFPA 855 compliant defaults)
    side_to_side = float(params.get("sideToSideFt", DEFAULT_CONTAINER_SIDE_TO_SIDE_FT))
    rear_to_rear = float(params.get("rearToRearFt", DEFAULT_CONTAINER_REAR_TO_REAR_FT))

    # Auxiliary equipment options
    include_auxiliary = bool(params.get("includeAuxiliary", False))
    total_mw = float(params.get("totalMW", params.get("energyRequirementMW", 0)) or 0)
    total_mwh = float(params.get("totalMWh", params.get("energyBackupMWh", 0)) or 0)

    # --- Build layout in local feet (landscape and portrait variants) ---
    fc_local_feet_landscape = compute_layout_geojson_full(
        rows=rows,
        cols=cols,
        total_units=total_units,
        internal_road_width=internal_road_width_ft,
        perimeter_road_width=perimeter_road_width_ft,
        road_setback=road_setback_ft,
        turning_radius=turning_radius_ft,
        fence_setback=fence_setback_ft,
        side_to_side=side_to_side,
        rear_to_rear=rear_to_rear,
        block_dim=block_dim,
        include_auxiliary=include_auxiliary,
        total_mw=total_mw,
        total_mwh=total_mwh,
    )
    
    # Portrait: swap L and W of the block
    block_dim_portrait = LW(block_dim.W, block_dim.L)
    fc_local_feet_portrait = compute_layout_geojson_full(
        rows=rows,
        cols=cols,
        total_units=total_units,
        internal_road_width=internal_road_width_ft,
        perimeter_road_width=perimeter_road_width_ft,
        road_setback=road_setback_ft,
        turning_radius=turning_radius_ft,
        fence_setback=fence_setback_ft,
        side_to_side=side_to_side,
        rear_to_rear=rear_to_rear,
        block_dim=block_dim_portrait,
        include_auxiliary=include_auxiliary,
        total_mw=total_mw,
        total_mwh=total_mwh,
    )

    # --- Choose an anchor: use provided lat/lng, else SW corner of bbox ---
    minx, miny, maxx, maxy = boundary.bounds
    origin_lon = float(anchor.get("lng", minx))
    origin_lat = float(anchor.get("lat", miny))

    # --- Compute placement inside buildable polygon near anchor ---
    crs_proj = CRS.from_epsg(3857)
    wgs84 = CRS.from_epsg(4326)
    to_proj = Transformer.from_crs(wgs84, crs_proj, always_xy=True)
    to_wgs = Transformer.from_crs(crs_proj, wgs84, always_xy=True)

    buildable_proj = project_geom(boundary, "EPSG:4326", "EPSG:3857")
    
    # Apply buffer (inset) from buildable boundary to ensure layout doesn't touch edges
    # Buffer in meters (BUILDABLE_AREA_BUFFER_FT converted to meters)
    buildable_buffer_m = BUILDABLE_AREA_BUFFER_FT * FT_TO_M
    buildable_proj_buffered = buildable_proj.buffer(-buildable_buffer_m)  # Negative = inset
    
    # If the buffered area is too small or invalid, use original with smaller buffer
    if buildable_proj_buffered.is_empty or not buildable_proj_buffered.is_valid:
        buildable_proj_buffered = buildable_proj.buffer(-5.0)  # Try 5m inset
        if buildable_proj_buffered.is_empty or not buildable_proj_buffered.is_valid:
            buildable_proj_buffered = buildable_proj  # Fall back to original

    buildable_prep = prep(buildable_proj_buffered)

    x_anchor, y_anchor = to_proj.transform(origin_lon, origin_lat)

    from shapely.affinity import scale as shp_scale
    from shapely.geometry import shape as shp_shape

    def fc_union_local_feet(fc: Dict[str, Any]):
        geoms = []
        for f in fc["features"]:
            geom = f.get("geometry")
            if not geom:
                continue
            # Skip labels (Point features) from union
            if geom.get("type") == "Point":
                continue
            try:
                geoms.append(shp_shape(geom))
            except Exception:
                continue
        return unary_union(geoms) if geoms else Polygon()

    def to_meters(geom_ft):
        return shp_scale(geom_ft, xfact=FT_TO_M, yfact=FT_TO_M, origin=(0.0, 0.0))

    from shapely.affinity import translate as shp_translate

    def search_best(layout_union_m):
        minx_m, miny_m, maxx_m, maxy_m = layout_union_m.bounds

        def translate_to(cx: float, cy: float):
            xoff = cx - minx_m
            yoff = cy - miny_m
            return shp_translate(layout_union_m, xoff=xoff, yoff=yoff)

        best = {"cand": None, "dist2": float("inf"), "minx": minx_m, "miny": miny_m}
        max_radius = 500.0
        step = 20.0
        from math import ceil
        N = int(ceil(max_radius / step))
        for ix in range(-N, N + 1):
            for iy in range(-N, N + 1):
                cx = x_anchor + ix * step
                cy = y_anchor + iy * step
                placed = translate_to(cx, cy)
                # Require strict containment within the inset buildable area
                if buildable_prep.covers(placed.buffer(0.0)):
                    d2 = (cx - x_anchor) ** 2 + (cy - y_anchor) ** 2
                    if d2 < best["dist2"]:
                        best = {"cand": (cx, cy), "dist2": d2, "minx": minx_m, "miny": miny_m}
        return best

    # Rotate both orientations by parcel angle (if any)
    rot_land = rotate_layout_fc_local(fc_local_feet_landscape, parcel_orientation_deg)
    rot_port = rotate_layout_fc_local(fc_local_feet_portrait, parcel_orientation_deg)

    # Evaluate both orientations
    layout_union_m_land = to_meters(fc_union_local_feet(rot_land))
    layout_union_m_port = to_meters(fc_union_local_feet(rot_port))

    best_land = search_best(layout_union_m_land)
    best_port = search_best(layout_union_m_port)

    chosen = None
    chosen_fc_local = None
    chosen_orientation = None
    if best_land["cand"] is not None and best_port["cand"] is not None:
        chosen = best_land if best_land["dist2"] <= best_port["dist2"] else best_port
        chosen_fc_local = rot_land if chosen is best_land else rot_port
        chosen_orientation = "landscape" if chosen is best_land else "portrait"
    elif best_land["cand"] is not None:
        chosen = best_land
        chosen_fc_local = rot_land
        chosen_orientation = "landscape"
    elif best_port["cand"] is not None:
        chosen = best_port
        chosen_fc_local = rot_port
        chosen_orientation = "portrait"
    else:
        return {"type": "FeatureCollection", "features": [], "properties": {"error": "NO_PLACEMENT_REGION"}}

    # Compute origin for chosen placement and convert to WGS84
    cx, cy = chosen["cand"]
    minx_m, miny_m = chosen["minx"], chosen["miny"]
    x0_m = cx - minx_m
    y0_m = cy - miny_m

    origin_lon, origin_lat = to_wgs.transform(x0_m, y0_m)
    fc_wgs84 = layout_feet_to_wgs84(
        chosen_fc_local, 
        origin_lon=origin_lon, 
        origin_lat=origin_lat, 
        epsg=int(crs_proj.to_epsg() or 4326), 
        force_simple=False
    )

    placed_fc = fc_wgs84

    # Compute area metrics
    area = compute_featurecollection_area(placed_fc)
    
    # Build comprehensive metadata
    unit_dims_mm = params.get("unitDimensionsMm") or {}
    placed_fc["properties"] = {
        **placed_fc.get("properties", {}),
        **area,
        "total_units": total_units,
        "orientation": chosen_orientation,
        "manufacturer": manufacturer,
        "model": model,
        "configuration": smart_stack_config,
        # Echo back parcel boundary for downstream processing (if provided)
        "parcel_boundary": parcel_boundary_obj,
        "parcel_orientation_deg": round(float(parcel_orientation_deg), 3),
        "unit_dimensions_mm": {
            "width_mm": unit_dims_mm.get("width_mm"),
            "depth_mm": unit_dims_mm.get("depth_mm"),
            "height_mm": unit_dims_mm.get("height_mm"),
        },
        "unit_dimensions_ft": {
            "length": block_dim.L,
            "width": block_dim.W,
        },
        "layout_parameters": {
            "rows": rows,
            "cols": cols,
            "side_to_side_ft": side_to_side,
            "rear_to_rear_ft": rear_to_rear,
            "internal_road_width_ft": internal_road_width_ft,
            "perimeter_road_width_ft": perimeter_road_width_ft,
            "road_setback_ft": road_setback_ft,
            "fence_setback_ft": fence_setback_ft,
        },
    }

    return placed_fc


# ═══════════════════════════════════════════════════════════════════════════════
# PUBLIC API
# ═══════════════════════════════════════════════════════════════════════════════

__all__ = [
    "LW",
    "BESS_MANUFACTURER_SPECS",
    "DEFAULT_CONTAINER_SIDE_TO_SIDE_FT",
    "DEFAULT_CONTAINER_REAR_TO_REAR_FT",
    "FIRE_LANE_WIDTH_FT",
    "get_manufacturer_footprint",
    "calculate_auxiliary_equipment",
    "compute_layout_geojson_full",
    "layout_feet_to_wgs84",
    "compute_featurecollection_area",
    "generate_layout",
    "generate_layout_manual",
]
