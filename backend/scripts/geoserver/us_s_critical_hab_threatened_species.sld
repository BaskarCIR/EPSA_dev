<?xml version="1.0" encoding="UTF-8"?>
<StyledLayerDescriptor version="1.0.0"
  xmlns="http://www.opengis.net/sld"
  xmlns:ogc="http://www.opengis.net/ogc"
  xmlns:xlink="http://www.w3.org/1999/xlink"
  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
  xsi:schemaLocation="http://www.opengis.net/sld http://schemas.opengis.net/sld/1.0.0/StyledLayerDescriptor.xsd">
  <NamedLayer>
    <Name>us_s_critical_hab_threatened_species</Name>
    <UserStyle>
      <Title>State-Listed Threatened &amp; Endangered Species / Habitat</Title>
      <Abstract>State threatened and endangered species occurrences and priority habitat areas from state wildlife agencies (CT DEEP Critical Habitats, MA NHESP Priority Habitats, MD MERLIN Biodiversity Conservation Network, NY DEC Environmental Resource Mapper, WA WDFW PHS). Publishers share no common status field, so all areas use one class. Colour matches the app legend (#AB47BC, fill opacity 0.45). Icons: upload species_habitat.svg from backend/scripts/geoserver/icons next to this style; each rule falls back to a same-coloured circle if the SVG is missing.</Abstract>
      <FeatureTypeStyle>
        <Rule>
          <Name>state_species</Name>
          <Title>State-Listed Species / Habitat</Title>
          <PolygonSymbolizer>
            <Fill>
              <CssParameter name="fill">#AB47BC</CssParameter>
              <CssParameter name="fill-opacity">0.45</CssParameter>
            </Fill>
            <Stroke>
              <CssParameter name="stroke">#7B1FA2</CssParameter>
              <CssParameter name="stroke-width">1</CssParameter>
            </Stroke>
          </PolygonSymbolizer>
        </Rule>
        <Rule>
          <Name>state_species_marker</Name>
          <Title>State-Listed Species / Habitat (marker)</Title>
          <MaxScaleDenominator>150000</MaxScaleDenominator>
          <PointSymbolizer>
            <Graphic>
              <ExternalGraphic>
                <OnlineResource xlink:type="simple" xlink:href="species_habitat.svg?fill=%23AB47BC&amp;glyph=%23FFFFFF&amp;stroke=%23FFFFFF"/>
                <Format>image/svg+xml</Format>
              </ExternalGraphic>
              <Mark>
                <WellKnownName>circle</WellKnownName>
                <Fill>
                  <CssParameter name="fill">#AB47BC</CssParameter>
                </Fill>
                <Stroke>
                  <CssParameter name="stroke">#FFFFFF</CssParameter>
                  <CssParameter name="stroke-width">1.5</CssParameter>
                </Stroke>
              </Mark>
              <Size>16</Size>
            </Graphic>
          </PointSymbolizer>
        </Rule>
      </FeatureTypeStyle>
    </UserStyle>
  </NamedLayer>
</StyledLayerDescriptor>
