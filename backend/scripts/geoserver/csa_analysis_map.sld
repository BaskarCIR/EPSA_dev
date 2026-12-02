<?xml version="1.0" encoding="UTF-8"?>
<StyledLayerDescriptor version="1.0.0"
  xmlns="http://www.opengis.net/sld"
  xmlns:ogc="http://www.opengis.net/ogc"
  xmlns:xlink="http://www.w3.org/1999/xlink"
  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
  xsi:schemaLocation="http://www.opengis.net/sld http://schemas.opengis.net/sld/1.0.0/StyledLayerDescriptor.xsd">
  <NamedLayer>
    <Name>csa_analysis_sentiment</Name>
    <UserStyle>
      <Title>County sentiment choropleth (keep in sync with frontend SENTIMENT_COLORS)</Title>
      <FeatureTypeStyle>
        <Rule>
          <Name>Positive</Name>
          <ogc:Filter>
            <ogc:PropertyIsEqualTo>
              <ogc:PropertyName>sentiment</ogc:PropertyName>
              <ogc:Literal>Positive</ogc:Literal>
            </ogc:PropertyIsEqualTo>
          </ogc:Filter>
          <PolygonSymbolizer>
            <Fill><CssParameter name="fill">#159F49</CssParameter><CssParameter name="fill-opacity">0.72</CssParameter></Fill>
            <Stroke><CssParameter name="stroke">#0E6B31</CssParameter><CssParameter name="stroke-width">0.4</CssParameter></Stroke>
          </PolygonSymbolizer>
        </Rule>
        <Rule>
          <Name>Neutral</Name>
          <ogc:Filter>
            <ogc:PropertyIsEqualTo>
              <ogc:PropertyName>sentiment</ogc:PropertyName>
              <ogc:Literal>Neutral</ogc:Literal>
            </ogc:PropertyIsEqualTo>
          </ogc:Filter>
          <PolygonSymbolizer>
            <Fill><CssParameter name="fill">#E7B103</CssParameter><CssParameter name="fill-opacity">0.72</CssParameter></Fill>
            <Stroke><CssParameter name="stroke">#A37C02</CssParameter><CssParameter name="stroke-width">0.4</CssParameter></Stroke>
          </PolygonSymbolizer>
        </Rule>
        <Rule>
          <Name>Negative</Name>
          <ogc:Filter>
            <ogc:PropertyIsEqualTo>
              <ogc:PropertyName>sentiment</ogc:PropertyName>
              <ogc:Literal>Negative</ogc:Literal>
            </ogc:PropertyIsEqualTo>
          </ogc:Filter>
          <PolygonSymbolizer>
            <Fill><CssParameter name="fill">#F50707</CssParameter><CssParameter name="fill-opacity">0.72</CssParameter></Fill>
            <Stroke><CssParameter name="stroke">#A30505</CssParameter><CssParameter name="stroke-width">0.4</CssParameter></Stroke>
          </PolygonSymbolizer>
        </Rule>
        <Rule>
          <Name>Limited</Name>
          <ogc:Filter>
            <ogc:PropertyIsEqualTo>
              <ogc:PropertyName>sentiment</ogc:PropertyName>
              <ogc:Literal>Limited</ogc:Literal>
            </ogc:PropertyIsEqualTo>
          </ogc:Filter>
          <PolygonSymbolizer>
            <Fill><CssParameter name="fill">#808080</CssParameter><CssParameter name="fill-opacity">0.55</CssParameter></Fill>
            <Stroke><CssParameter name="stroke">#4A4A4A</CssParameter><CssParameter name="stroke-width">0.4</CssParameter></Stroke>
          </PolygonSymbolizer>
        </Rule>
        <Rule>
          <Name>Excluded</Name>
          <ogc:Filter>
            <ogc:PropertyIsEqualTo>
              <ogc:PropertyName>sentiment</ogc:PropertyName>
              <ogc:Literal>Excluded</ogc:Literal>
            </ogc:PropertyIsEqualTo>
          </ogc:Filter>
          <PolygonSymbolizer>
            <Fill><CssParameter name="fill">#4B5563</CssParameter><CssParameter name="fill-opacity">0.55</CssParameter></Fill>
            <Stroke><CssParameter name="stroke">#1F2937</CssParameter><CssParameter name="stroke-width">0.4</CssParameter></Stroke>
          </PolygonSymbolizer>
        </Rule>
        <Rule>
          <Name>Other</Name>
          <ElseFilter/>
          <PolygonSymbolizer>
            <Fill><CssParameter name="fill">#D1D5DB</CssParameter><CssParameter name="fill-opacity">0.4</CssParameter></Fill>
            <Stroke><CssParameter name="stroke">#9CA3AF</CssParameter><CssParameter name="stroke-width">0.3</CssParameter></Stroke>
          </PolygonSymbolizer>
        </Rule>
      </FeatureTypeStyle>
    </UserStyle>
  </NamedLayer>
</StyledLayerDescriptor>
