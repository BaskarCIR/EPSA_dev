from typing import Any, Dict, List, Optional
from fastapi import APIRouter, HTTPException, Depends
from pydantic import BaseModel
from shapely.geometry import shape as shapely_shape
from shapely.ops import unary_union

from app.api.v1.bess_point_identification import find_bess_point_lat_lng
from app.api.v1.bess_layout import generate_layout as generate_layout_fc
from app.api.v1.bess_layout import generate_layout_manual as generate_layout_manual_fc
from app.services import bess_layout_store
from app.api.dependencies import get_current_user
from app.services.storage_access import require_project_access_sync
import time


router = APIRouter()


class BuildableAreaRequest(BaseModel):
    geometry: Dict[str, Any]


def _extract_buildable_geometry(geojson: Dict[str, Any]):
    if not geojson or not isinstance(geojson, dict):
        raise ValueError("Invalid geometry payload")

    gtype = geojson.get("type")

    if gtype == "FeatureCollection":
        features: List[Dict[str, Any]] = geojson.get("features", [])
        if not features:
            raise ValueError("FeatureCollection has no features")
        geoms = []
        for f in features:
            geom_obj = f.get("geometry")
            if geom_obj:
                geoms.append(shapely_shape(geom_obj))
        if not geoms:
            raise ValueError("No valid feature geometries found")
        return unary_union(geoms)

    if gtype == "Feature":
        geom_obj = geojson.get("geometry")
        if not geom_obj:
            raise ValueError("Feature is missing geometry")
        return shapely_shape(geom_obj)

    # Assume a raw GeoJSON geometry
    return shapely_shape(geojson)


@router.post("/layout/point")
def compute_bess_layout_point(payload: BuildableAreaRequest, current_user=Depends(get_current_user)) -> Dict[str, float]:
    try:
        buildable_geom = _extract_buildable_geometry(payload.geometry)
        if buildable_geom is None or buildable_geom.is_empty:
            raise HTTPException(status_code=400, detail="Empty or invalid buildable geometry")

        wkb_hex = buildable_geom.wkb_hex
        result = find_bess_point_lat_lng(wkb_hex)
        return result  # { lat, lng }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Failed to compute BESS layout point: {e}")


class BessLayoutParams(BaseModel):
    buildable: Optional[Dict[str, Any]] = None
    anchor: Optional[Dict[str, float]] = None  # { lat, lng }
    parcelBoundary: Optional[Dict[str, Any]] = None  # optional parcel for orientation
    params: Optional[Dict[str, Any]] = None
    # Optional: allow caller to associate with a project for report streaming
    project_id: Optional[str] = None


@router.post("/layout/manual")
def compute_bess_layout_manual(payload: BessLayoutParams, current_user=Depends(get_current_user)) -> Dict[str, Any]:
    """
    Generate a BESS layout placed centered at the anchor point, without placement
    optimization. For "Place Manually" workflow: user can then move/rotate on the map.
    If anchor is not provided, it is computed from buildable (same as Generate Layout).
    Requires params; buildable (and optionally anchor) for placement.
    """
    if payload.project_id:
        require_project_access_sync(current_user, payload.project_id)
    try:
        if payload.params is None:
            raise HTTPException(
                status_code=400,
                detail="params are required for manual placement"
            )
        anchor = payload.anchor
        if not anchor or not isinstance(anchor.get("lat"), (int, float)) or not isinstance(anchor.get("lng"), (int, float)):
            if not payload.buildable:
                raise HTTPException(
                    status_code=400,
                    detail="buildable or anchor is required for manual placement"
                )
            try:
                buildable_geom = _extract_buildable_geometry(payload.buildable)
                if buildable_geom is None or buildable_geom.is_empty:
                    raise HTTPException(status_code=400, detail="Empty or invalid buildable geometry")
                anchor = find_bess_point_lat_lng(buildable_geom.wkb_hex)
            except HTTPException:
                raise
            except Exception as e:
                raise HTTPException(
                    status_code=400,
                    detail=f"Could not compute BESS point from buildable area: {e}"
                ) from e
        fc = generate_layout_manual_fc({
            "buildable": payload.buildable,
            "anchor": anchor,
            "parcelBoundary": payload.parcelBoundary,
            "params": payload.params,
        })
        if not fc or fc.get("type") != "FeatureCollection":
            raise HTTPException(status_code=500, detail="Layout generation failed")

        # Optionally cache (same as full layout) for report inclusion
        try:
            if payload.project_id and fc.get("features"):
                p = payload.params or {}
                grid = p.get("grid") or {}
                unit_dims = p.get("unitDimensionsMm") or {}
                general_setbacks = p.get("generalSetbacksFt") or {}
                roadway = p.get("roadwayFt") or {}
                normalized = {
                    "layout_geojson": fc,
                    "layout": {"rows": int(grid.get("rows") or 0), "cols": int(grid.get("cols") or 0)},
                    "manufacturer": p.get("manufacturer"),
                    "model": p.get("model"),
                    "configuration": p.get("smartStackConfig"),
                    "energy_per_container_mwh": p.get("energyPerContainerMWh"),
                    "energy_requirement_mw": p.get("energyRequirementMW"),
                    "energy_buffer_pct": p.get("energyBufferPct"),
                    "round_trip_efficiency_pct": p.get("roundTripEfficiencyPct"),
                    "energy_backup_mwh": p.get("energyBackupMWh"),
                    "num_containers": p.get("numContainers"),
                    "unit_dimensions_mm": {k: unit_dims.get(k) for k in ("width_mm", "depth_mm", "height_mm")},
                    "params": {
                        "batteryToRoadEdgeFt": general_setbacks.get("batteryToRoadEdge"),
                        "roadToFenceFt": general_setbacks.get("roadToFence"),
                        "internalRoadWidthFt": roadway.get("internalRoadWidth"),
                        "mainAccessRoadWidthFt": roadway.get("mainAccessRoadWidth"),
                    },
                    "saved_at": time.time(),
                }
                bess_layout_store.save_layout(payload.project_id, normalized)
        except Exception:
            pass
        return fc
    except HTTPException:
        raise
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Failed to generate manual BESS layout: {e}")


