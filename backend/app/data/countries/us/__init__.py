from app.data.countries.us.data_sources import us_section_data_sources
from app.data.map_layer_catalog import _us_geoserver_layers, us_map_layers_public
from app.models.country_config import (
    CountryConfigDocument,
    CountryLabels,
    CountryPrivateConfig,
    CountryPublicConfig,
    MapDefaults,
)


def build_us_config() -> CountryConfigDocument:
    return CountryConfigDocument(
        public=CountryPublicConfig(
            countryCode="US",
            displayName="United States",
            enabled=True,
            mapDefaults=MapDefaults(center=[-95.7129, 37.0902], zoom=3.5),
            labels=CountryLabels(admin1="State", admin2="County", postalCode="ZIP"),
            features={
                "hurricanes": True,
                "isoTimeline": True,
                "countySentiment": True,
            },
            mapLayers=us_map_layers_public(),
        ),
        private=CountryPrivateConfig(
            sectionDataSources=us_section_data_sources(),
            geoserverLayers=_us_geoserver_layers(),
        ),
    )
