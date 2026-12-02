from typing import Dict, List, Tuple, Optional
import os
import gzip
import logging
import asyncio
import math
from fastapi import APIRouter, HTTPException, Depends
import mercantile
import requests
import httpx
from mapbox_vector_tile import decode
import shapely.geometry
import shapely.ops
from shapely.geometry import shape, mapping, MultiPolygon, Polygon, box
import geojson
from pydantic import BaseModel, validator
from collections import defaultdict
from app.api.v1.processed_aoi import reproject_geoms, calc_acreage
from app.api.dependencies import get_current_user

router = APIRouter()
logger = logging.getLogger(__name__)

# Color mapping for different zone types
ZONE_TYPE_COLORS = {
    'residential': '#FF0000',  
    'commercial': '#0000FF',   
    'industrial': '#964B00',   
    'agricultural': '#00FF00', 
    'mixed use': '#FFA500',    
    'public': '#49CEFB',       
    'open space': '#C2FB6A',   
    'special': '#AA49AA',   
    'other': '#A2A2A2'       
}

# Maximum AOI size (in acres) per chunk for zoning analysis.
# Can be overridden via environment variable MAX_AOI_ACRES_FOR_ZONING
CHUNK_SIZE_ACRES = float(os.getenv("MAX_AOI_ACRES_FOR_ZONING", "300"))

# Maximum total AOI size (in acres) that can be processed with chunking
# Can be overridden via environment variable MAX_TOTAL_AOI_ACRES
MAX_TOTAL_AOI_ACRES = float(os.getenv("MAX_TOTAL_AOI_ACRES", "1500"))

# Maximum concurrent tile requests (rate limiting)
MAX_CONCURRENT_TILES = int(os.getenv("ZONEOMICS_MAX_CONCURRENT_TILES", "10"))

# Zoom level for Zoneomics tile requests
ZONEOMICS_TILE_ZOOM = int(os.getenv("ZONEOMICS_TILE_ZOOM", "15"))

# Buffer distance in meters to expand AOI for tile fetching (to capture edge zones)
# This ensures we don't miss zones at AOI boundaries
AOI_BUFFER_METERS = float(os.getenv("ZONEOMICS_AOI_BUFFER_METERS", "100"))

class AOIRequest(BaseModel):
    geojson: Dict

    @validator('geojson')
    def validate_geojson(cls, v):
        try:
            # Parse the GeoJSON
            geojson_obj = geojson.loads(geojson.dumps(v))
            
            # Handle both direct geometry and FeatureCollection cases
            if isinstance(geojson_obj, (geojson.Feature, geojson.FeatureCollection)):
                if isinstance(geojson_obj, geojson.FeatureCollection):
                    if not geojson_obj.features:
                        raise ValueError("FeatureCollection is empty")
                    # Validate all features have valid geometry
                    for feature in geojson_obj.features:
                        geometry = feature.geometry
                        if not isinstance(geometry, (geojson.Polygon, geojson.MultiPolygon)):
                            raise ValueError("All geometries must be Polygon or MultiPolygon")
                else:
                    geometry = geojson_obj.geometry
                    if not isinstance(geometry, (geojson.Polygon, geojson.MultiPolygon)):
                        raise ValueError("Geometry must be a Polygon or MultiPolygon")
            else:
                # Direct geometry input
                geometry = geojson_obj
                if not isinstance(geometry, (geojson.Polygon, geojson.MultiPolygon)):
                    raise ValueError("Geometry must be a Polygon or MultiPolygon")
                
            return v
        except Exception as e:
            raise ValueError(f"Invalid GeoJSON: {str(e)}")

class ZoningAnalysisResponse(BaseModel):
    analysis_summary: str
    geojson: Dict
    aoi_info: Dict = {}  # Information about separate AOIs

def transform_tile_coords(tile: mercantile.Tile, x: float, y: float) -> tuple:
    """
    Transform vector tile coordinates to geographic coordinates.
    
    Args:
        tile: Mercantile tile object
        x, y: Tile-relative coordinates (between 0 and 4096)
        
    Returns:
        tuple: (longitude, latitude)
    """
    # Vector tiles are 4096x4096 pixels
    TILE_SIZE = 4096.0
    
    # Convert tile coordinates to [0, 1] range
    x_ratio = x / TILE_SIZE
    y_ratio = y / TILE_SIZE
    
    # Get the geographic bounds of the tile
    tile_bounds = mercantile.bounds(tile)
    
    # Interpolate between bounds
    lon = tile_bounds.west + (tile_bounds.east - tile_bounds.west) * x_ratio
    lat = tile_bounds.south + (tile_bounds.north - tile_bounds.south) * y_ratio
    
    return (lon, lat)