@router.post("/layout")
def compute_bess_layout(payload: BessLayoutParams, current_user=Depends(get_current_user)) -> Dict[str, Any]:
    if payload.project_id:
        require_project_access_sync(current_user, payload.project_id)
    try:
        # Handle "skip" payload: when frontend sends null/empty buildable + params
        if not payload.buildable:
            # If a project_id is provided, persist a normalized "no data" entry to cache
            if payload.project_id:
                try:
                    normalized = {
                        "layout_geojson": None,
                        "layout": {"rows": 0, "cols": 0},
                        "manufacturer": None,
                        "model": None,
                        "configuration": None,
                        "energy_per_container_mwh": None,
                        "energy_requirement_mw": None,
                        "energy_buffer_pct": None,
                        "round_trip_efficiency_pct": None,
                        "energy_backup_mwh": None,
                        "num_containers": None,
                        "unit_dimensions_mm": {"width_mm": None, "depth_mm": None, "height_mm": None},
                        "params": {
                            "batteryToRoadEdgeFt": None,
                            "roadToFenceFt": None,
                            "internalRoadWidthFt": None,
                            "mainAccessRoadWidthFt": None,
                        },
                        "saved_at": time.time(),
                        "available": False,
                        "skipped": True,
                        "message": "BESS layout was skipped by user."
                    }
                    bess_layout_store.save_layout(payload.project_id, normalized)
                except Exception:
                    # Ignore cache errors; still return success so UI can proceed
                    pass
                return {"status": "ok", "skipped": True}
            # No project_id → treat as bad request
            raise HTTPException(status_code=400, detail="Empty or invalid buildable geometry")

        buildable_geom = _extract_buildable_geometry(payload.buildable)
        if buildable_geom is None or buildable_geom.is_empty:
            raise HTTPException(status_code=400, detail="Empty or invalid buildable geometry")
        anchor = payload.anchor
        if not anchor or not isinstance(anchor.get("lat"), (int, float)) or not isinstance(anchor.get("lng"), (int, float)):
            try:
                anchor = find_bess_point_lat_lng(buildable_geom.wkb_hex)
            except Exception as e:
                raise HTTPException(
                    status_code=400,
                    detail=f"Could not compute BESS point from buildable area: {e}"
                ) from e
        fc = generate_layout_fc({
            "buildable": payload.buildable,
            "anchor": anchor,
            "parcelBoundary": payload.parcelBoundary,
            "params": payload.params or {},
        })

        # Optionally cache a normalized battery sizing payload for inclusion in full-report stream
        try:
            if payload.project_id:
                p = payload.params or {}
                grid = (p.get("grid") or {})
                unit_dims = (p.get("unitDimensionsMm") or {})
                general_setbacks = (p.get("generalSetbacksFt") or {})
                roadway = (p.get("roadwayFt") or {})

                normalized = {
                    "layout_geojson": fc,
                    "layout": {
                        "rows": int(grid.get("rows") or 0),
                        "cols": int(grid.get("cols") or 0),
                    },
                    "manufacturer": p.get("manufacturer"),
                    "model": p.get("model"),
                    "configuration": p.get("smartStackConfig"),
                    "energy_per_container_mwh": p.get("energyPerContainerMWh"),
                    "energy_requirement_mw": p.get("energyRequirementMW"),
                    "energy_buffer_pct": p.get("energyBufferPct"),
                    "round_trip_efficiency_pct": p.get("roundTripEfficiencyPct"),
                    "energy_backup_mwh": p.get("energyBackupMWh"),
                    "num_containers": p.get("numContainers"),
                    "unit_dimensions_mm": {
                        "width_mm": unit_dims.get("width_mm"),
                        "depth_mm": unit_dims.get("depth_mm"),
                        "height_mm": unit_dims.get("height_mm"),
                    },
                    "params": {
                        "batteryToRoadEdgeFt": general_setbacks.get("batteryToRoadEdge"),
                        "roadToFenceFt": general_setbacks.get("roadToFence"),
                        "internalRoadWidthFt": roadway.get("internalRoadWidth"),
                        "mainAccessRoadWidthFt": roadway.get("mainAccessRoadWidth"),
                    },
                    "saved_at": time.time(),
                }
                # Cache (24 h) and persist to project storage
                bess_layout_store.save_layout(payload.project_id, normalized)
        except Exception:
            # Never fail layout generation due to caching issues
            pass

        return fc
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Failed to compute BESS layout: {e}")


