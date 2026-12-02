"""
Geometry repair utilities for handling invalid geometries in backend processing.
This module provides functions to repair invalid geometries before PostGIS operations.
"""

import logging
from typing import Dict, Any, List
from shapely.geometry import shape, mapping
from shapely.ops import unary_union
try:
    from shapely.validation import make_valid
except ImportError:
    # Fallback for older Shapely versions
    def make_valid(geom):
        return geom.buffer(0)
try:
    from shapely.errors import TopologyError
except ImportError:
    # Fallback for older Shapely versions
    TopologyError = Exception

logger = logging.getLogger(__name__)

def repair_geometry(geom):
    """
    Repair a single geometry using multiple strategies.
    
    Args:
        geom: Shapely geometry object
        
    Returns:
        Repaired Shapely geometry object
    """
    if geom is None or geom.is_empty:
        return geom
        
    if geom.is_valid:
        return geom
    
    logger.warning(f"Invalid geometry detected, attempting repair...")
    
    try:
        # Method 1: Use make_valid (Shapely 2.0+)
        repaired = make_valid(geom)
        if repaired and not repaired.is_empty and repaired.is_valid:
            logger.info("Geometry repaired using make_valid")
            return repaired
    except Exception as e:
        logger.warning(f"make_valid failed: {e}")
    
    try:
        # Method 2: Buffer with 0 distance (common fix for topology issues)
        repaired = geom.buffer(0)
        if repaired and not repaired.is_empty and repaired.is_valid:
            logger.info("Geometry repaired using buffer(0)")
            return repaired
    except Exception as e:
        logger.warning(f"buffer(0) failed: {e}")
    
    try:
        # Method 3: Simplify and buffer
        simplified = geom.simplify(0.0001, preserve_topology=True)
        repaired = simplified.buffer(0)
        if repaired and not repaired.is_empty and repaired.is_valid:
            logger.info("Geometry repaired using simplify + buffer")
            return repaired
    except Exception as e:
        logger.warning(f"simplify + buffer failed: {e}")
    
    try:
        # Method 4: Try to fix by removing duplicate coordinates
        from shapely.geometry import Point, LineString, Polygon, MultiPolygon
        if hasattr(geom, 'exterior') and hasattr(geom.exterior, 'coords'):
            # For polygons, try to clean coordinates
            coords = list(geom.exterior.coords)
            if len(coords) > 3:  # Ensure we have enough points
                # Remove duplicate consecutive points
                cleaned_coords = [coords[0]]
                for coord in coords[1:]:
                    if coord != cleaned_coords[-1]:
                        cleaned_coords.append(coord)
                
                if len(cleaned_coords) > 3:
                    try:
                        repaired = Polygon(cleaned_coords)
                        if repaired.is_valid:
                            logger.info("Geometry repaired using coordinate cleaning")
                            return repaired
                    except Exception:
                        pass
    except Exception as e:
        logger.warning(f"coordinate cleaning failed: {e}")
    
    # If all methods fail, return original geometry
    logger.warning("Could not repair geometry, returning original")
    return geom

def repair_geojson_features(geojson: Dict[str, Any]) -> Dict[str, Any]:
    """
    Repair all geometries in a GeoJSON FeatureCollection.
    
    Args:
        geojson: GeoJSON FeatureCollection
        
    Returns:
        Repaired GeoJSON FeatureCollection
    """
    if not geojson or not geojson.get("features"):
        return geojson
    
    repaired_features = []
    repair_count = 0
    
    for feature in geojson["features"]:
        try:
            geom = shape(feature["geometry"])
            repaired_geom = repair_geometry(geom)
            
            if not geom.is_valid and repaired_geom.is_valid:
                repair_count += 1
            
            # Update the feature with repaired geometry
            feature_copy = feature.copy()
            feature_copy["geometry"] = mapping(repaired_geom)
            repaired_features.append(feature_copy)
            
        except Exception as e:
            logger.error(f"Error repairing feature: {e}")
            # Keep original feature if repair fails
            repaired_features.append(feature)
    
    if repair_count > 0:
        logger.info(f"Repaired {repair_count} invalid geometries")
    
    return {
        "type": "FeatureCollection",
        "features": repaired_features
    }

def safe_unary_union(geometries: List) -> Any:
    """
    Safely perform unary_union on a list of geometries with repair fallback.
    
    Args:
        geometries: List of Shapely geometry objects
        
    Returns:
        Unioned geometry or fallback result
    """
    if not geometries:
        return None
    
    if len(geometries) == 1:
        return repair_geometry(geometries[0])
    
    try:
        # First try direct union
        return unary_union(geometries)
    except Exception as e:
        logger.warning(f"Direct union failed, repairing geometries: {e}")
        
        # Repair all geometries first
        repaired_geometries = [repair_geometry(geom) for geom in geometries]
        
        try:
            # Try union again with repaired geometries
            return unary_union(repaired_geometries)
        except Exception as e2:
            logger.warning(f"Union with repaired geometries failed, using weighted average: {e2}")
            
            # Fallback: calculate weighted average of centroids
            total_area = 0
            weighted_lat = 0
            weighted_lng = 0
            
            for geom in repaired_geometries:
                try:
                    area = geom.area
                    centroid = geom.centroid
                    total_area += area
                    weighted_lat += centroid.y * area
                    weighted_lng += centroid.x * area
                except Exception:
                    continue
            
            if total_area > 0:
                from shapely.geometry import Point
                center_lat = weighted_lat / total_area
                center_lng = weighted_lng / total_area
                return Point(center_lng, center_lat)
            else:
                # Last resort: simple average of centroids
                center_lat = sum(g.centroid.y for g in repaired_geometries) / len(repaired_geometries)
                center_lng = sum(g.centroid.x for g in repaired_geometries) / len(repaired_geometries)
                from shapely.geometry import Point
                return Point(center_lng, center_lat)

def create_safe_geojson_for_postgis(geojson: Dict[str, Any]) -> str:
    """
    Create a safe GeoJSON string for PostGIS operations by repairing geometries.
    
    Args:
        geojson: GeoJSON FeatureCollection
        
    Returns:
        JSON string of repaired GeoJSON
    """
    import json
    
    # Repair the geometries
    repaired_geojson = repair_geojson_features(geojson)
    
    # Convert to JSON string
    return json.dumps(repaired_geojson)

def create_safe_geojson_object_for_postgis(geojson: Dict[str, Any]) -> Dict[str, Any]:
    """
    Create a safe GeoJSON object for PostGIS operations by repairing geometries.
    
    Args:
        geojson: GeoJSON FeatureCollection
        
    Returns:
        Repaired GeoJSON object
    """
    # Repair the geometries
    repaired_geojson = repair_geojson_features(geojson)
    
    # Return the repaired GeoJSON object
    return repaired_geojson