def process_vector_tile_geometry(feature: Dict, tile: mercantile.Tile) -> Dict:
    """
    Process vector tile geometry and transform coordinates to geographic coordinates.
    """
    geometry = feature['geometry']
    coordinates = geometry['coordinates']
    
    if geometry['type'] == 'Polygon':
        transformed_coords = []
        for ring in coordinates:
            transformed_ring = []
            for x, y in ring:
                lon, lat = transform_tile_coords(tile, x, y)
                transformed_ring.append([lon, lat])
            transformed_coords.append(transformed_ring)
        return {
            "type": "Polygon",
            "coordinates": transformed_coords
        }
    elif geometry['type'] == 'MultiPolygon':
        transformed_coords = []
        for polygon in coordinates:
            transformed_polygon = []
            for ring in polygon:
                transformed_ring = []
                for x, y in ring:
                    lon, lat = transform_tile_coords(tile, x, y)
                    transformed_ring.append([lon, lat])
                transformed_polygon.append(transformed_ring)
            transformed_coords.append(transformed_polygon)
        return {
            "type": "MultiPolygon",
            "coordinates": transformed_coords
        }
    else:
        raise ValueError(f"Unsupported geometry type: {geometry['type']}")

def process_vector_tile_feature(feature: Dict, tile: mercantile.Tile) -> Dict:
    """
    Process a vector tile feature to extract zoning information.
    """
    properties = {}
    
    # Map the zoning properties from the vector tile
    if 'properties' in feature:
        props = feature['properties']
        zone_type = props.get('zone_type', '').lower()
        
        properties = {
            "zone_code": props.get('z', ''),
            "zone_name": props.get('zone_name', ''),
            "zone_type": props.get('zone_type', ''),
            "zone_sub_type": props.get('zone_sub_type', ''),
            "z": props.get('z', ''),  # Original z code
            "color": ZONE_TYPE_COLORS.get(zone_type, ZONE_TYPE_COLORS['other'])  # Add color based on zone type
        }
    
    # Transform the geometry coordinates
    transformed_geometry = process_vector_tile_geometry(feature, tile)
    
    return {
        "type": "Feature",
        "geometry": transformed_geometry,
        "properties": properties
    }

def detect_separate_aois(geometries: List[Polygon | MultiPolygon]) -> List[List[Polygon | MultiPolygon]]:
    """
    Detect separate/disconnected AOIs from a list of geometries.
    Geometries that intersect or touch are grouped together as one AOI.
    
    Args:
        geometries: List of Shapely geometries (Polygon or MultiPolygon)
        
    Returns:
        List of lists, where each inner list contains geometries that form one connected AOI
    """
    if not geometries:
        return []
    
    if len(geometries) == 1:
        return [[geometries[0]]]
    
    # Use union-find approach to group connected geometries
    # Initialize: each geometry is its own group
    groups = [[i] for i in range(len(geometries))]
    
    # Check all pairs of geometries
    for i in range(len(geometries)):
        for j in range(i + 1, len(geometries)):
            try:
                geom_i = geometries[i]
                geom_j = geometries[j]
                
                # Check if geometries intersect or touch (not disjoint)
                if not geom_i.disjoint(geom_j):
                    # They are connected, merge their groups
                    # Find which groups contain i and j
                    group_i_idx = None
                    group_j_idx = None
                    
                    for idx, group in enumerate(groups):
                        if i in group:
                            group_i_idx = idx
                        if j in group:
                            group_j_idx = idx
                    
                    # Merge groups if they're different
                    if group_i_idx is not None and group_j_idx is not None and group_i_idx != group_j_idx:
                        # Merge group_j into group_i
                        groups[group_i_idx].extend(groups[group_j_idx])
                        groups.pop(group_j_idx)
            except Exception as e:
                logger.warning(f"Error checking connection between geometries {i} and {j}: {str(e)}")
                # If check fails, treat as separate
                continue
    
    # Convert group indices to actual geometries
    separate_aois = []
    for group in groups:
        aoi_geoms = [geometries[idx] for idx in group]
        separate_aois.append(aoi_geoms)
    
    return separate_aois