@router.get("/layout/{project_id}")
def get_bess_layout(project_id: str, current_user=Depends(get_current_user)) -> Dict[str, Any]:
    """
    Return the latest BESS sizing/layout saved by POST /layout.
    When no data or a skip was recorded, return a clear available=False payload.
    """
    require_project_access_sync(current_user, project_id)
    try:
        data = bess_layout_store.load_layout(project_id)
        if not data:
            return {
                "available": False,
                "message": "No BESS layout has been generated for this project."
            }
        # If a normalized payload was stored (including skipped case), pass it through
        # and add 'available' flag if missing for backward compatibility.
        if "available" not in data:
            data = {"available": True, **data}
        return data
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to retrieve BESS layout: {e}")


class SaveBessLayoutPayload(BaseModel):
    project_id: str
    layout_geojson: Dict[str, Any]
    # Optional normalized fields to update alongside geometry
    layout: Optional[Dict[str, Any]] = None  # { rows, cols }
    manufacturer: Optional[str] = None
    model: Optional[str] = None
    configuration: Optional[str] = None
    energy_per_container_mwh: Optional[float] = None
    energy_requirement_mw: Optional[float] = None
    energy_buffer_pct: Optional[float] = None
    round_trip_efficiency_pct: Optional[float] = None
    energy_backup_mwh: Optional[float] = None
    num_containers: Optional[int] = None
    unit_dimensions_mm: Optional[Dict[str, Any]] = None
    params: Optional[Dict[str, Any]] = None  # { batteryToRoadEdgeFt, roadToFenceFt, internalRoadWidthFt, mainAccessRoadWidthFt, ... }


@router.post("/layout/save")
def save_bess_layout(payload: SaveBessLayoutPayload, current_user=Depends(get_current_user)) -> Dict[str, Any]:
    """
    Save (or update) the edited BESS layout FeatureCollection for a given project.
    Merges into the normalized cache object used by GET /bess/layout/{project_id}.
    """
    require_project_access_sync(current_user, payload.project_id)
    try:
        if not payload.layout_geojson or not isinstance(payload.layout_geojson, dict):
            raise HTTPException(status_code=400, detail="Invalid or missing layout_geojson")

        existing = bess_layout_store.load_layout(payload.project_id) or {}

        # Start with existing normalized object (if any), then apply updates
        normalized = {
            **existing,
            "layout_geojson": payload.layout_geojson,
            "saved_at": time.time(),
            "available": True,
            "skipped": False,
        }

        # Apply optional metadata updates if provided
        if payload.layout is not None:
            normalized["layout"] = payload.layout
        if payload.manufacturer is not None:
            normalized["manufacturer"] = payload.manufacturer
        if payload.model is not None:
            normalized["model"] = payload.model
        if payload.configuration is not None:
            normalized["configuration"] = payload.configuration
        if payload.energy_per_container_mwh is not None:
            normalized["energy_per_container_mwh"] = payload.energy_per_container_mwh
        if payload.energy_requirement_mw is not None:
            normalized["energy_requirement_mw"] = payload.energy_requirement_mw
        if payload.energy_buffer_pct is not None:
            normalized["energy_buffer_pct"] = payload.energy_buffer_pct
        if payload.round_trip_efficiency_pct is not None:
            normalized["round_trip_efficiency_pct"] = payload.round_trip_efficiency_pct
        if payload.energy_backup_mwh is not None:
            normalized["energy_backup_mwh"] = payload.energy_backup_mwh
        if payload.num_containers is not None:
            normalized["num_containers"] = payload.num_containers
        if payload.unit_dimensions_mm is not None:
            normalized["unit_dimensions_mm"] = payload.unit_dimensions_mm
        if payload.params is not None:
            normalized["params"] = payload.params

        # Cache for 24 hours
        bess_layout_store.save_layout(payload.project_id, normalized)
        return {"status": "ok"}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Failed to save BESS layout: {e}")