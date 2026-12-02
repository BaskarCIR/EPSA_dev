from typing import Dict, List, Optional

from pydantic import BaseModel, Field

from app.models.map_layers import GeoServerLayerRef, MapLayersPublicConfig


class MapDefaults(BaseModel):
    center: List[float] = Field(default_factory=lambda: [-98.0, 39.0])
    zoom: float = 4.0
    minZoom: Optional[float] = None
    maxZoom: Optional[float] = None
    styleUrl: Optional[str] = None


class CountryLabels(BaseModel):
    admin1: str = "State"
    admin2: str = "County"
    postalCode: str = "ZIP"


class DdrSection(BaseModel):
    id: str
    title: str
    enabled: bool = True
    order: int = 0
    group: Optional[str] = None
    isBeta: bool = False


class ReportSectionsByProjectType(BaseModel):
    solar: List[DdrSection] = Field(default_factory=list)
    bess: List[DdrSection] = Field(default_factory=list)
    datacenter: List[DdrSection] = Field(default_factory=list)


class ScreenshotTabTarget(BaseModel):
    """One map tab to capture for a report section."""

    sectionId: str
    tabId: str
    screenshotKey: str


class ScreenshotSectionsConfig(BaseModel):
    """
    Per-country screenshot policy.
    - enabledSectionIds=None: open mode — any section not in excludedSectionIds may capture.
    - enabledSectionIds=[...]: whitelist mode — only listed sections capture (GB).
    """

    excludedSectionIds: List[str] = Field(default_factory=list)
    enabledSectionIds: Optional[List[str]] = None
    tabTargets: List[ScreenshotTabTarget] = Field(default_factory=list)
    simpleKeyAliases: Dict[str, str] = Field(default_factory=dict)
    zoningUsesExternalApi: bool = False


class ConstraintMapLayerConfig(BaseModel):
    """Constraint type available in map generate-report flow per country."""

    id: str
    label: str
    defaultEnabled: bool = True
    available: bool = True
    tableKey: Optional[str] = None


class SectionDataSourceConfig(BaseModel):
    tables: Dict[str, str] = Field(default_factory=dict)
    handler: Optional[str] = None
    cacheKeyPrefix: Optional[str] = None
    externalDatasetId: Optional[str] = None


class CountryPublicConfig(BaseModel):
    countryCode: str
    displayName: str
    enabled: bool = True
    mapDefaults: MapDefaults = Field(default_factory=MapDefaults)
    labels: CountryLabels = Field(default_factory=CountryLabels)
    features: Dict[str, bool] = Field(default_factory=dict)
    reportSectionsByProjectType: ReportSectionsByProjectType = Field(
        default_factory=ReportSectionsByProjectType
    )
    mapLayers: MapLayersPublicConfig = Field(default_factory=MapLayersPublicConfig)
    constraintMapLayers: List[ConstraintMapLayerConfig] = Field(default_factory=list)
    screenshotSections: ScreenshotSectionsConfig = Field(
        default_factory=ScreenshotSectionsConfig
    )


class CountryPrivateConfig(BaseModel):
    sectionDataSources: Dict[str, SectionDataSourceConfig] = Field(default_factory=dict)
    geoserverLayers: Dict[str, GeoServerLayerRef] = Field(default_factory=dict)


class CountryConfigDocument(BaseModel):
    """Full Firestore document (public + private)."""

    public: CountryPublicConfig
    private: CountryPrivateConfig = Field(default_factory=CountryPrivateConfig)


class CountryListItem(BaseModel):
    countryCode: str
    displayName: str
    enabled: bool = True