def split_aoi_into_chunks(aoi_geom: Polygon | MultiPolygon, target_acres: float = CHUNK_SIZE_ACRES, tolerance: float = 50.0) -> List[Polygon | MultiPolygon]:
    """
    Split an AOI into chunks of approximately target_acres each using a grid-based approach.
    
    Args:
        aoi_geom: Shapely geometry (Polygon or MultiPolygon)
        target_acres: Target acreage per chunk (default: CHUNK_SIZE_ACRES)
        tolerance: Acceptable variance in acres (±tolerance)
        
    Returns:
        List of geometry chunks, each approximately target_acres
    """
    try:
        # Get bounds and calculate approximate grid size
        bounds = aoi_geom.bounds  # (minx, miny, maxx, maxy)
        minx, miny, maxx, maxy = bounds
        
        # Project to EPSG:5070 for accurate area calculations
        aoi_geom_5070 = reproject_geoms([aoi_geom], "EPSG:4326", "EPSG:5070")[0]
        total_acres = calc_acreage(aoi_geom_5070)
        
        # Calculate number of chunks needed
        num_chunks = max(1, int(math.ceil(total_acres / target_acres)))
        
        # If only one chunk needed, return original geometry
        if num_chunks == 1:
            return [aoi_geom]
        
        # Calculate grid dimensions (aim for roughly square chunks)
        grid_cols = int(math.ceil(math.sqrt(num_chunks * (maxx - minx) / (maxy - miny))))
        grid_rows = int(math.ceil(num_chunks / grid_cols))
        
        # Calculate cell size
        cell_width = (maxx - minx) / grid_cols
        cell_height = (maxy - miny) / grid_rows
        
        chunks = []
        
        # Create grid cells and intersect with AOI
        for row in range(grid_rows):
            for col in range(grid_cols):
                # Create grid cell bounding box
                cell_minx = minx + col * cell_width
                cell_maxx = minx + (col + 1) * cell_width
                cell_miny = miny + row * cell_height
                cell_maxy = miny + (row + 1) * cell_height
                
                # Create cell geometry
                cell_geom = box(cell_minx, cell_miny, cell_maxx, cell_maxy)
                
                # Intersect with AOI
                intersection = aoi_geom.intersection(cell_geom)
                
                if intersection.is_empty or not intersection.is_valid:
                    continue
                
                # Fix geometry if needed
                if not intersection.is_valid:
                    intersection = intersection.buffer(0)
                
                # Check if chunk is within acceptable size range
                try:
                    intersection_5070 = reproject_geoms([intersection], "EPSG:4326", "EPSG:5070")[0]
                    chunk_acres = calc_acreage(intersection_5070)
                    
                    # If chunk is too large, recursively split it
                    if chunk_acres > target_acres + tolerance:
                        # Recursively split this chunk
                        sub_chunks = split_aoi_into_chunks(intersection, target_acres, tolerance)
                        chunks.extend(sub_chunks)
                    elif chunk_acres > 0.1:  # Ignore very small chunks (< 0.1 acres)
                        chunks.append(intersection)
                except Exception as e:
                    logger.warning(f"Error calculating chunk acreage, including chunk anyway: {str(e)}")
                    chunks.append(intersection)
        
        # Filter out empty or invalid chunks
        valid_chunks = []
        for chunk in chunks:
            if chunk and not chunk.is_empty and chunk.is_valid:
                valid_chunks.append(chunk)
        
        if not valid_chunks:
            # Fallback: return original geometry if splitting failed
            logger.warning("AOI splitting failed, returning original geometry")
            return [aoi_geom]
        
        return valid_chunks
        
    except Exception as e:
        logger.error(f"Error splitting AOI into chunks: {str(e)}")
        # Fallback: return original geometry
        return [aoi_geom]

async def fetch_tile_async(
    client: httpx.AsyncClient,
    semaphore: asyncio.Semaphore,
    tile: mercantile.Tile,
    api_key: str,
    tile_cache: Dict[Tuple[int, int, int], bytes]
) -> Tuple[mercantile.Tile, bytes | None]:
    """
    Fetch a single tile asynchronously with caching and rate limiting.
    
    Returns:
        Tuple of (tile, tile_data) or (tile, None) if fetch failed
    """
    tile_key = (tile.z, tile.x, tile.y)
    
    # Check cache first
    if tile_key in tile_cache:
        return (tile, tile_cache[tile_key])
    
    async with semaphore:
        try:
            url = f"https://api.zoneomics.com/v2/tiles?x={tile.x}&y={tile.y}&z={ZONEOMICS_TILE_ZOOM}&api_key={api_key}"
            response = await client.get(
                url,
                headers={
                    "Accept": "application/x-protobuf, application/octet-stream",
                    "Accept-Encoding": "gzip, deflate",
                    "User-Agent": "EPSA-Backend/1.0"
                },
                timeout=30.0
            )
            
            if response.status_code != 200:
                logger.debug(f"Zoneomics tile {tile} returned status {response.status_code}")
                return (tile, None)
            
            raw_bytes = response.content or b""
            if not raw_bytes:
                logger.debug(f"Zoneomics tile {tile} returned empty content")
                return (tile, None)
            
            # Cache the tile data
            tile_cache[tile_key] = raw_bytes
            return (tile, raw_bytes)
            
        except Exception as e:
            logger.warning(f"Error fetching tile {tile}: {str(e)}")
            return (tile, None)

