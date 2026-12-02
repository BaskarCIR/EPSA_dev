<?xml version="1.0" encoding="UTF-8"?>
<StyledLayerDescriptor version="1.0.0"
  xmlns="http://www.opengis.net/sld"
  xmlns:ogc="http://www.opengis.net/ogc"
  xmlns:xlink="http://www.w3.org/1999/xlink"
  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
  xsi:schemaLocation="http://www.opengis.net/sld http://schemas.opengis.net/sld/1.0.0/StyledLayerDescriptor.xsd">
  <NamedLayer>
    <Name>nlcd_landcover</Name>
    <UserStyle>
      <Title>NLCD Land Cover (thematic GeoTIFF)</Title>
      <Abstract>Categorical colormap from GDAL Raster Attribute Table (pixel value, RGB, class name). Unmapped values (including 0) are transparent.</Abstract>
      <FeatureTypeStyle>
        <Rule>
          <RasterSymbolizer>
            <Opacity>1.0</Opacity>
            <ColorMap type="values">
              <ColorMapEntry color="#466B9F" quantity="11" label="Open Water" opacity="1.0"/>
              <ColorMapEntry color="#D1DEF8" quantity="12" label="Perennial Ice/Snow" opacity="1.0"/>
              <ColorMapEntry color="#DEC5C5" quantity="21" label="Developed, Open Space" opacity="1.0"/>
              <ColorMapEntry color="#D99282" quantity="22" label="Developed, Low Intensity" opacity="1.0"/>
              <ColorMapEntry color="#EB0000" quantity="23" label="Developed, Medium Intensity" opacity="1.0"/>
              <ColorMapEntry color="#AB0000" quantity="24" label="Developed, High Intensity" opacity="1.0"/>
              <ColorMapEntry color="#B3AC9F" quantity="31" label="Barren Land" opacity="1.0"/>
              <ColorMapEntry color="#68AB5F" quantity="41" label="Deciduous Forest" opacity="1.0"/>
              <ColorMapEntry color="#1C5F2C" quantity="42" label="Evergreen Forest" opacity="1.0"/>
              <ColorMapEntry color="#B5C58F" quantity="43" label="Mixed Forest" opacity="1.0"/>
              <ColorMapEntry color="#CCB879" quantity="52" label="Shrub/Scrub" opacity="1.0"/>
              <ColorMapEntry color="#DFDFC2" quantity="71" label="Grassland/Herbaceous" opacity="1.0"/>
              <ColorMapEntry color="#DCD939" quantity="81" label="Pasture/Hay" opacity="1.0"/>
              <ColorMapEntry color="#AB6C28" quantity="82" label="Cultivated Crops" opacity="1.0"/>
              <ColorMapEntry color="#B8D9EB" quantity="90" label="Woody Wetlands" opacity="1.0"/>
              <ColorMapEntry color="#6C9FB8" quantity="95" label="Emergent Herbaceous Wetlands" opacity="1.0"/>
            </ColorMap>
          </RasterSymbolizer>
        </Rule>
      </FeatureTypeStyle>
    </UserStyle>
  </NamedLayer>
</StyledLayerDescriptor>
