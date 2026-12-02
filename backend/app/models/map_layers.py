"""Map layer panel and GeoServer metadata (per country)."""

from typing import List, Optional

from pydantic import BaseModel, Field


class MapLayerLegendItem(BaseModel):
    label: str
    color: Optional[str] = None
    image: Optional[str] = None
    isStroke: bool = False
    strokeWidth: Optional[int] = None
    dasharray: Optional[str] = None


class MapLayerCatalogNode(BaseModel):
    """One row in the layers panel or legend (group or leaf)."""

    id: str
    title: str
    category: str = "General"
    layerStateKeys: List[str] = Field(default_factory=list)
    legendItems: List[MapLayerLegendItem] = Field(default_factory=list)
    dataSource: Optional[str] = None
    tooltip: Optional[str] = None
    children: List["MapLayerCatalogNode"] = Field(default_factory=list)
    hideCheckbox: bool = False


class MapLayersPublicConfig(BaseModel):
    """Ordered panel groups and full catalog tree for the map UI."""

    panelGroupIds: List[str] = Field(default_factory=list)
    nodes: List[MapLayerCatalogNode] = Field(default_factory=list)


class GeoServerLayerRef(BaseModel):
    """Maps a frontend layer state key to GeoServer."""

    layerStateKey: str
    geoserverLayer: str
    sourceType: str = "wms"  # wms | wfs | geojson