async def process_single_aoi(
    aoi_geometries: List[Polygon | MultiPolygon],
    api_key: str,
    tile_cache: Dict[Tuple[int, int, int], bytes],
    semaphore: asyncio.Semaphore
) -> Dict:
    """
    Process a single AOI (which may consist of multiple connected geometries).
    The geometries in the list are unioned to form one AOI for analysis.
    
    Args:
        aoi_geometries: List of geometries that form one connected AOI
        api_key: Zoneomics API key
        tile_cache: Shared tile cache
        semaphore: Rate limiting semaphore
    
    Returns:
        Dictionary with 'zone_features' and 'zone_types' keys
    """
    try:
        # Union all geometries in this AOI group
        if len(aoi_geometries) == 1:
            aoi_geom = aoi_geometries[0]
        else:
            aoi_geom = shapely.ops.unary_union(aoi_geometries)
            if not aoi_geom.is_valid:
                aoi_geom = aoi_geom.buffer(0)
        
        if not aoi_geom.is_valid or aoi_geom.is_empty:
            logger.warning("Invalid or empty AOI geometry after union")
            return {"zone_features": {}, "zone_types": {}}
        
        # Compute AOI acreage and check if chunking is needed
        try:
            aoi_geom_5070 = reproject_geoms([aoi_geom], "EPSG:4326", "EPSG:5070")[0]
            aoi_acres = calc_acreage(aoi_geom_5070)
        except Exception:
            aoi_acres = None
        
        # Check if AOI exceeds maximum allowed size
        if aoi_acres is not None and aoi_acres > MAX_TOTAL_AOI_ACRES:
            logger.warning(f"AOI is {aoi_acres:.1f} acres, exceeding maximum limit. Skipping this AOI.")
            return {"zone_features": {}, "zone_types": {}}
        
        # Determine if chunking is needed for this AOI
        needs_chunking = aoi_acres is not None and aoi_acres > CHUNK_SIZE_ACRES
        
        if needs_chunking:
            logger.info(f"AOI is {aoi_acres:.1f} acres, splitting into chunks for processing")
            chunks = split_aoi_into_chunks(aoi_geom, CHUNK_SIZE_ACRES)
            logger.info(f"Split AOI into {len(chunks)} chunks")
        else:
            chunks = [aoi_geom]
        
        # Create buffered versions of chunks for tile fetching
        buffered_chunks = []
        for chunk in chunks:
            try:
                chunk_3857 = reproject_geoms([chunk], "EPSG:4326", "EPSG:3857")[0]
                buffered_chunk_3857 = chunk_3857.buffer(AOI_BUFFER_METERS)
                buffered_chunk = reproject_geoms([buffered_chunk_3857], "EPSG:3857", "EPSG:4326")[0]
                if not buffered_chunk.is_valid:
                    buffered_chunk = buffered_chunk.buffer(0)
                buffered_chunks.append(buffered_chunk)
            except Exception as e:
                logger.warning(f"Error creating buffered chunk, using original: {str(e)}")
                buffered_chunks.append(chunk)
        
        # Process all chunks for this AOI concurrently
        chunk_tasks = [
            process_chunk(buffered_chunk, original_chunk, api_key, tile_cache, semaphore)
            for buffered_chunk, original_chunk in zip(buffered_chunks, chunks)
        ]
        
        chunk_results = await asyncio.gather(*chunk_tasks, return_exceptions=True)
        
        # Merge results from all chunks of this AOI
        zone_features = {}
        zone_types = defaultdict(int)
        processed_zone_codes = set()
        
        for result in chunk_results:
            if isinstance(result, Exception):
                logger.warning(f"Chunk processing exception: {str(result)}")
                continue
            
            chunk_zone_features = result.get('zone_features', {})
            
            # Merge zone features by zone_code
            for zone_code, feature in chunk_zone_features.items():
                if zone_code in zone_features:
                    # Merge geometries for the same zone code
                    try:
                        existing_geom = shape(zone_features[zone_code]['geometry'])
                        new_geom = shape(feature['geometry'])
                        merged_geom = existing_geom.union(new_geom)
                        zone_features[zone_code]['geometry'] = mapping(merged_geom)
                    except Exception as e:
                        logger.warning(f"Error merging geometry for zone {zone_code}: {str(e)}")
                else:
                    zone_features[zone_code] = feature
                    if zone_code not in processed_zone_codes:
                        zone_type = feature['properties'].get('zone_type', '')
                        if zone_type:
                            zone_types[zone_type] += 1
                        processed_zone_codes.add(zone_code)
        
        # Final clipping: Ensure all zone features are clipped to original AOI boundary
        clipped_zone_features = {}
        for zone_code, feature in zone_features.items():
            try:
                feature_geom = shape(feature['geometry'])
                clipped_geom = feature_geom.intersection(aoi_geom)
                if not clipped_geom.is_empty and clipped_geom.is_valid:
                    clipped_zone_features[zone_code] = {
                        "type": "Feature",
                        "geometry": mapping(clipped_geom),
                        "properties": feature['properties']
                    }
                elif not clipped_geom.is_empty:
                    fixed_geom = clipped_geom.buffer(0)
                    if not fixed_geom.is_empty:
                        clipped_zone_features[zone_code] = {
                            "type": "Feature",
                            "geometry": mapping(fixed_geom),
                            "properties": feature['properties']
                        }
            except Exception as e:
                logger.warning(f"Error clipping zone {zone_code} to AOI: {str(e)}")
                clipped_zone_features[zone_code] = feature
        
        return {
            "zone_features": clipped_zone_features,
            "zone_types": dict(zone_types)
        }
        
    except Exception as e:
        logger.error(f"Error processing single AOI: {str(e)}")
        return {"zone_features": {}, "zone_types": {}}

