<?xml version="1.0" encoding="UTF-8"?>
<StyledLayerDescriptor version="1.0.0"
  xmlns="http://www.opengis.net/sld"
  xmlns:ogc="http://www.opengis.net/ogc"
  xmlns:xlink="http://www.w3.org/1999/xlink"
  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
  xsi:schemaLocation="http://www.opengis.net/sld http://schemas.opengis.net/sld/1.0.0/StyledLayerDescriptor.xsd">
  <NamedLayer>
    <Name>us_s_mining</Name>
    <UserStyle>
      <Title>State Mines by Status</Title>
      <Abstract>State mine and quarry inventories (MSHA Mine Data for states without their own inventory). Each publisher stores status under a different src_attr key (status, current mine status, mine status, status description, status 1); values are grouped into Active, Inactive / Idle and Closed / Abandoned / Reclaimed. States with no status field (CT, GA, ID, MI, NJ, WA) and unmapped values fall into 'Status not reported'. Brown family around the app legend colour #8D6E63 (Mine). Requires the GeoServer jsonPointer and in filter functions. Icons: upload mine.svg from backend/scripts/geoserver/icons next to this style; each rule falls back to a same-coloured circle if the SVG is missing.</Abstract>
      <FeatureTypeStyle>
        <Rule>
          <Name>active</Name>
          <Title>Active Mine</Title>
          <ogc:Filter>
            <ogc:Or>
              <ogc:PropertyIsEqualTo>
                <ogc:Function name="in">
                  <ogc:Function name="jsonPointer">
                    <ogc:PropertyName>src_attr</ogc:PropertyName>
                    <ogc:Literal>/status</ogc:Literal>
                  </ogc:Function>
                  <ogc:Literal>Active</ogc:Literal>
                  <ogc:Literal>Active?</ogc:Literal>
                  <ogc:Literal>active</ogc:Literal>
                  <ogc:Literal>Active (1983)</ogc:Literal>
                  <ogc:Literal>A</ogc:Literal>
                </ogc:Function>
                <ogc:Literal>true</ogc:Literal>
              </ogc:PropertyIsEqualTo>
              <ogc:PropertyIsEqualTo>
                <ogc:Function name="in">
                  <ogc:Function name="jsonPointer">
                    <ogc:PropertyName>src_attr</ogc:PropertyName>
                    <ogc:Literal>/current mine status</ogc:Literal>
                  </ogc:Function>
                  <ogc:Literal>Active</ogc:Literal>
                  <ogc:Literal>Intermittent</ogc:Literal>
                </ogc:Function>
                <ogc:Literal>true</ogc:Literal>
              </ogc:PropertyIsEqualTo>
              <ogc:PropertyIsEqualTo>
                <ogc:Function name="in">
                  <ogc:Function name="jsonPointer">
                    <ogc:PropertyName>src_attr</ogc:PropertyName>
                    <ogc:Literal>/mine status</ogc:Literal>
                  </ogc:Function>
                  <ogc:Literal>ACTIVE</ogc:Literal>
                  <ogc:Literal>Active</ogc:Literal>
                </ogc:Function>
                <ogc:Literal>true</ogc:Literal>
              </ogc:PropertyIsEqualTo>
              <ogc:PropertyIsEqualTo>
                <ogc:Function name="in">
                  <ogc:Function name="jsonPointer">
                    <ogc:PropertyName>src_attr</ogc:PropertyName>
                    <ogc:Literal>/status description</ogc:Literal>
                  </ogc:Function>
                  <ogc:Literal>Active</ogc:Literal>
                </ogc:Function>
                <ogc:Literal>true</ogc:Literal>
              </ogc:PropertyIsEqualTo>
              <ogc:PropertyIsEqualTo>
                <ogc:Function name="in">
                  <ogc:Function name="jsonPointer">
                    <ogc:PropertyName>src_attr</ogc:PropertyName>
                    <ogc:Literal>/status 1</ogc:Literal>
                  </ogc:Function>
                  <ogc:Literal>Active</ogc:Literal>
                </ogc:Function>
                <ogc:Literal>true</ogc:Literal>
              </ogc:PropertyIsEqualTo>
            </ogc:Or>
          </ogc:Filter>
          <PointSymbolizer>
            <Graphic>
              <ExternalGraphic>
                <OnlineResource xlink:type="simple" xlink:href="mine.svg?fill=%238D6E63&amp;glyph=%23FFFFFF&amp;stroke=%23FFFFFF"/>
                <Format>image/svg+xml</Format>
              </ExternalGraphic>
              <Mark>
                <WellKnownName>circle</WellKnownName>
                <Fill>
                  <CssParameter name="fill">#8D6E63</CssParameter>
                </Fill>
                <Stroke>
                  <CssParameter name="stroke">#FFFFFF</CssParameter>
                  <CssParameter name="stroke-width">1.5</CssParameter>
                </Stroke>
              </Mark>
              <Size>22</Size>
            </Graphic>
          </PointSymbolizer>
        </Rule>
        <Rule>
          <Name>inactive</Name>
          <Title>Inactive / Idle Mine</Title>
          <ogc:Filter>
            <ogc:Or>
              <ogc:PropertyIsEqualTo>
                <ogc:Function name="in">
                  <ogc:Function name="jsonPointer">
                    <ogc:PropertyName>src_attr</ogc:PropertyName>
                    <ogc:Literal>/status</ogc:Literal>
                  </ogc:Function>
                  <ogc:Literal>Inactive</ogc:Literal>
                  <ogc:Literal>Probably inactive</ogc:Literal>
                  <ogc:Literal>inactive</ogc:Literal>
                  <ogc:Literal>Inactive.</ogc:Literal>
                  <ogc:Literal>Inactive ?</ogc:Literal>
                  <ogc:Literal>Inactive since about 1985.</ogc:Literal>
                </ogc:Function>
                <ogc:Literal>true</ogc:Literal>
              </ogc:PropertyIsEqualTo>
              <ogc:PropertyIsEqualTo>
                <ogc:Function name="in">
                  <ogc:Function name="jsonPointer">
                    <ogc:PropertyName>src_attr</ogc:PropertyName>
                    <ogc:Literal>/current mine status</ogc:Literal>
                  </ogc:Function>
                  <ogc:Literal>Temporarily Idled</ogc:Literal>
                  <ogc:Literal>NonProducing</ogc:Literal>
                </ogc:Function>
                <ogc:Literal>true</ogc:Literal>
              </ogc:PropertyIsEqualTo>
              <ogc:PropertyIsEqualTo>
                <ogc:Function name="in">
                  <ogc:Function name="jsonPointer">
                    <ogc:PropertyName>src_attr</ogc:PropertyName>
                    <ogc:Literal>/mine status</ogc:Literal>
                  </ogc:Function>
                  <ogc:Literal>IDLE</ogc:Literal>
                  <ogc:Literal>Inactive</ogc:Literal>
                </ogc:Function>
                <ogc:Literal>true</ogc:Literal>
              </ogc:PropertyIsEqualTo>
              <ogc:PropertyIsEqualTo>
                <ogc:Function name="in">
                  <ogc:Function name="jsonPointer">
                    <ogc:PropertyName>src_attr</ogc:PropertyName>
                    <ogc:Literal>/status description</ogc:Literal>
                  </ogc:Function>
                  <ogc:Literal>Inactive</ogc:Literal>
                  <ogc:Literal>Not Mining</ogc:Literal>
                  <ogc:Literal>Temporary Cessation</ogc:Literal>
                </ogc:Function>
                <ogc:Literal>true</ogc:Literal>
              </ogc:PropertyIsEqualTo>
              <ogc:PropertyIsEqualTo>
                <ogc:Function name="in">
                  <ogc:Function name="jsonPointer">
                    <ogc:PropertyName>src_attr</ogc:PropertyName>
                    <ogc:Literal>/status 1</ogc:Literal>
                  </ogc:Function>
                  <ogc:Literal>Inactive</ogc:Literal>
                </ogc:Function>
                <ogc:Literal>true</ogc:Literal>
              </ogc:PropertyIsEqualTo>
            </ogc:Or>
          </ogc:Filter>
          <PointSymbolizer>
            <Graphic>
              <ExternalGraphic>
                <OnlineResource xlink:type="simple" xlink:href="mine.svg?fill=%23BCAAA4&amp;glyph=%233E2723&amp;stroke=%23FFFFFF"/>
                <Format>image/svg+xml</Format>
              </ExternalGraphic>
              <Mark>
                <WellKnownName>circle</WellKnownName>
                <Fill>
                  <CssParameter name="fill">#BCAAA4</CssParameter>
                </Fill>
                <Stroke>
                  <CssParameter name="stroke">#FFFFFF</CssParameter>
                  <CssParameter name="stroke-width">1.5</CssParameter>
                </Stroke>
              </Mark>
              <Size>20</Size>
            </Graphic>
          </PointSymbolizer>
        </Rule>
        <Rule>
          <Name>closed</Name>
          <Title>Closed / Abandoned / Reclaimed Mine</Title>
          <ogc:Filter>
            <ogc:Or>
              <ogc:PropertyIsEqualTo>
                <ogc:Function name="in">
                  <ogc:Function name="jsonPointer">
                    <ogc:PropertyName>src_attr</ogc:PropertyName>
                    <ogc:Literal>/status</ogc:Literal>
                  </ogc:Function>
                  <ogc:Literal>Abandoned</ogc:Literal>
                  <ogc:Literal>R</ogc:Literal>
                </ogc:Function>
                <ogc:Literal>true</ogc:Literal>
              </ogc:PropertyIsEqualTo>
              <ogc:PropertyIsEqualTo>
                <ogc:Function name="in">
                  <ogc:Function name="jsonPointer">
                    <ogc:PropertyName>src_attr</ogc:PropertyName>
                    <ogc:Literal>/current mine status</ogc:Literal>
                  </ogc:Function>
                  <ogc:Literal>Abandoned</ogc:Literal>
                  <ogc:Literal>Abandoned and Sealed</ogc:Literal>
                </ogc:Function>
                <ogc:Literal>true</ogc:Literal>
              </ogc:PropertyIsEqualTo>
              <ogc:PropertyIsEqualTo>
                <ogc:Function name="in">
                  <ogc:Function name="jsonPointer">
                    <ogc:PropertyName>src_attr</ogc:PropertyName>
                    <ogc:Literal>/mine status</ogc:Literal>
                  </ogc:Function>
                  <ogc:Literal>RECLAIMED</ogc:Literal>
                  <ogc:Literal>CLOSED NO INTENT TO RESUME</ogc:Literal>
                  <ogc:Literal>CLOSED - RECLAMATION CERTIFIED COMPLETE BY LEAD AGENCY</ogc:Literal>
                  <ogc:Literal>ABANDONED</ogc:Literal>
                  <ogc:Literal>CLOSED - ADMINISTRATIVELY</ogc:Literal>
                  <ogc:Literal>Released</ogc:Literal>
                </ogc:Function>
                <ogc:Literal>true</ogc:Literal>
              </ogc:PropertyIsEqualTo>
              <ogc:PropertyIsEqualTo>
                <ogc:Function name="in">
                  <ogc:Function name="jsonPointer">
                    <ogc:PropertyName>src_attr</ogc:PropertyName>
                    <ogc:Literal>/status description</ogc:Literal>
                  </ogc:Function>
                  <ogc:Literal>Terminated</ogc:Literal>
                  <ogc:Literal>Revoked &amp; Terminated</ogc:Literal>
                </ogc:Function>
                <ogc:Literal>true</ogc:Literal>
              </ogc:PropertyIsEqualTo>
              <ogc:PropertyIsEqualTo>
                <ogc:Function name="in">
                  <ogc:Function name="jsonPointer">
                    <ogc:PropertyName>src_attr</ogc:PropertyName>
                    <ogc:Literal>/status 1</ogc:Literal>
                  </ogc:Function>
                  <ogc:Literal>Reclaimed</ogc:Literal>
                  <ogc:Literal>Partially Reclaimed</ogc:Literal>
                  <ogc:Literal>Vegetated</ogc:Literal>
                </ogc:Function>
                <ogc:Literal>true</ogc:Literal>
              </ogc:PropertyIsEqualTo>
            </ogc:Or>
          </ogc:Filter>
          <PointSymbolizer>
            <Graphic>
              <ExternalGraphic>
                <OnlineResource xlink:type="simple" xlink:href="mine.svg?fill=%234E342E&amp;glyph=%23FFFFFF&amp;stroke=%23FFFFFF"/>
                <Format>image/svg+xml</Format>
              </ExternalGraphic>
              <Mark>
                <WellKnownName>circle</WellKnownName>
                <Fill>
                  <CssParameter name="fill">#4E342E</CssParameter>
                </Fill>
                <Stroke>
                  <CssParameter name="stroke">#FFFFFF</CssParameter>
                  <CssParameter name="stroke-width">1.5</CssParameter>
                </Stroke>
              </Mark>
              <Size>20</Size>
            </Graphic>
          </PointSymbolizer>
        </Rule>
        <Rule>
          <Name>not_reported</Name>
          <Title>Mine (status not reported)</Title>
          <ElseFilter/>
          <PointSymbolizer>
            <Graphic>
              <ExternalGraphic>
                <OnlineResource xlink:type="simple" xlink:href="mine.svg?fill=%23D7CCC8&amp;glyph=%235D4037&amp;stroke=%238D6E63"/>
                <Format>image/svg+xml</Format>
              </ExternalGraphic>
              <Mark>
                <WellKnownName>circle</WellKnownName>
                <Fill>
                  <CssParameter name="fill">#D7CCC8</CssParameter>
                </Fill>
                <Stroke>
                  <CssParameter name="stroke">#8D6E63</CssParameter>
                  <CssParameter name="stroke-width">1.5</CssParameter>
                </Stroke>
              </Mark>
              <Size>18</Size>
            </Graphic>
          </PointSymbolizer>
        </Rule>
      </FeatureTypeStyle>
    </UserStyle>
  </NamedLayer>
</StyledLayerDescriptor>