async def process_chunk(
    chunk_geom: Polygon | MultiPolygon,
    original_chunk_geom: Polygon | MultiPolygon,
    api_key: str,
    tile_cache: Dict[Tuple[int, int, int], bytes],
    semaphore: asyncio.Semaphore
) -> Dict:
    """
    Process a single chunk of the AOI asynchronously.
    
    Args:
        chunk_geom: Buffered chunk geometry (for tile fetching)
        original_chunk_geom: Original chunk geometry (for final clipping)
        api_key: Zoneomics API key
        tile_cache: Shared tile cache
        semaphore: Rate limiting semaphore
    
    Returns:
        Dictionary with 'zone_features' and 'zone_types' keys
    """
    zone_features = {}
    zone_types = defaultdict(int)
    
    try:
        # Get bounds of buffered chunk for tile selection
        bounds = chunk_geom.bounds
        
        # Calculate tile coordinates that intersect the buffered chunk
        tiles = list(mercantile.tiles(bounds[0], bounds[1], bounds[2], bounds[3], zooms=ZONEOMICS_TILE_ZOOM))
        
        if not tiles:
            return {"zone_features": zone_features, "zone_types": dict(zone_types)}
        
        # Fetch all tiles concurrently
        async with httpx.AsyncClient(timeout=30.0) as client:
            tile_tasks = [
                fetch_tile_async(client, semaphore, tile, api_key, tile_cache)
                for tile in tiles
            ]
            tile_results = await asyncio.gather(*tile_tasks, return_exceptions=True)
        
        # Process each tile result
        for result in tile_results:
            if isinstance(result, Exception):
                logger.warning(f"Tile fetch exception: {str(result)}")
                continue
            
            tile, raw_bytes = result
            if raw_bytes is None:
                continue
            
            # Decode PBF tile
            tile_data = None
            try:
                tile_data = decode(raw_bytes)
            except Exception as primary_err:
                # Try gzip-decompress then decode
                try:
                    decompressed = gzip.decompress(raw_bytes)
                    tile_data = decode(decompressed)
                except Exception as secondary_err:
                    content_type = "unknown"
                    snippet = raw_bytes[:200]
                    if b"{" in snippet:
                        try:
                            json_msg = raw_bytes.decode('utf-8', errors='ignore')
                            logger.warning(f"Zoneomics tile {tile} returned JSON instead of MVT: {json_msg[:200]}")
                        except:
                            pass
                    elif b"<html" in snippet.lower():
                        logger.warning(f"Zoneomics tile {tile} returned HTML instead of MVT; skipping")
                    else:
                        logger.warning(f"Failed to parse Zoneomics vector tile for {tile}: {secondary_err or primary_err}")
                    continue
            
            # Process each layer in the tile
            if tile_data:
                for layer_name, layer_data in tile_data.items():
                    for feature in layer_data.get('features', []):
                        try:
                            # Process the feature with coordinate transformation
                            processed_feature = process_vector_tile_feature(feature, tile)
                            
                            # Convert to shapely for intersection check
                            feature_geom = shape(processed_feature['geometry'])
                            
                            # Check intersection with buffered chunk (to capture edge zones)
                            if feature_geom.intersects(chunk_geom):
                                # Clip to original chunk boundary (not buffered)
                                intersection = feature_geom.intersection(original_chunk_geom)
                                if not intersection.is_empty:
                                    zone_code = processed_feature['properties']['zone_code']
                                    zone_type = processed_feature['properties']['zone_type']
                                    
                                    # Track zone type (only count once per zone_code)
                                    if zone_code not in zone_features:
                                        zone_types[zone_type] += 1
                                    
                                    if zone_code not in zone_features:
                                        zone_features[zone_code] = {
                                            "type": "Feature",
                                            "geometry": mapping(intersection),
                                            "properties": processed_feature['properties']
                                        }
                                    else:
                                        # Merge with existing geometry for the same zone
                                        existing_geom = shape(zone_features[zone_code]['geometry'])
                                        merged_geom = existing_geom.union(intersection)
                                        zone_features[zone_code]['geometry'] = mapping(merged_geom)
                                        
                        except Exception as e:
                            logger.debug(f"Error processing feature in tile {tile}: {str(e)}")
                            continue
        
        return {"zone_features": zone_features, "zone_types": dict(zone_types)}
        
    except Exception as e:
        logger.error(f"Error processing chunk: {str(e)}")
        return {"zone_features": {}, "zone_types": {}}

@router.post("/analyze", response_model=ZoningAnalysisResponse)
async def analyze_zoning(request: AOIRequest, current_user=Depends(get_current_user)):
    """
    Analyze zoning data for a given Area of Interest (AOI).
    
    Args:
        request: AOIRequest containing GeoJSON polygon(s)
        
    Returns:
        ZoningAnalysisResponse containing analysis summary and GeoJSON FeatureCollection
    """
    try:
        # Get API key from environment
        api_key = os.getenv('ZONEOMICS_API_KEY')
        if not api_key:
            raise HTTPException(status_code=500, detail="ZONEOMICS_API_KEY not configured")

        # Convert input GeoJSON to shapely geometry
        try:
            # Parse the GeoJSON and extract geometry
            geojson_obj = geojson.loads(geojson.dumps(request.geojson))
            
            # List to store all geometries
            geometries = []
            
            if isinstance(geojson_obj, geojson.FeatureCollection):
                # Extract geometries from all features
                for feature in geojson_obj.features:
                    geom = shape(feature.geometry)
                    if not geom.is_valid:
                        geom = geom.buffer(0)  # Try to fix invalid geometry
                    if not geom.is_empty:
                        geometries.append(geom)
            elif isinstance(geojson_obj, geojson.Feature):
                geom = shape(geojson_obj.geometry)
                if not geom.is_valid:
                    geom = geom.buffer(0)
                if not geom.is_empty:
                    geometries.append(geom)
            else:
                # Direct geometry input
                geom = shape(geojson_obj)
                if not geom.is_valid:
                    geom = geom.buffer(0)
                if not geom.is_empty:
                    geometries.append(geom)
            
            if not geometries:
                raise ValueError("No valid geometries found in input")
                
        except Exception as e:
            raise HTTPException(status_code=400, detail=f"Invalid GeoJSON: {str(e)}")

        # Detect separate AOIs (geometries that don't intersect/touch are separate)
        separate_aois = detect_separate_aois(geometries)
        num_separate_aois = len(separate_aois)
        
        logger.info(f"Detected {num_separate_aois} separate AOI(s) from {len(geometries)} input geometry/ies")
        
        # Initialize shared tile cache and semaphore for rate limiting
        tile_cache: Dict[Tuple[int, int, int], bytes] = {}
        semaphore = asyncio.Semaphore(MAX_CONCURRENT_TILES)
        
        # Process all separate AOIs independently and asynchronously
        aoi_tasks = [
            process_single_aoi(aoi_geometries, api_key, tile_cache, semaphore)
            for aoi_geometries in separate_aois
        ]
        
        aoi_results = await asyncio.gather(*aoi_tasks, return_exceptions=True)
        
        # Merge results from all separate AOIs
        zone_features = {}
        zone_types = defaultdict(int)
        successful_aois = 0
        failed_aois = []
        processed_zone_codes = set()  # Track which zone codes we've already counted
        
        for i, result in enumerate(aoi_results):
            if isinstance(result, Exception):
                failed_aois.append((i, str(result)))
                logger.error(f"AOI {i+1} processing failed: {str(result)}")
                continue
            
            successful_aois += 1
            aoi_zone_features = result.get('zone_features', {})
            aoi_zone_types = result.get('zone_types', {})
            
            # Merge zone features by zone_code across all AOIs
            for zone_code, feature in aoi_zone_features.items():
                if zone_code in zone_features:
                    # Merge geometries for the same zone code from different AOIs
                    try:
                        existing_geom = shape(zone_features[zone_code]['geometry'])
                        new_geom = shape(feature['geometry'])
                        merged_geom = existing_geom.union(new_geom)
                        zone_features[zone_code]['geometry'] = mapping(merged_geom)
                    except Exception as e:
                        logger.warning(f"Error merging geometry for zone {zone_code}: {str(e)}")
                else:
                    # Add new zone feature
                    zone_features[zone_code] = feature
                    # Track zone type (only count once per zone_code across all AOIs)
                    if zone_code not in processed_zone_codes:
                        zone_type = feature['properties'].get('zone_type', '')
                        if zone_type:
                            zone_types[zone_type] += 1
                        processed_zone_codes.add(zone_code)
        
        # Log warnings if some AOIs failed
        if failed_aois:
            logger.warning(f"Processed {successful_aois}/{num_separate_aois} AOI(s) successfully. "
                          f"Failed AOIs: {[idx+1 for idx, _ in failed_aois]}")
        
        if successful_aois == 0:
            raise HTTPException(
                status_code=500,
                detail="All AOIs failed to process. Please try again or check your input."
            )
        
        # Create final FeatureCollection
        feature_collection = {
            "type": "FeatureCollection",
            "features": list(zone_features.values())
        }
        
        # Generate analysis summary
        total_zones = len(zone_features)
        zone_type_summary = ", ".join([f"{count} {zone_type} zone{'s' if count > 1 else ''}" 
                                     for zone_type, count in zone_types.items()])
        
        # Add note about multiple AOIs if applicable
        aoi_note = ""
        if num_separate_aois > 1:
            aoi_note = f" Analysis processed {successful_aois} of {num_separate_aois} separate area(s) of interest."
        elif failed_aois:
            aoi_note = f" Note: Analysis processed {successful_aois} of {num_separate_aois} AOI(s)."
        
        analysis_summary = (
            f"Zoning regulations play a vital role in defining allowable land uses and development constraints. "
            f"As part of its comprehensive analysis, EPSA evaluated county-level zoning databases and identified "
            f"{total_zones} zoning classifications within the project area: {zone_type_summary}.{aoi_note} "
            f"The accompanying map features color-coded overlays to visually distinguish zone types, enabling "
            f"clear assessment of regulatory compliance and development potential."
        )
        
        # Collect information about each separate AOI
        aoi_info_list = []
        for i, aoi_geometries in enumerate(separate_aois):
            try:
                # Union geometries in this AOI group
                if len(aoi_geometries) == 1:
                    aoi_geom = aoi_geometries[0]
                else:
                    aoi_geom = shapely.ops.unary_union(aoi_geometries)
                    if not aoi_geom.is_valid:
                        aoi_geom = aoi_geom.buffer(0)
                
                # Calculate centroid
                centroid = aoi_geom.centroid
                centroid_lon, centroid_lat = centroid.x, centroid.y
                
                # Calculate acreage
                try:
                    aoi_geom_5070 = reproject_geoms([aoi_geom], "EPSG:4326", "EPSG:5070")[0]
                    aoi_acres = calc_acreage(aoi_geom_5070)
                except Exception:
                    aoi_acres = None
                
                # Get bounds
                bounds = aoi_geom.bounds
                
                # Count zones found in this AOI
                aoi_result = aoi_results[i] if i < len(aoi_results) and not isinstance(aoi_results[i], Exception) else None
                zones_in_aoi = len(aoi_result.get('zone_features', {})) if aoi_result else 0
                
                aoi_info_list.append({
                    "aoi_number": i + 1,
                    "centroid": {
                        "latitude": centroid_lat,
                        "longitude": centroid_lon
                    },
                    "acres": round(aoi_acres, 2) if aoi_acres is not None else None,
                    "bounds": {
                        "min_lon": bounds[0],
                        "min_lat": bounds[1],
                        "max_lon": bounds[2],
                        "max_lat": bounds[3]
                    },
                    "zones_found": zones_in_aoi,
                    "status": "success" if aoi_result else "failed",
                    "geometry_count": len(aoi_geometries)  # Number of geometries that form this AOI
                })
            except Exception as e:
                logger.warning(f"Error calculating info for AOI {i+1}: {str(e)}")
                aoi_info_list.append({
                    "aoi_number": i + 1,
                    "status": "error",
                    "error": str(e)
                })
        
        # Create AOI info summary
        aoi_info = {
            "total_aois": num_separate_aois,
            "successful_aois": successful_aois,
            "failed_aois": len(failed_aois),
            "aoi_details": aoi_info_list
        }
        
        return {
            "analysis_summary": analysis_summary,
            "geojson": feature_collection,
            "aoi_info": aoi_info
        }
        
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@router.get("/zone-screenshot")
async def get_zone_screenshot(lat: float, lng: float, map_zoom_level: int = 15, current_user=Depends(get_current_user)):
    """
    Proxy endpoint to fetch zoneScreenshot PNG image from Zoneomics API.
    This endpoint keeps the API key secure on the backend while allowing frontend to request screenshots.
    
    Args:
        lat: Latitude of the center point
        lng: Longitude of the center point
        map_zoom_level: Map zoom level (default: 16)
        
    Returns:
        PNG image as binary response
    """
    try:
        # Get API key from environment
        api_key = os.getenv('ZONEOMICS_API_KEY')
        if not api_key:
            raise HTTPException(status_code=500, detail="ZONEOMICS_API_KEY not configured")

        # Build Zoneomics API URL
        url = f"https://api.zoneomics.com/v2/zoneScreenshot"
        params = {
            'lat': lat,
            'lng': lng,
            'map_zoom_level': map_zoom_level,
            'api_key': api_key
        }
        
        # Fetch PNG image from Zoneomics
        response = requests.get(
            url,
            params=params,
            headers={
                "Accept": "image/png",
            },
            timeout=30
        )
        
        # Handle "no data" responses gracefully (don't throw 500)
        if response.status_code in (400, 403):
            # Zoneomics returns 400 when no data available for location
            logger.info(f"Zoneomics zoneScreenshot returned {response.status_code}: no data for location")
            from fastapi.responses import JSONResponse
            return JSONResponse(
                content={"noData": True, "message": "No zoning data available for this location"},
                status_code=200
            )
        
        response.raise_for_status()
        
        # Crop white borders from the image
        try:
            from PIL import Image
            from io import BytesIO
            
            # Open image from response content
            img = Image.open(BytesIO(response.content))
            
            # Convert to RGB if necessary (handles RGBA, P mode, etc.)
            if img.mode != 'RGB':
                rgb_img = Image.new('RGB', img.size, (255, 255, 255))
                if img.mode == 'RGBA':
                    rgb_img.paste(img, mask=img.split()[3])  # Use alpha channel as mask
                else:
                    rgb_img.paste(img)
                img = rgb_img
            
            # Get image dimensions
            width, height = img.size
            
            # Find bounding box of non-white content
            # Scan from edges to find first non-white pixel
            white_threshold = 250  # Consider pixels with RGB > 250 as white
            
            # Find top edge - skip the title/coordinates section at the top
            # Look for where the actual map content starts (dense colored zones, not just text)
            top = 0
            # Scan from top, looking for rows with substantial non-white content
            # Title text is sparse (just black text on white), map content is dense (colored zones)
            for y in range(height):
                non_white_count = 0
                for x in range(width):
                    pixel = img.getpixel((x, y))
                    if isinstance(pixel, int):  # Grayscale
                        if pixel < white_threshold:
                            non_white_count += 1
                    else:  # RGB tuple
                        if any(c < white_threshold for c in pixel[:3]):
                            non_white_count += 1
                
                # If we find a row with significant non-white content (more than 15% of width),
                # this indicates map content rather than just title text
                # Title text typically has < 5% non-white pixels, map content has much more
                if non_white_count > width * 0.15:
                    top = y
                    break
                
                # Fallback: if we've scanned past a reasonable title height (60 pixels)
                # and found any non-white content, check if subsequent rows confirm map content
                if y > 60 and non_white_count > 0:
                    # Look ahead 5-10 rows to see if we're entering map content area
                    look_ahead = min(10, height - y - 1)
                    if look_ahead >= 5:
                        ahead_dense_count = 0
                        for ahead_y in range(y, y + look_ahead):
                            row_non_white = 0
                            for x in range(width):
                                pixel = img.getpixel((x, ahead_y))
                                if isinstance(pixel, int):
                                    if pixel < white_threshold:
                                        row_non_white += 1
                                else:
                                    if any(c < white_threshold for c in pixel[:3]):
                                        row_non_white += 1
                            # Count rows with substantial content
                            if row_non_white > width * 0.1:
                                ahead_dense_count += 1
                        # If at least 3 of the next rows have substantial content, we're in map area
                        if ahead_dense_count >= 3:
                            top = y
                            break
            
            # Find bottom edge
            bottom = height
            for y in range(height - 1, -1, -1):
                row_has_content = False
                for x in range(width):
                    pixel = img.getpixel((x, y))
                    if isinstance(pixel, int):  # Grayscale
                        if pixel < white_threshold:
                            row_has_content = True
                            break
                    else:  # RGB tuple
                        if any(c < white_threshold for c in pixel[:3]):
                            row_has_content = True
                            break
                if row_has_content:
                    bottom = y + 1
                    break
            
            # Find left edge
            left = 0
            for x in range(width):
                col_has_content = False
                for y in range(height):
                    pixel = img.getpixel((x, y))
                    if isinstance(pixel, int):  # Grayscale
                        if pixel < white_threshold:
                            col_has_content = True
                            break
                    else:  # RGB tuple
                        if any(c < white_threshold for c in pixel[:3]):
                            col_has_content = True
                            break
                if col_has_content:
                    left = x
                    break
            
            # Find right edge
            right = width
            for x in range(width - 1, -1, -1):
                col_has_content = False
                for y in range(height):
                    pixel = img.getpixel((x, y))
                    if isinstance(pixel, int):  # Grayscale
                        if pixel < white_threshold:
                            col_has_content = True
                            break
                    else:  # RGB tuple
                        if any(c < white_threshold for c in pixel[:3]):
                            col_has_content = True
                            break
                if col_has_content:
                    right = x + 1
                    break
            
            # Crop the image if we found valid bounds
            if top < bottom and left < right:
                img = img.crop((left, top, right, bottom))
            
            # Convert back to bytes
            output = BytesIO()
            img.save(output, format='PNG')
            cropped_content = output.getvalue()
            
        except ImportError:
            # If PIL not available, return original image
            logger.warning("PIL not available, returning uncropped image")
            cropped_content = response.content
        except Exception as e:
            # If cropping fails, return original image
            logger.warning(f"Error cropping image: {str(e)}, returning original")
            cropped_content = response.content
        
        # Return cropped PNG image
        from fastapi.responses import Response
        return Response(
            content=cropped_content,
            media_type="image/png",
            headers={
                "Cache-Control": "public, max-age=3600",
                "Access-Control-Allow-Origin": "*"
            }
        )
        
    except requests.exceptions.RequestException as e:
        logger.error(f"Error fetching zoneScreenshot from Zoneomics: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Failed to fetch zoneScreenshot: {str(e)}")
    except Exception as e:
        logger.error(f"Unexpected error in zone-screenshot endpoint: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e)) 